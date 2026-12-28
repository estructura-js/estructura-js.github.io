'use strict';
// Routing extension: route patterns, history entries written by other scripts, opaque origins and links.
// The real core and extension run in a vm context with a fake window, location and history.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, EXT_ROOT } = require('./_load.js');

const BACKSLASH = String.fromCharCode(92);
const CORE = fs.readFileSync(path.join(ROOT, 'estructura.umd.js'), 'utf8');
const ROUTING = fs.readFileSync(path.join(EXT_ROOT, 'extensions/routing/estructura.routing.js'), 'utf8');

function makeRouter(options) {
  const opts = options || {};
  const listeners = {};
  const messages = [];
  const location = {
    origin: opts.origin !== undefined ? opts.origin : 'https://a.com',
    protocol: opts.protocol || 'https:',
    host: opts.host !== undefined ? opts.host : 'a.com',
    pathname: opts.pathname || '/',
    search: '',
    hash: opts.hash || '',
    href: 'https://a.com' + (opts.pathname || '/') + (opts.hash || '')
  };
  // { track: true } is a history that keeps its entries and moves the address, as the one of a browser, and with
  // { navigation: true } it also has the Navigation API ("entry" is the NavigationHistoryEntry)
  const entries = [{ state: null, address: location.pathname + location.hash, entry: { url: location.href } }];
  let index = 0;
  const move = (address) => {
    const url = new URL(address, 'https://a.com');
    Object.assign(location, { pathname: url.pathname, search: url.search, hash: url.hash, href: url.href });
  };
  const write = (state, url, push) => {
    if (!opts.track) { return; }
    const from = entries[index].entry;
    if (url !== undefined) { move(url); }
    if (push) { entries.length = ++index; }
    entries[index] = { state, address: location.pathname + location.search + location.hash, entry: { url: location.href } };
    fire('currententrychange', { navigationType: push ? 'push' : 'replace', from });
  };
  const history = {
    state: null,
    log: [],
    pushState(state, title, url) { this.state = state; this.log.push(['push', url]); write(state, url, true); },
    replaceState(state, title, url) { this.state = state; this.log.push(['replace', url]); write(state, url, false); }
  };
  const record = (...args) => { messages.push(args.map(String).join(' ')); };
  const win = {
    location, history,
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
    setTimeout, clearTimeout, URL, Map, Set,
    console: { log: record, info: record, warn: record, error: record }
  };
  // { queueMicrotask: false } is a browser without it (nor MutationObserver): a redirect waits for a timer
  if (opts.queueMicrotask !== false) { win.queueMicrotask = queueMicrotask; }
  // { structuredClone: false } is a browser without it
  if (opts.structuredClone !== false) { win.structuredClone = structuredClone; }
  if (opts.navigation) {
    win.navigation = { get currentEntry() { return entries[index].entry; }, addEventListener: win.addEventListener, removeEventListener: win.removeEventListener };
  }
  win.window = win;
  win.self = win;
  win.document = { title: 't', createTextNode() { return {}; }, addEventListener() {}, documentElement: {} };
  const context = vm.createContext(win);
  vm.runInContext(CORE, context);
  vm.runInContext(ROUTING, context);
  function fire(type, event) { (listeners[type] || []).slice().forEach((fn) => fn(event)); }
  // The user goes back or forward: the browser changes the address and fires "popstate" with the state of the entry
  const traverse = (delta) => {
    const from = entries[index].entry;
    index += delta;
    history.state = entries[index].state;
    move(entries[index].address);
    fire('currententrychange', { navigationType: 'traverse', from });
    fire('popstate', { state: history.state });
  };
  return {
    R: vm.runInContext('_routing', context),
    location, history, messages,
    // Evaluates code in the page: its values belong to the page, as the ones of an application do
    run(code) { return vm.runInContext(code, context); },
    fire,
    back() { traverse(-1); },
    forward() { traverse(1); },
    // A change of fragment made by the browser (location.hash = '...'): a new entry without state, or the same one if
    // the page is already in that address
    fragment(hash) {
      const address = location.pathname + location.search + '#' + hash;
      write(null, address, new URL(address, location.href).href !== location.href);
      history.state = null;
      fire('popstate', { state: null });
    },
    // The same, because the user clicks on an anchor with data-e-routing-excluded
    anchor(hash) {
      const href = new URL('#' + hash, location.href).href;
      const target = { nodeName: 'A', parentNode: null, href, hasAttribute: (name) => name === 'data-e-routing-excluded', getAttribute: (name) => (name === 'href' ? '#' + hash : null) };
      fire('click', { button: 0, target, preventDefault() { throw new Error('intercepted'); } });
      this.fragment(hash);
    }
  };
}

// The two kinds of browser: with the Navigation API, that tells when only the fragment has changed, or without it
const MODES = [{ track: true, navigation: true }, { track: true }];

// Runs fn, waits, and returns the messages of the errors that nobody caught: a redirect is applied in a microtask or a timer
// With "until", it waits for what is expected instead of a fixed time, and "wait" is the most that it waits: a timer
// can take 15 ms on Windows, and more while other tests run.
async function uncaught(fn, wait, until) {
  const thrown = [];
  const capture = (error) => { thrown.push(error.message); };
  const previous = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  process.on('uncaughtException', capture);
  try {
    await fn();
    if (until) {
      const end = Date.now() + wait;
      while (!until(thrown) && Date.now() < end) { await new Promise((resolve) => setTimeout(resolve, 10)); }
    }
    else { await new Promise((resolve) => setTimeout(resolve, wait || 20)); }
  }
  finally {
    process.removeListener('uncaughtException', capture);
    previous.forEach((listener) => process.on('uncaughtException', listener));
  }
  return thrown;
}

// Registers the patterns in order and returns "pattern{params}" for each callback run by show(url)
function run(patterns, url) {
  const router = makeRouter();
  const out = [];
  try {
    patterns.forEach((pattern) => router.R(pattern, (ctx, next) => { out.push(ctx.routePath + JSON.stringify(ctx.params)); next(); }));
    router.R.show(url);
  }
  catch (e) { out.push('THROW ' + e.message); }
  return out.join(' > ');
}

function link(href) {
  return { nodeName: 'A', parentNode: null, hasAttribute: () => false, getAttribute: (name) => (name === 'href' ? href : null) };
}

// Fires a click on a link; returns whether it was intercepted and what was written to the history
function click(router, href, extra) {
  const event = Object.assign({ which: 1, button: 0, target: link(href), defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }, extra || {});
  const before = router.history.log.length;
  router.fire('click', event);
  return { prevented: event.defaultPrevented, history: router.history.log.slice(before) };
}

function started(options) {
  const router = makeRouter(options);
  const seen = [];
  router.R('*', (ctx) => { seen.push(ctx.pathname); });
  router.R.start({ dispatch: false });
  return { router, seen };
}

test('H-10.1: an optional parameter in the first segment also matches the root', () => {
  assert.equal(run(['/:lang?', '*'], '/'), '/:lang?{} > *{"wildcard":"/"}');
  assert.equal(run(['/:lang?', '*'], ''), '/:lang?{} > *{"wildcard":"/"}');
  assert.equal(run(['*', '/:lang?', '/'], '/'), '/{} > /:lang?{} > *{"wildcard":"/"}');
  assert.equal(run(['/:a?/:b?'], '/'), '/:a?/:b?{}');
});

test('H-10.1: a "?" that does not follow a parameter is a literal character', () => {
  assert.equal(run(['/a?b'], '/ab'), '');
  assert.equal(run(['/a?b'], '/b'), '');
});

test('Control: other patterns match as before', () => {
  const table = [
    [['/:lang?', '*'], '/es', '/:lang?{"lang":"es"} > *{"wildcard":"/es"}'],
    [['/:lang?', '*'], '/es/', '/:lang?{"lang":"es"} > *{"wildcard":"/es"}'],
    [['/:lang?', '*'], '/es/x', '*{"wildcard":"/es/x"}'],
    [['/:language?', '*'], '/en', '/:language?{"language":"en"} > *{"wildcard":"/en"}'],
    [['/blog/:category?', '/blog'], '/blog', '/blog{} > /blog/:category?{}'],
    [['/blog/:category?', '/blog'], '/blog/', '/blog{} > /blog/:category?{}'],
    [['/blog/:category?', '/blog/:id'], '/blog/5', '/blog/:id{"id":"5"} > /blog/:category?{"category":"5"}'],
    [['/blog/:category?'], '/blogx', ''],
    [['/blog/:category?'], '/blog/a/b', ''],
    [['/:a?/:b?'], '/x/y', '/:a?/:b?{"a":"x","b":"y"}'],
    [['/:lang?/about'], '/about', '/:lang?/about{}'],
    [['/:lang?/about'], '/es/about', '/:lang?/about{"lang":"es"}'],
    [['/:lang?/about'], '/', ''],
    [['/user/:id'], '/user/42', '/user/:id{"id":"42"}'],
    [['/user/:id'], '/user', ''],
    [['/user/:id'], '/user/a%20b', '/user/:id{"id":"a b"}'],
    [['/files/*'], '/files/a/b', '/files/*{"wildcard":"a/b"}'],
    [['/files/*'], '/files', ''],
    [['/files/*', '/files/:id?', '/files/:id', '/files/a'], '/files/a', '/files/a{} > /files/:id{"id":"a"} > /files/:id?{"id":"a"} > /files/*{"wildcard":"a"}'],
    [['/test/:id'], '/test/7?x=1#h', '/test/:id{"id":"7"}'],
    [['/a.b'], '/axb', ''],
    [['/a.b'], '/a.b', '/a.b{}']
  ];
  for (const [patterns, url, expected] of table) {
    assert.equal(run(patterns, url), expected, JSON.stringify(patterns) + ' @ ' + url);
  }
});

test('H-10.2a: an opaque origin (file://, sandboxed iframe) does not break the router', () => {
  const router = makeRouter({ origin: 'null', protocol: 'file:', host: '', pathname: '/C:/dir/index.html' });
  const seen = [];
  router.R('*', (ctx) => { seen.push(ctx.pathname); });
  assert.equal(router.R.start(), false);
  assert.deepEqual(seen, ['/C:/dir/index.html']);
  assert.deepEqual(click(router, 'other.html'), { prevented: false, history: [] });
});

test('H-10.2b: leading slashes are never read as a host', () => {
  const { router } = started();
  assert.equal(router.R.show('//seg/route').canonicalPath, '/seg/route');
  assert.equal(router.R.show('//%').canonicalPath, '/%');
  assert.equal(router.R.show('/' + BACKSLASH + 'evil.com/x').canonicalPath, '/evil.com/x');
  assert.equal(router.R.show('/\t/evil.com/x').canonicalPath, '/evil.com/x');
  assert.equal(router.R.show('///a/b').canonicalPath, '/a/b');
  assert.deepEqual(click(router, 'https://a.com//foo/bar'), { prevented: true, history: [['push', '/foo/bar']] });
  router.R.base('/app');
  assert.equal(router.R.show('//seg/route').canonicalPath, '/app/seg/route');
});

test('Control: inner double slashes and protocol-relative links keep working', () => {
  const { router } = started();
  assert.equal(router.R.show('/a//b').canonicalPath, '/a//b');
  assert.deepEqual(click(router, '//a.com/zz'), { prevented: true, history: [['push', '/zz']] });
  router.R.base('/app');
  assert.equal(router.R.show('/profile').canonicalPath, '/app/profile');
});

test('H-10.3: history entries written by other scripts dispatch the current URL', () => {
  const { router, seen } = started();
  router.location.pathname = '/current';
  for (const state of [{ modal: true }, 'text', { path: 5 }]) {
    seen.length = 0;
    router.fire('popstate', { state: state });
    assert.deepEqual(seen, ['/current'], JSON.stringify(state));
  }
  assert.deepEqual(router.history.log, []);
});

test('Control: the router\'s own history entries and empty entries', () => {
  const { router, seen } = started();
  // The browser has already changed the address when it fires "popstate"
  const back = (pathname, state) => { router.location.pathname = pathname; router.fire('popstate', { state }); };
  back('/current', null);
  back('/ok', { cleanPath: '/ok', path: '/ok' });
  back('/p', { path: '/p' });
  assert.deepEqual(seen, ['/current', '/ok', '/p']);
  assert.deepEqual(router.history.log, []);
});

test('H-10.4a: blob: links of the same origin are not intercepted', () => {
  const { router } = started();
  assert.deepEqual(click(router, 'blob:https://a.com/1b9d-uuid'), { prevented: false, history: [] });
});

test('Control: which links are intercepted, and their routes run', () => {
  const { router, seen } = started();
  assert.deepEqual(click(router, '/p1'), { prevented: true, history: [['push', '/p1']] });
  assert.deepEqual(click(router, 'https://a.com/p2?x=1#h'), { prevented: true, history: [['push', '/p2?x=1#h']] });
  assert.deepEqual(click(router, 'https://b.com/p'), { prevented: false, history: [] });
  assert.deepEqual(click(router, 'mailto:x@y.z'), { prevented: false, history: [] });
  assert.deepEqual(click(router, '/p3', { which: 2, button: 1 }), { prevented: false, history: [] });
  // What there is inside a link is the link too, and a click outside them is nothing
  assert.deepEqual(click(router, '', { target: { nodeName: 'SPAN', parentNode: link('/p4') } }), { prevented: true, history: [['push', '/p4']] });
  assert.deepEqual(click(router, '', { target: { nodeName: 'SPAN', parentNode: { nodeName: 'P', parentNode: null } } }), { prevented: false, history: [] });
  assert.deepEqual(seen, ['/p1', '/p2', '/p4']);
});

test('H-10.4b: the primary button is recognized without the deprecated "which"', () => {
  const { router } = started();
  assert.deepEqual(click(router, '/p1', { which: undefined, button: 0 }), { prevented: true, history: [['push', '/p1']] });
  assert.deepEqual(click(router, '/p2', { which: undefined, button: 1 }), { prevented: false, history: [] });
  assert.deepEqual(click(router, '/p3', { which: undefined, button: undefined }), { prevented: false, history: [] });
});

test('H-10.4c: a trailing slash does not create a second route', () => {
  const router = makeRouter();
  const seen = [];
  const first = (ctx, next) => { seen.push('first'); next(); };
  const second = (ctx, next) => { seen.push('second:' + ctx.routePath); next(); };
  router.R('/blog', first);
  router.R('/blog/', second);
  router.R.show('/blog');
  assert.deepEqual(seen, ['second:/blog/']);
  assert.equal(router.R.off('/blog'), true);
  assert.equal(router.R.off('/blog/'), false);
  router.R('/c/', first);
  assert.equal(router.R.off('/c', first), true);
});

test('H-10.4c: route callbacks that are not functions are rejected when registering', () => {
  const router = makeRouter();
  router.R('/x', 'not a function');
  assert.doesNotThrow(() => router.R.show('/x'));
  assert.ok(router.messages.some((message) => /Route callbacks must be Functions/.test(message)), router.messages.join('\n'));
});

test('ROU-1, ROU-2: the base is compared with the path of the address, by segments', () => {
  const at = (base, pathname, search, hash) => {
    const router = makeRouter({ pathname });
    const seen = [];
    Object.assign(router.location, { search: search || '', hash: hash || '' });
    router.R('*', (ctx) => { seen.push(ctx.canonicalPath, ctx.path); });
    router.R.base(base);
    router.R.start();
    return seen;
  };
  assert.deepEqual(at('/app', '/app'), ['/app', '/']);
  assert.deepEqual(at('/app', '/app', '?x=1'), ['/app?x=1', '/?x=1']);
  assert.deepEqual(at('/app', '/app', '', '#sec'), ['/app#sec', '/#sec']);
  assert.deepEqual(at('/app/', '/app/profile/', '?x=1'), ['/app/profile/?x=1', '/profile?x=1']);
  assert.deepEqual(at('/año', '/a%C3%B1o/x'), ['/a%C3%B1o/x', '/x']);
  // Outside the base there is nothing to run
  assert.deepEqual(at('/app', '/application'), []);
  assert.deepEqual(at('/app', '/'), []);

  const router = makeRouter();
  router.R.base('/app');
  assert.equal(router.R.show('/app?x=1').canonicalPath, '/app?x=1');
  assert.equal(router.R.show('/application').canonicalPath, '/app/application');
  assert.equal(router.R.show('/../x').canonicalPath, '/app/x');
});

test('ROU-3: names of Object.prototype are ordinary parameters', () => {
  const router = makeRouter();
  const query = router.R.show('/q?constructor=x&toString=1&__proto__=z&a=1&a=2').query;
  assert.equal(query.constructor, 'x');
  assert.equal(query.toString, '1');
  assert.deepEqual(Object.keys(query), ['constructor', 'toString', '__proto__', 'a']);
  assert.equal(JSON.stringify(query.a), '["1","2"]');
});

test('ROU-4, ROU-5: encoded addresses, text next to a parameter and several wildcards', () => {
  const table = [
    [['/año'], '/año', '/año{}'],
    [['/año'], '/a%c3%b1o', '/año{}'],
    [['/a%C3%B1o'], '/año', '/a%C3%B1o{}'],
    [['/mi página'], '/mi%20página', '/mi página{}'],
    [['/n/:año'], '/n/5', '/n/:año{"año":"5"}'],
    [['/n/:id'], '/n/a%2541', '/n/:id{"id":"a%41"}'],
    [['/x{1}|y'], '/x{1}|y', '/x{1}|y{}'],
    [['/doc-:id', '/doc-new-:id', '/doc-new-1'], '/doc-new-1', '/doc-new-1{} > /doc-new-:id{"id":"1"} > /doc-:id{"id":"new-1"}'],
    [['/:id', '/doc*', '/doc-:id'], '/doc-1', '/doc-:id{"id":"1"} > /doc*{"wildcard":"-1"} > /:id{"id":"doc-1"}'],
    [['/v-:n?'], '/v-3', '/v-:n?{"n":"3"}'],
    [['/v-:n?'], '/v-', '/v-:n?{}'],
    [['/v-:n?'], '/v-/3', ''],
    [['/w/*/z/*'], '/w/one/z/two', '/w/*/z/*{"wildcard":"two","wildcards":["one","two"]}'],
    // ROU-13: a missing leading slash is added
    [['profile'], '/profile', 'profile{}'],
    [['*.html'], '/a/b.html', '*.html{"wildcard":"/a/b"}']
  ];
  for (const [patterns, url, expected] of table) {
    assert.equal(run(patterns, url), expected, JSON.stringify(patterns) + ' @ ' + url);
  }
});

test('ROU-6, ROU-14: links without a route, to the current address and inside a ShadowRoot', () => {
  const router = makeRouter({ pathname: '/profile' });
  router.R('/profile', () => {});
  router.R.start();
  assert.deepEqual(click(router, '/manual.pdf'), { prevented: false, history: [] });
  assert.deepEqual(click(router, '/profile'), { prevented: true, history: [['replace', '/profile']] });
  const host = { nodeName: 'DIV', parentNode: null };
  const inside = link('/profile');
  assert.equal(click(router, '', { target: host, composedPath: () => [inside, { nodeName: '#document-fragment' }, host] }).prevented, true);
});

test('ROU-7: a change of fragment without the router does not run the routes again', () => {
  for (const mode of MODES) {
    const { router, seen } = started({ pathname: '/profile', ...mode });
    router.anchor('sec');
    router.anchor('sec');
    router.anchor('other');
    router.R.show('/one');
    router.anchor('sec');
    assert.deepEqual(seen, ['/one']);
  }
  // Without the click on an anchor, it takes the Navigation API
  const { router, seen } = started({ pathname: '/profile', ...MODES[0] });
  router.fragment('sec');
  router.back();
  router.forward();
  router.fragment('other');
  router.back();
  router.back();
  assert.deepEqual(seen, []);
  // Entry written by the router, native fragment, and back
  router.R.show('/one');
  router.anchor('sec');
  router.back();
  assert.deepEqual(seen, ['/one']);
  // Two entries with the same address are two navigations: they may have another state
  router.R.show('/one', { tab: 2 });
  router.back();
  assert.deepEqual(seen, ['/one', '/one', '/one']);
  router.back();
  assert.deepEqual(seen, ['/one', '/one', '/one', '/profile']);
});

test('U-ROU-4: without the Navigation API, only the click on an anchor avoids running the routes', async () => {
  const { router, seen } = started({ pathname: '/profile', ...MODES[1] });
  // The click counts once, for the change that it makes and while it can be the cause
  const target = { nodeName: 'A', href: 'https://a.com/profile#late', hasAttribute: () => true, getAttribute: () => '#late' };
  router.fire('click', { button: 0, target });
  await new Promise((resolve) => setTimeout(resolve, 600));
  router.fragment('late');
  assert.deepEqual(seen, ['/profile']);
  router.back();
  router.fragment('sec');
  router.back();
  assert.deepEqual(seen, Array(4).fill('/profile'));
  seen.length = 0;
  router.anchor('sec');
  router.fragment('sec');
  assert.deepEqual(seen, ['/profile']);
  seen.length = 0;
  router.fire('click', { button: 0, target });
  router.fragment('another');
  router.fire('click', { button: 0, target });
  router.R.show('/profile#late');
  router.fire('popstate', { state: null });
  assert.deepEqual(seen, ['/profile', '/profile', '/profile']);
  // The entry of an anchor has no state: this one is another, where the page has gone back after the click
  router.fire('click', { button: 0, target });
  router.fire('popstate', { state: { path: '/profile#late' } });
  assert.equal(seen.length, 4);
});

// Runs the steps and returns the address of the page and the view that is on it. "app" is an application whose view
// depends on the whole address, and other scripts that paint on their own do it with app.paint()
function history_view(options, steps) {
  const router = makeRouter(options);
  const app = Object.assign(router, { view: '', runs: 0, paint(text) { app.view = text; } });
  router.R('*', (ctx) => { app.runs++; app.view = ctx.path; });
  router.R.start();
  steps(app);
  return [app.location.pathname + app.location.search + app.location.hash, app.view];
}

test('T-ROU-1: going back to an entry without state paints its view, if it is not the one that is on the page', () => {
  const cases = {
    'native #a, link to /y, back, back': (app) => { app.anchor('a'); app.fire('click', { button: 0, target: link('/y'), preventDefault() {} }); app.back(); app.back(); },
    'native #a, show(/#b), back, back': (app) => { app.anchor('a'); app.R.show('/#b'); app.back(); app.back(); },
    'native #a, replace(/#b), back': (app) => { app.anchor('a'); app.R.replace('/#b'); app.back(); },
    'native #a, replace(/z) without routes, back': (app) => { app.anchor('a'); app.R.replace('/z', null, false); app.paint('/z'); app.back(); },
    'native #a, replace(/#b) without routes, back': (app) => { app.anchor('a'); app.R.replace('/#b', null, false); app.paint('/#b'); app.back(); },
    'show(/) without routes, back': (app) => { app.R.show('/', null, false); app.paint('again'); app.back(); }
  };
  for (const mode of MODES) {
    for (const name in cases) {
      assert.deepEqual(history_view(mode, cases[name]), ['/', '/'], name + ' ' + JSON.stringify(mode));
    }
    // Reloaded, or opened again, in the entry of a native change of fragment
    const reloaded = history_view(mode, (app) => { app.anchor('a'); app.R.stop(); app.R.start(); assert.equal(app.view, '/#a'); app.back(); });
    assert.deepEqual(reloaded, ['/', '/'], JSON.stringify(mode));
  }
});

test('T-ROU-1: an entry of another script has another view, also if only its fragment is different', () => {
  const cases = {
    'opened with a fragment, the same address by another script, back': [{ pathname: '/p', hash: '#sec' }, (app) => { app.history.pushState({ modal: true }, ''); app.paint('MODAL'); app.back(); }, '/p#sec'],
    'opened with a fragment, /other by another script, back': [{ hash: '#sec' }, (app) => { app.history.pushState(null, '', '/other'); app.paint('OTHER'); app.back(); }, '/#sec'],
    'show(/docs#one), /docs#two by another script, back, forward': [{}, (app) => { app.R.show('/docs#one'); app.history.pushState(null, '', '/docs#two'); app.back(); app.forward(); }, '/docs#two'],
    'two entries by another script, back, forward': [{}, (app) => { app.history.pushState(null, '', '/#one'); app.history.pushState(null, '', '/#two'); app.paint('TWO'); app.back(); app.forward(); }, '/#two'],
    // U-ROU-2, U-ROU-4: after a native change of fragment
    'native #a, another script replaces it with /list?red and paints, back': [{}, (app) => { app.R.show('/list'); app.anchor('a'); app.history.replaceState(null, '', '/list?red'); app.paint('RED'); app.back(); }, '/list'],
    'the same with another fragment': [{}, (app) => { app.R.show('/list'); app.anchor('a'); app.history.replaceState(null, '', '/list?red#a'); app.paint('RED'); app.back(); }, '/list'],
    'native #a, /card by another script, back': [{}, (app) => { app.R.show('/list'); app.anchor('a'); app.history.pushState({ card: 5 }, '', '/card/5'); app.paint('CARD'); app.back(); }, '/list#a'],
    'native #a, /card by another script, back, back': [{}, (app) => { app.R.show('/list'); app.anchor('a'); app.history.pushState({ card: 5 }, '', '/card/5'); app.paint('CARD'); app.back(); app.back(); }, '/list']
  };
  for (const mode of MODES) {
    for (const name in cases) {
      const [page, steps, expected] = cases[name];
      assert.deepEqual(history_view({ ...page, ...mode }, steps), [expected, expected], name + ' ' + JSON.stringify(mode));
    }
    // An address without fragment is never one of those changes
    assert.deepEqual(history_view(mode, (app) => { app.history.pushState({ modal: true }, ''); app.paint('MODAL'); app.back(); }), ['/', '/']);
    assert.deepEqual(history_view(mode, (app) => { app.history.pushState({}, '', '#gallery'); app.paint('GALLERY'); app.back(); }), ['/', '/']);
    // Another script fires the event to have the routes of the address run
    assert.deepEqual(history_view(mode, (app) => { app.history.pushState(null, '', '/#x'); app.fire('popstate', { state: null, isTrusted: false }); }), ['/#x', '/#x']);
  }
});

test('T-ROU-5: a change of fragment does not run the routes, also after the address was changed without them', () => {
  const runs = (options, steps) => { let count; history_view(options, (app) => { app.runs = 0; steps(app); count = app.runs; }); return count; };
  assert.equal(runs(MODES[0], (app) => { app.fragment(''); app.back(); }), 0, 'an empty fragment');
  assert.equal(runs(MODES[0], (app) => { app.R.show('/virtual', null, true, false); app.anchor('a'); app.back(); }), 1, 'a view that is not in the history');
  // Another script saves something in the entry (its state, the section on the screen) and does not paint
  assert.equal(runs(MODES[0], (app) => { app.anchor('a'); app.history.replaceState({ scroll: 1 }, ''); app.history.replaceState(null, '', '#b'); app.back(); }), 0, 'an entry that is replaced');
  for (const mode of MODES) {
    assert.equal(runs(mode, (app) => { app.anchor(''); }), 0, 'an anchor with an empty fragment');
    // Another listener of the event writes in the entry before the router receives it
    const page = makeRouter(mode), seen = [];
    page.run('addEventListener("popstate", function () { history.replaceState({ scroll: 1 }, ""); })');
    page.R('*', (ctx) => { seen.push(ctx.path); });
    page.R.start();
    page.R.show('/y');
    page.back();
    assert.deepEqual(seen, ['/', '/y', '/'], 'back with another listener');
    page.anchor('a');
    assert.deepEqual(seen, ['/', '/y', '/'], 'native fragment with another listener');

    // The same when the user goes back from an anchor. Without the Navigation API, that always runs the routes.
    const other = makeRouter(mode), ran = [];
    other.run('var write = function () {}; addEventListener("popstate", function () { write(); })');
    other.R('*', (ctx) => { ran.push(ctx.path); });
    other.R.start();
    other.anchor('a');
    other.run('write = function () { history.replaceState({ scroll: 1 }, ""); }');
    other.back();
    assert.deepEqual(ran.splice(0), mode.navigation ? ['/'] : ['/', '/'], 'back from an anchor with another listener');
    // Another address, written without running its routes, is not on the page yet
    other.R.show('/y');
    other.run('write = function () { _routing.show("/z", null, false); }');
    other.back();
    assert.deepEqual(ran, ['/y', '/z'], 'back with a listener that writes another address');
  }
  // Another script removes a parameter of the address, and then the user follows an anchor
  assert.equal(runs({ pathname: '/', ...MODES[0] }, (app) => { app.R.show('/?utm=x'); app.runs = 0; app.history.replaceState(null, '', '/'); app.anchor('a'); app.back(); }), 0);
});

test('T-ROU-1: stop() also stops listening to the Navigation API, and the router writes only its own entries', () => {
  const router = makeRouter(MODES[0]), changes = [];
  const { addEventListener, removeEventListener } = router.run('navigation');
  Object.assign(router.run('navigation'), {
    addEventListener(type, fn) { changes.push('+' + type); addEventListener(type, fn); },
    removeEventListener(type, fn) { changes.push('-' + type); removeEventListener(type, fn); }
  });
  router.R.start();
  router.R.stop();
  router.R.start({ popstate: false });
  router.R.stop();
  assert.deepEqual(changes, ['+currententrychange', '-currententrychange']);
  for (const mode of MODES) {
    const quiet = makeRouter(mode);
    quiet.R('*', () => {});
    quiet.R.start();
    quiet.anchor('a');
    quiet.R.show('/x');
    quiet.back();
    quiet.back();
    assert.deepEqual(quiet.history.log, [['push', '/x']]);
    assert.equal(quiet.history.state, null);
  }
  // A global "navigation" of the page is not the API
  const other = makeRouter(MODES[1]);
  other.run('navigation = { nodeType: 1, id: "navigation" }');
  assert.doesNotThrow(() => { other.R.start(); other.anchor('a'); other.back(); other.R.stop(); });
});

test('ROU-8: a cycle of redirects stops with an error that names its paths', async () => {
  const router = makeRouter();
  const thrown = [];
  const capture = (error) => { thrown.push(error.message); };
  const previous = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  process.on('uncaughtException', capture);
  router.R.redirect('/a', '/b');
  router.R.redirect('/b', '/a');
  router.R.show('/a');
  await new Promise((resolve) => setTimeout(resolve, 20));
  process.removeListener('uncaughtException', capture);
  previous.forEach((listener) => process.on('uncaughtException', listener));
  assert.equal(thrown.length, 1);
  assert.match(thrown[0], /more than 20 consecutive redirects, stopped at "\/b"\. Paths involved: "\/b", "\/a"\.$/);
  // The count starts again
  router.R.redirect('/home', '/c');
  router.R.show('/home');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(router.history.log.at(-1), ['replace', '/c']);
});

test('ROU-9, ROU-10, ROU-11: next() after another navigation, callbacks removed while they run, listeners that throw', () => {
  const router = makeRouter();
  const seen = [];
  let late;
  router.R('/slow', (ctx, next) => { late = next; }, () => { seen.push('slow'); });
  router.R('/fast', () => { seen.push('fast'); });
  router.R.show('/slow');
  router.R.show('/fast');
  late();
  assert.deepEqual(seen, ['fast']);

  seen.length = 0;
  const first = (ctx, next) => { seen.push('A'); router.R.off('/x', first); router.R.off('/x', third); next(); };
  const third = (ctx, next) => { seen.push('C'); next(); };
  router.R('/x', first, (ctx, next) => { seen.push('B'); next(); }, third, () => { seen.push('D'); });
  router.R.show('/x');
  assert.deepEqual(seen, ['A', 'B', 'D']);

  seen.length = 0;
  router.R.onError((error) => { seen.push(error.message); throw new Error('listener'); });
  router.R('/e', (ctx, next) => { next(); }, (ctx, next) => { next(); }, () => { throw new Error('route'); });
  assert.throws(() => router.R.show('/e'), /listener/);
  assert.deepEqual(seen, ['route']);
});

test('X-ROU-1: ctx.save() after another navigation does not write over the entry of another view', () => {
  for (const mode of MODES) {
    const router = makeRouter(mode), seen = [], address = () => router.location.pathname;
    let context;
    router.R('/a', (ctx) => { context = ctx; seen.push('/a ' + ctx.state.user); });
    router.R('*', (ctx) => { seen.push(ctx.path); });
    router.R.start();
    router.R.show('/a');
    const late = context;
    router.R.show('/b');
    // Another object, because this history keeps the ones that it gets
    late.state = Object.assign({}, late.state, { user: 'Ana' });
    late.save();
    assert.deepEqual([address(), router.history.state.path], ['/b', '/b']);
    const ignored = '_routing: ctx.save() of "/a" ignored: the current history entry is of a later navigation.';
    assert.deepEqual(router.messages.splice(0), [ignored]);

    // In time, it is stored: going back gives it, also if the entry was reached with the history
    router.back();
    context.state = Object.assign({}, context.state, { user: 'Eva' });
    context.save();
    router.forward();
    router.back();
    assert.deepEqual(seen, ['/', '/a undefined', '/b', '/a undefined', '/b', '/a Eva']);

    // The entry of another navigation can have the same address: replaced there, or another entry
    for (const method of ['replace', 'show']) {
      const previous = context;
      if (method === 'show') { router.R.show('/b'); }
      router.R[method]('/a', { user: 'Leo' });
      previous.state = Object.assign({}, previous.state, { user: 'Ana' });
      previous.save();
      assert.equal(router.history.state.user, 'Leo', method);
      assert.deepEqual(router.messages.splice(0), [ignored]);
    }
    // One that has not run its routes neither saves later over another view
    const built = router.R.show('/built', null, false);
    router.R.show('/b');
    built.save();
    assert.equal(address(), '/b');
    assert.equal(router.messages.splice(0).length, 1);
  }
});

test('X-ROU-8: ctx.save() keeps the address that the application has adjusted since, and writes its own one otherwise', () => {
  for (const mode of MODES) {
    const router = makeRouter(mode), entry = () => [router.location.pathname + router.location.search + router.location.hash, router.history.state.step];
    let context;
    router.R('*', (ctx) => { context = ctx; });
    router.R.start();
    const save = (step) => { context.state = Object.assign({}, context.state, { step }); context.save(); return entry(); };

    for (const method of ['replace', 'show']) {
      router.R.show('/callback?token=1');
      assert.deepEqual(save('before'), ['/callback?token=1', 'before']);
      router.R[method]('/callback', null, false);
      assert.deepEqual(save('after'), ['/callback', 'after'], method);
      assert.deepEqual(save('again'), ['/callback', 'again'], method);
    }
    // A view over the current one, without writing to the history: both can save, each one with its address
    router.R.show('/page');
    const page = context;
    router.R.show('/dialog', null, true, false);
    page.save();
    assert.equal(entry()[0], '/page');
    assert.deepEqual(save('open'), ['/dialog', 'open']);
    page.save();
    assert.equal(entry()[0], '/page');
    // An address that the application writes in the context
    page.canonicalPath = '/page?tab=2';
    page.save();
    assert.equal(entry()[0], '/page?tab=2');
    assert.deepEqual(router.messages, []);
  }

  // Without a page (in a server) it does nothing, also when it is late
  const server = vm.createContext({ URL, setTimeout, queueMicrotask, console: {} });
  vm.runInContext(CORE, server);
  vm.runInContext(ROUTING, server);
  const first = server._routing.show('/a');
  server._routing.show('/b');
  first.save();
});

test('X-ROU-9: a Proxy of the context, or a copy, can be saved too', () => {
  for (const mode of MODES) {
    const router = makeRouter(mode);
    let context;
    router.R('*', (ctx) => { context = ctx; });
    router.R.start();
    router.R.show('/a');
    // As the reactive objects of other libraries do: what it holds is wrapped too
    const deep = (target) => new Proxy(target, {
      get(object, name, receiver) {
        const value = Reflect.get(object, name, receiver);
        return value && typeof value === 'object' ? deep(value) : value;
      }
    });
    const copy = (step) => Object.assign(Object.create(Object.getPrototypeOf(context)), context, { state: { step } });
    const saved = (one) => { one.save(); return router.history.state.step; };
    context.state = Object.assign({}, context.state, { step: 'proxy' });
    assert.equal(saved(deep(context)), 'proxy');
    const first = copy('copy');
    assert.equal(saved(first), 'copy');
    assert.equal(saved(Object.freeze(copy('frozen'))), 'frozen');
    assert.equal(Object.keys(first).join(), Object.keys(context).join());

    // Once it has been saved, it does not write over the entry of another view either
    router.R.show('/b');
    first.save();
    assert.equal(router.history.state.path, '/b');
    assert.equal(router.messages.splice(0).length, 1);
  }
});

test('X-ROU-10: a copy of a context that saves for the first time after another navigation, and a context that is frozen with what it holds', () => {
  const freeze = (object) => {
    Reflect.ownKeys(object).forEach((key) => { if (object[key] && typeof object[key] === 'object') { freeze(object[key]); } });
    return Object.freeze(object);
  };
  for (const mode of MODES) {
    const router = makeRouter(mode), entry = () => [router.location.pathname, router.history.state.step];
    let context;
    router.R('*', (ctx) => { context = ctx; });
    router.R.start();
    const copy = () => Object.assign(Object.create(Object.getPrototypeOf(context)), context);

    // The copy writes its address, and the context of the view, when it saves, puts its own one back
    router.R.show('/a');
    const late = copy();
    router.R.show('/b');
    late.save();
    assert.equal(entry()[0], '/a');
    context.save();
    assert.equal(entry()[0], '/b');

    // One that cannot take the note of its entry
    const wrapper = new Proxy(copy(), { defineProperty: () => false });
    wrapper.save();
    assert.equal(entry()[0], '/b');

    context.state = Object.assign({}, context.state, { step: 'frozen' });
    freeze(context);
    context.save();
    assert.deepEqual(entry(), ['/b', 'frozen']);
    router.R.replace('/b', { step: 'later' });
    const pushed = freeze(copy());
    pushed.pushState();
    assert.deepEqual(entry(), ['/b', 'later']);
    assert.deepEqual(router.messages, []);
  }
});

test('X-ROU-3: the first navigation has the state of the entry (the page was loaded again, or is reached from another one)', () => {
  for (const [state, expected] of [[{ path: '/item', cleanPath: '/item', from: 'search' }, 'search'], [{ from: 'another script' }, 'another script'], ['text', undefined], [null, undefined]]) {
    const router = makeRouter({ pathname: '/item' }), seen = [];
    router.history.state = state;
    router.R('/item', (ctx) => { seen.push([ctx.state.from, ctx.state.path, ctx.state.cleanPath]); });
    router.R.start();
    assert.deepEqual(seen, [[expected, '/item', '/item']], JSON.stringify(state));
    assert.deepEqual([router.history.log, router.messages], [[], []]);
  }
});

test('X-ROU-4: a link inside an editable content is not intercepted', () => {
  const { router, seen } = started();
  assert.deepEqual(click(router, '', { target: Object.assign(link('/p1'), { isContentEditable: true }) }), { prevented: false, history: [] });
  assert.deepEqual(click(router, '', { target: Object.assign(link('/p2'), { isContentEditable: false }) }), { prevented: true, history: [['push', '/p2']] });
  assert.deepEqual(seen, ['/p2']);
});

test('X-ROU-7: the exception of a listener of onError() is not delivered to it again by the callback that navigated', () => {
  const router = makeRouter(), calls = [], failure = new Error('listener');
  let late;
  router.R.onError((error, ctx) => { calls.push(ctx.path + ' ' + error.message); throw failure; });
  router.R('/x', () => { router.R.show('/y'); });
  router.R('/y', () => { throw new Error('boom'); });
  router.R('/again', () => { throw failure; });
  router.R('/late', (ctx, next) => { late = next; }, () => { throw failure; });
  assert.throws(() => router.R.show('/x'), failure);
  assert.deepEqual(calls.splice(0), ['/y boom']);

  // The same object is a new error when another navigation throws it, also in a late next()
  assert.throws(() => router.R.show('/again'), failure);
  router.R.show('/late');
  assert.throws(() => late(), failure);
  assert.deepEqual(calls, ['/again listener', '/late listener']);
});

test('ROU-12, ROU-13: state with a function, and base()', () => {
  const router = makeRouter();
  const state = router.R.show('/s', { error: new RangeError('x'), blob: new Blob(['abc']), list: [1, { a: 1 }], fn: () => 1 }).state;
  assert.equal(state.error.name + state.error.message, 'RangeErrorx');
  assert.equal(state.blob.size, 3);
  assert.equal(JSON.stringify(state.list), '[1,{"a":1}]');
  assert.equal(state.fn(), 1);

  router.R.base('app/');
  assert.equal(router.R.base(), '/app');
  assert.equal(router.R.base(5), '/app');
  assert.match(router.messages.pop(), /"base" path is "Number" not a String: 5/);
  router.R.base(null);
  assert.equal(router.R.base(), '');
  router.R.base('/');
  assert.equal(router.R.show('/x').canonicalPath, '/x');
});

test('REP-3: a state that structuredClone() cannot copy, or without it, is copied value by value', () => {
  for (const available of [true, false]) {
    const router = makeRouter({ structuredClone: available });
    const original = router.run(`({
      fn: function () { return 1; }, date: new Date(5), pattern: /a+/gi, map: new Map([['k', { n: 1 }]]), set: new Set([1, 2]),
      bytes: new Uint8Array([1, 2, 3]).subarray(1), buffer: new Uint8Array([7, 8]).buffer, nested: { list: [1, { deep: true }] }
    })`);
    original.self = original;
    const state = router.R.show('/s', original).state;
    const tag = (value) => Object.prototype.toString.call(value);
    assert.notEqual(state, original, 'a copy');
    assert.equal(state.self, state, 'circular references are kept');
    assert.equal(state.fn, original.fn, 'functions are kept by reference');
    for (const key of ['date', 'pattern', 'map', 'set', 'bytes', 'buffer', 'nested']) {
      assert.notEqual(state[key], original[key], key + ': a copy');
      assert.equal(tag(state[key]), tag(original[key]), key + ': of the same class');
    }
    assert.equal(state.date.getTime(), 5);
    assert.equal(String(state.pattern), '/a+/gi');
    assert.equal(state.map.size, 1);
    assert.notEqual(state.map.get('k'), original.map.get('k'));
    assert.equal(state.map.get('k').n, 1);
    assert.deepEqual(Array.from(state.set), [1, 2]);
    assert.deepEqual(Array.from(state.bytes), [2, 3]);
    assert.notEqual(state.bytes.buffer, original.bytes.buffer);
    assert.deepEqual(Array.from(new Uint8Array(state.buffer)), [7, 8]);
    assert.notEqual(state.nested.list[1], original.nested.list[1]);
    assert.equal(JSON.stringify(state.nested), '{"list":[1,{"deep":true}]}');
  }
});

test('Control: "/" stays "/" and redirect still works', async () => {
  const router = makeRouter();
  const seen = [];
  router.R('/', () => { seen.push('root'); });
  router.R.redirect('/home', '/');
  router.R.show('/home');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(seen, ['root']);
  assert.deepEqual(router.history.log, [['push', '/home'], ['replace', '/']]);
});

test('REP-3: offError() removes one listener or all of them, and stop() leaves links and history alone', () => {
  const router = makeRouter();
  const seen = [], one = () => { seen.push('one'); }, two = () => { seen.push('two'); };
  router.R.onError(one);
  router.R.onError(two);
  assert.equal(router.R.onError().length, 2);
  router.R('/fails', () => { throw new Error('x'); });
  router.R('/ok', () => { seen.push('ok'); });
  router.R.show('/fails');
  assert.deepEqual(seen, ['one', 'two']);
  router.R.offError(one);
  router.R.show('/fails');
  assert.deepEqual(seen, ['one', 'two', 'two']);
  router.R.offError();
  assert.equal(router.R.onError().length, 0);

  assert.equal(router.R.stop(), false, 'not started');
  router.R.start({ dispatch: false });
  seen.length = 0;
  router.location.pathname = '/ok';
  router.fire('popstate', { state: null });
  assert.deepEqual(seen, ['ok']);
  assert.equal(router.R.stop(), true);
  router.location.pathname = '/';
  router.fire('popstate', { state: null });
  router.location.pathname = '/ok';
  router.fire('popstate', { state: null });
  assert.deepEqual(seen, ['ok']);
});

test('R-ROU-1: going back to an entry that the router left runs its routes, even if only the hash differs', () => {
  for (const mode of MODES) {
    const router = makeRouter({ pathname: '/docs', hash: '#install', ...mode });
    const seen = [];
    router.R('/docs', (ctx) => { seen.push(ctx.hash); });
    router.R.start();
    router.R.show('/docs#usage');
    router.back();
    assert.deepEqual(seen, ['install', 'usage', 'install']);
    router.forward();
    assert.deepEqual(seen, ['install', 'usage', 'install', 'usage']);

    // A change of fragment without the router still does not run them (ROU-7), nor going back and forward through it
    seen.length = 0;
    router.anchor('top');
    if (mode.navigation) {
      router.back();
      router.forward();
    }
    assert.deepEqual(seen, []);
    // Until the page leaves that view: coming back from another one is a navigation, and then each entry has its own
    router.R.show('/docs#api');
    router.back();
    router.back();
    assert.deepEqual(seen, ['api', 'top', 'usage']);
    router.forward();
    router.back();
    assert.deepEqual(seen, ['api', 'top', 'usage', 'top', 'usage']);

    // Outside the base, the entry does not belong to the router
    seen.length = 0;
    const outside = makeRouter({ pathname: '/application', ...mode });
    outside.R('*', (ctx) => { seen.push(ctx.pathname); });
    outside.R.base('/app');
    outside.R.start();
    outside.R.show('/x');
    outside.back();
    assert.deepEqual(outside.history.log, [['push', '/app/x']]);
    assert.deepEqual(seen, ['/x']);
  }
});

test('R-ROU-2, R-ROU-9: an entry that the router wrote outside the base is its own; one changed by another script does not warn', () => {
  const router = makeRouter({ pathname: '/app', ...MODES[0] });
  const seen = [];
  router.R('*', (ctx) => { seen.push(ctx.canonicalPath + ' ' + ctx.pathname); });
  router.R.base('/app');
  router.R.start();
  // Without a leading slash, the path does not take the base
  router.R.show('profile');
  router.R.show('/other');
  router.back();
  assert.deepEqual(seen, ['/app /', '/profile /profile', '/app/other /other', '/profile /profile']);
  // An entry outside the base that the router did not write is still not its own
  router.history.pushState({ modal: true }, '', '/application');
  router.history.pushState(null, '', '/app/last');
  router.back();
  assert.equal(seen.length, 4);
  assert.deepEqual(router.messages, []);

  // Another script changes the address of an entry of the router and keeps its state
  const other = makeRouter({ track: true });
  other.R('*', (ctx) => { seen.push(ctx.path + ' ' + ctx.state.path + ' ' + ctx.state.tab); });
  other.R.start({ dispatch: false });
  other.R.show('/p', { tab: 1 });
  other.history.replaceState(other.history.state, '', '/p?tab=2');
  other.R.show('/q');
  other.back();
  assert.equal(seen.at(-1), '/p?tab=2 /p?tab=2 1');
  assert.deepEqual(other.messages, []);
  // The warning is for the caller that passes its own "path" in a state
  other.R.show('/r', { path: '/zz' });
  assert.equal(other.messages.length, 1);
  assert.match(other.messages[0], /overwriting state\.path from "\/zz" to "\/r"/);
  other.R.show('/r', { path: '/r', cleanPath: '/zz' });
  assert.equal(other.messages.length, 2);
  assert.match(other.messages[1], /overwriting state\.cleanPath from "\/zz" to "\/r"/);
});

test('U-ROU-3, U-ROU-6: the entries of the router keep their routes when the base changes, or if they did not take it', () => {
  for (const mode of MODES) {
    const seen = [];
    const open = (pathname, base) => {
      const router = makeRouter({ pathname, ...mode });
      router.R('/start', (ctx) => { seen.push(ctx.path + ' @ ' + ctx.canonicalPath); });
      router.R('/prices', (ctx) => { seen.push(ctx.path + ' @ ' + ctx.canonicalPath); });
      router.R('*', (ctx) => { seen.push('404 ' + ctx.path); });
      router.R.base(base);
      router.R.start();
      return router;
    };
    // The language of the application changes: the first page, and another one with an anchor in it
    let router = open('/es/start', '/es');
    router.R.show('/prices?p=1');
    router.anchor('top');
    router.R.show('/start?p=2');
    router.R.base('/en');
    router.R.show('/prices');
    router.back();
    assert.equal(seen.at(-1), '/start?p=2 @ /es/start?p=2');
    seen.length = 0;
    router.back();
    router.back();
    router.back();
    router.forward();
    assert.deepEqual(seen, ['/prices?p=1#top @ /es/prices?p=1#top', '/prices?p=1 @ /es/prices?p=1', '/start @ /es/start', '/prices?p=1 @ /es/prices?p=1']);
    // The same without a base before or after, and with a base that is also in the path
    const changes = [['', '/es', '/es/start'], ['/es', '', '/es/start'], ['/es', '/es/', '/es/start'], ['/es/x', '/es', '/es/x/start'], ['/start', '/start', '/start/start'], ['/start', '/x', '/start/start'], ['/x', '/start', '/x/start']];
    for (const [first, second, address] of changes) {
      router = open('/', first);
      router.R.show(address);
      router.R.base(second);
      router.R.show('/prices');
      seen.length = 0;
      router.back();
      assert.deepEqual(seen, ['/start @ ' + address], JSON.stringify([first, second]));
    }
    // A path without a leading slash does not take the base, and an anchor in its page belongs to it
    router = open('/app', '/app');
    router.R.show('start');
    router.anchor('a');
    router.R.show('/prices');
    seen.length = 0;
    router.back();
    assert.deepEqual(seen, ['/start#a @ /start#a']);
    // Also when the page is reloaded there. An address that the router did not write is not its own.
    router.R.stop();
    router.back();
    seen.length = 0;
    router.R.start();
    assert.deepEqual(seen, ['/start @ /start']);
    router.history.pushState(null, '', '/elsewhere');
    router.R.show('/prices');
    seen.length = 0;
    router.back();
    assert.deepEqual(seen, []);
    // A page that has just been loaded only knows the state of its entry, that another script can have kept with an
    // address of its own
    for (const [pathname, written, expected] of [
      ['/start', '/start', ['/start @ /start']], ['/elsewhere', '/start', []], ['/app/prices', '/x', ['/prices @ /app/prices']]
    ]) {
      router = makeRouter({ pathname, ...mode });
      router.history.state = router.run('({ path: "' + written + '", cleanPath: "' + written + '" })');
      ['/start', '/prices', '/x'].forEach((route) => router.R(route, (ctx) => { seen.push(ctx.path + ' @ ' + ctx.canonicalPath); }));
      router.R.base('/app');
      seen.length = 0;
      router.R.start();
      assert.deepEqual(seen, expected, pathname);
    }
    // Setting the base before anything runs does not make the page one of the router
    seen.length = 0;
    open('/other', '/app');
    assert.deepEqual(seen, []);
  }
});

test('V-ROU-1: when the router starts, its path is the one of the base that the page has set, whatever it was before', () => {
  for (const mode of MODES) {
    const seen = [];
    // A section of the application, that one of its routes loads, sets a base of its own
    const open = (pathname, state) => {
      const router = makeRouter({ pathname, ...mode });
      const { R } = router;
      router.history.state = router.run('(' + JSON.stringify(state) + ')');
      R('/shop/*', (ctx) => {
        seen.push('load ' + ctx.path);
        R.off();
        R.base('/shop');
        ['/cart', '/pay'].forEach((route) => R(route, (section) => { seen.push(section.path); }));
        R.show('/' + ctx.params.wildcard);
      });
      R('*', (ctx) => { seen.push('404 ' + ctx.path); });
      R.start();
      return router;
    };
    let router = open('/shop/cart', null);
    router.R.show('/pay');
    assert.deepEqual(seen.splice(0), ['load /shop/cart', '/cart', '/pay']);
    // The page is loaded again in an entry that the router wrote with the base of the section
    const state = JSON.parse(JSON.stringify(router.history.state));
    assert.deepEqual(state, { path: '/shop/pay', cleanPath: '/pay' });
    router = open('/shop/pay', state);
    assert.deepEqual(seen.splice(0), ['load /shop/pay', '/pay']);
    // Another start in the same page is the same: here, with the base of the section and without it
    router.R.stop();
    router.R.start();
    assert.deepEqual(seen.splice(0), ['/pay']);
    router.R.stop();
    router.R.off();
    router.R.base('');
    router.R('*', (ctx) => { seen.push(ctx.path); });
    router.R.start();
    assert.deepEqual(seen.splice(0), ['/shop/pay']);
    assert.deepEqual(router.messages, []);
  }
});

test('W-ROU-1: an address that the router does not know belongs to it if it is under the base of its start', () => {
  for (const mode of MODES) {
    const seen = [];
    // The entries are the ones that there were when the page was loaded, the last one first
    const load = (entries, base, setup) => {
      const router = makeRouter({ pathname: entries[0][0], ...mode });
      entries.slice(1).forEach(([address, state]) => router.history.pushState(state ? router.run('(' + JSON.stringify(state) + ')') : null, '', address));
      const { R } = router;
      R.base(base);
      R('*', (ctx) => { seen.push(ctx.path + ' @ ' + ctx.canonicalPath); });
      if (setup) { setup(R); }
      return router;
    };
    // An application with a section that has a base of its own, that one of its routes sets
    const section = (R) => R('/shop/*', (ctx) => {
      R.base('/shop');
      R.replace('/' + ctx.params.wildcard);
    });

    // Loaded again in the section: before it there are the first page and an anchor of it, and another one in the section
    let router = load([['/'], ['/#offers'], ['/shop/pay#card'], ['/shop/cart', { path: '/shop/cart', cleanPath: '/cart' }]], '', section);
    router.R.start();
    assert.deepEqual(seen.splice(0), ['/cart @ /shop/cart']);
    router.back();
    // Under the current base, only this one counts
    assert.deepEqual(seen.splice(0), ['/pay#card @ /shop/pay#card']);
    router.back();
    assert.deepEqual(seen.splice(0), ['/#offers @ /#offers']);
    router.back();
    router.forward();
    router.forward();
    router.forward();
    assert.equal(seen.splice(0).at(-1), '/cart @ /shop/cart');

    // The first page came painted, and its routes did not run
    router = load([['/']], '', section);
    router.R.start({ dispatch: false });
    router.R.show('/shop/cart');
    assert.deepEqual(seen.splice(0), ['/cart @ /shop/cart']);
    router.back();
    assert.deepEqual(seen.splice(0), ['/ @ /']);

    // Control: neither under the base of the start nor under the current one
    router = load([['/fr/start'], ['/es/start'], ['/es/prices']], '/es');
    router.R.start();
    router.R.base('/en');
    router.R.show('/prices');
    assert.deepEqual(seen.splice(0), ['/prices @ /es/prices', '/prices @ /en/prices']);
    router.back();
    router.back();
    assert.deepEqual(seen.splice(0), ['/prices @ /es/prices', '/start @ /es/start']);
    router.back();
    assert.deepEqual(seen.splice(0), []);
    // That base is the one of the last start
    router = load([['/en/start'], ['/es/start'], ['/es/prices']], '/es');
    router.R.start();
    router.R.stop();
    router.R.base('/en');
    router.R.start();
    router.R.base('/pt');
    assert.deepEqual(seen.splice(0), ['/prices @ /es/prices', '/prices @ /es/prices']);
    router.back();
    assert.deepEqual(seen.splice(0), []);
    router.back();
    assert.deepEqual(seen.splice(0), ['/start @ /en/start']);
    // An entry that the router wrote tells the path of its address, also for the anchors that there are in it
    router = load([['/'], ['/en/a', { path: '/en/a', cleanPath: '/a' }], ['/en/a#top'], ['/es/a']], '/es');
    router.R.start();
    router.back();
    assert.deepEqual(seen.splice(0), ['/a @ /es/a']);
    router.back();
    router.forward();
    assert.deepEqual(seen.splice(0), ['/a @ /en/a', '/a#top @ /en/a#top']);
    assert.deepEqual(router.messages, []);
  }
});

test('R-ROU-3: the limit of redirects is the length of a chain, not the redirects of a task', async () => {
  const router = makeRouter();
  let arrived = 0;
  router.R.redirect('/old', '/new');
  router.R('/new', () => { arrived++; });
  let thrown = await uncaught(() => { for (let i = 0; i < 25; i++) { router.R.show('/old'); } });
  assert.deepEqual(thrown, []);
  assert.equal(arrived, 25);
  // And redirects requested one by one, each in its task, as the navigation of an application
  thrown = await uncaught(async () => {
    for (let i = 0; i < 25; i++) { router.R.redirect('/new'); await new Promise((resolve) => setTimeout(resolve, 5)); }
  });
  assert.deepEqual(thrown, []);
  assert.equal(arrived, 50);
  // The total of a task (1000: see T-ROU-3) starts again in the next one
  for (let task = 0; task < 2; task++) {
    thrown = await uncaught(() => { for (let i = 0; i < 600; i++) { router.R.show('/old'); } });
    assert.deepEqual(thrown, []);
  }
  assert.equal(arrived, 1250);

  // Cycles of one, two and three routes are still cut at 20 (ROU-8)
  const applied = (looping) => looping.history.log.filter((entry) => entry[0] === 'replace' && entry[1] !== undefined).length;
  for (const cycle of [['/a'], ['/a', '/b'], ['/a', '/b', '/c']]) {
    const looping = makeRouter();
    cycle.forEach((from, i) => looping.R.redirect(from, cycle[(i + 1) % cycle.length]));
    thrown = await uncaught(() => { looping.R.show(cycle[0]); });
    assert.equal(thrown.length, 1, cycle.join());
    assert.match(thrown[0], /more than 20 consecutive redirects/);
    cycle.forEach((from) => assert.ok(thrown[0].includes('"' + from + '"'), from + ' in ' + thrown[0]));
    assert.equal(applied(looping), 20, cycle.join());
  }
  // A chain of 20 is not a cycle
  const chained = makeRouter();
  for (let i = 0; i < 20; i++) { chained.R.redirect('/s' + i, '/s' + (i + 1)); }
  chained.R('/s20', () => { arrived = 'end'; });
  thrown = await uncaught(() => { chained.R.show('/s0'); });
  assert.deepEqual(thrown, []);
  assert.equal(arrived, 'end');
  // Also cut: a cycle whose redirects are requested later in the same task
  const lazy = makeRouter();
  lazy.R('/a', () => { Promise.resolve().then(() => lazy.R.redirect('/b')); });
  lazy.R('/b', () => { Promise.resolve().then(() => lazy.R.redirect('/a')); });
  thrown = await uncaught(() => { lazy.R.show('/a'); });
  assert.equal(thrown.length, 1);
  assert.equal(applied(lazy), 20);
  // Also if one of its steps is a show(): what counts is the redirects applied in the task
  const mixed = makeRouter();
  mixed.R('/a', () => { Promise.resolve().then(() => mixed.R.show('/b')); });
  mixed.R('/b', () => { Promise.resolve().then(() => mixed.R.redirect('/a')); });
  thrown = await uncaught(() => { mixed.R.show('/a'); });
  assert.equal(thrown.length, 1);
  assert.equal(applied(mixed), 20);
  // And a cycle where a redirect waits for a timer, because there are no microtasks
  const slow = makeRouter({ queueMicrotask: false });
  slow.R.redirect('/a', '/b');
  slow.R.redirect('/b', '/a');
  thrown = await uncaught(() => { slow.R.show('/a'); }, 10000, (errors) => errors.length > 0);
  const count = applied(slow);
  // Without routes, a cycle that was not cut ends here
  slow.R.off();
  assert.equal(thrown.length, 1);
  assert.equal(count, 20);
});

test('T-ROU-3: a cycle that requests two redirects in each turn is also cut, and nothing of it is left pending', async () => {
  const router = makeRouter();
  let runs = 0;
  // Without the "return" after the redirect, the chain goes on and the next callback requests another one
  router.R('/private', (ctx, next) => { runs++; router.R.redirect('/login'); next(); }, () => { router.R.redirect('/welcome'); });
  router.R.redirect('/login', '/private');
  router.R.redirect('/welcome', '/private');
  const thrown = await uncaught(() => { router.R.show('/private'); }, 10000, (errors) => errors.length > 0 || runs > 5000);
  router.R.off();
  assert.equal(thrown.length, 1);
  assert.match(thrown[0], /more than 1000 redirects in the same task.*"\/login"/);
  assert.ok(runs < 1000, runs + ' runs');
  // The pending ones were discarded, and the count starts again
  const before = router.history.log.length;
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(router.history.log.length, before);
  router.R.redirect('/after');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(router.history.log.at(-1), ['replace', '/after']);
});

test('T-ROU-2: an address written without running the routes does not interrupt the navigation in course', () => {
  const router = makeRouter();
  const seen = [];
  let late;
  // A callback that waits, adjusts its address and goes on
  router.R('/callback', (ctx, next) => { late = next; }, (ctx, next) => { seen.push('page'); late = next; }, () => { seen.push('end'); });
  for (const method of ['replace', 'show']) {
    seen.length = 0;
    router.R.show('/callback?code=1');
    router.R[method]('/callback', null, false);
    late();
    router.R[method]('/callback/name-of-the-item', null, false);
    late();
    assert.deepEqual(seen, ['page', 'end'], method);
  }
  // Nor saving its state, or a context that is not written to the history
  seen.length = 0;
  const ctx = router.R.show('/callback');
  ctx.save();
  router.R.show('/built', null, false, false);
  router.R.replace('/built', null, false, false);
  late();
  assert.deepEqual(seen, ['page']);
  // Another navigation does, also one of the history to an address outside the base, that runs nothing
  router.R.show('/other');
  late();
  assert.deepEqual(seen, ['page']);
  const based = makeRouter({ pathname: '/app/slow', ...MODES[0] });
  based.R('/slow', (ctx, next) => { late = next; }, () => { seen.push('based'); });
  based.R.base('/app');
  based.history.pushState(null, '', '/outside');
  based.history.pushState(null, '', '/app/slow');
  based.R.start();
  based.back();
  late();
  assert.deepEqual(seen, ['page']);
});

test('R-ROU-5: a sequence that cannot be decoded is kept as it comes, also next to others that can', () => {
  const table = [
    [['/n/:id'], '/n/%%34%31', '/n/:id{"id":"%%34%31"}'],
    [['*'], '/n/%%34%31', '*{"wildcard":"/n/%%34%31"}'],
    [['/n/:id'], '/n/%ff%41', '/n/:id{"id":"%ff%41"}'],
    [['/año/:id'], '/a%c3%b1o/%%34%31', '/año/:id{"id":"%%34%31"}'],
    [['/a%zz', '/100%'], '/a%zz', '/a%zz{}'],
    [['/a%zz', '/100%'], '/100%', '/100%{}'],
    // Control: the ones that can are decoded, and only once
    [['/n/:id'], '/n/%2541', '/n/:id{"id":"%41"}'],
    [['/n/:id'], '/n/%41%c3%b1', '/n/:id{"id":"Añ"}']
  ];
  for (const [patterns, url, expected] of table) {
    assert.equal(run(patterns, url), expected, JSON.stringify(patterns) + ' @ ' + url);
  }
});

test('R-ROU-6, R-ROU-10: the path of a context starts with one slash, also with an opaque path or dot segments', () => {
  const { router } = started();
  const opaque = router.R.show('mailto:a@b', null, false, false);
  assert.equal(opaque.pathname, '/a@b');
  assert.equal(opaque.path, '/a@b');
  for (const path of ['/.//example.com', '/..//example.com', '/a/..//example.com', './/example.com', '..//example.com']) {
    assert.equal(router.R.show(path).canonicalPath, '/example.com', path);
    assert.equal(router.R.replace(path).canonicalPath, '/example.com', path);
  }
  assert.equal(router.R.show('/a/..//example.com/x?y=1#z').canonicalPath, '/example.com/x?y=1#z');
  assert.deepEqual(click(router, 'https://a.com/.//example.com/x'), { prevented: true, history: [['push', '/example.com/x']] });
  router.R.base('/app');
  assert.equal(router.R.show('/app/..//example.com').canonicalPath, '/app/example.com');
});

test('T-ROU-7: the path of a context is never read as a host, also after the base or with a backslash', () => {
  const { router } = started();
  const host = (ctx) => new URL(ctx.path, 'https://a.com').host + ' ' + new URL(ctx.pathname, 'https://a.com').host;
  for (const path of ['xx:/' + BACKSLASH + 'example.com', 'xx:' + BACKSLASH + '/example.com', 'xx:/' + BACKSLASH + '/' + BACKSLASH + 'example.com']) {
    const ctx = router.R.show(path, null, false, false);
    assert.equal(host(ctx), 'a.com a.com', path);
    assert.equal(new URL(ctx.canonicalPath, 'https://a.com').host, 'a.com', path);
  }
  router.R.base('/app');
  for (const path of ['/app//example.com/x', '/app/' + BACKSLASH + 'example.com', '/app///example.com']) {
    const ctx = router.R.show(path, null, false, false);
    assert.equal(host(ctx), 'a.com a.com', path);
    assert.equal(ctx.pathname.indexOf('/example.com'), 0, path);
  }
});

test('T-ROU-4: the text of a pattern is only text, encoded or not', () => {
  const table = [
    // An encoded dot is not "any character"
    [['/v1%2E0'], '/v1.0', '/v1%2E0{}'],
    [['/v1%2E0'], '/v1x0', ''],
    [['/v1.0'], '/v1%2e0', '/v1.0{}'],
    // The characters that an address may have in both ways, in the pattern and in the address
    [['/@me'], '/%40me', '/@me{}'],
    [['/%40me'], '/@me', '/%40me{}'],
    [['/%40:user'], '/@ana', '/%40:user{"user":"ana"}'],
    [['/%40:user'], '/%40ana', '/%40:user{"user":"ana"}'],
    [['/a+(b)$,;=!&'], '/a%2B%28b%29%24%2C%3B%3D%21%26', '/a+(b)$,;=!&{}'],
    [["/it's"], '/it%27s', "/it's{}"],
    [['/my-page.v1~x_y'], '/my%2Dpage%2ev1%7Ex%5Fy', '/my-page.v1~x_y{}'],
    // U-ROU-1: next to a value, what comes encoded is part of the value, as encodeURIComponent() writes it
    [['/go/:from,:to'], '/go/' + encodeURIComponent('París') + ',' + encodeURIComponent('Lyon, France'), '/go/:from,:to{"from":"París","to":"Lyon, France"}'],
    [['/filter/:key=:value'], '/filter/token=' + encodeURIComponent('abc=='), '/filter/:key=:value{"key":"token","value":"abc=="}'],
    [['/u/:user@:host'], '/u/ana@' + encodeURIComponent('a@b'), '/u/:user@:host{"user":"ana","host":"a@b"}'],
    [['/sum/:a+:b'], '/sum/C+' + encodeURIComponent('C++'), '/sum/:a+:b{"a":"C","b":"C++"}'],
    [['/range/:a-:b'], '/range/x-y%2Dz', '/range/:a-:b{"a":"x","b":"y-z"}'],
    [['/file/:name.:type'], '/file/x.y%2Ez', '/file/:name.:type{"name":"x","type":"y.z"}'],
    [['/go/:from,:to', '/go/:city'], '/go/' + encodeURIComponent('Lyon, France'), '/go/:city{"city":"Lyon, France"}'],
    [['/@:user', '/:name'], '/%40ana', '/:name{"name":"@ana"}'],
    [['/*,:last'], '/a/b,c%2Cd', '/*,:last{"wildcard":"a/b","last":"c,d"}'],
    [['/at/:hour%3A:minute'], '/at/10:30', '/at/:hour%3A:minute{"hour":"10","minute":"30"}'],
    [['/at/:hour%3A:minute'], '/at/10%3A30', '/at/:hour%3A:minute{"hour":"10","minute":"30"}'],
    // A literal ":" or "*" is written encoded
    [['/price%3A10'], '/price:10', '/price%3A10{}'],
    [['/price%3A10'], '/price%3A10', '/price%3A10{}'],
    [['/price%3A10'], '/priceX', ''],
    [['/a%2A'], '/a*', '/a%2A{}'],
    [['/a%2A'], '/abc', ''],
    [['/at:'], '/at:', '/at:{}'],
    [['/at::h'], '/at:9', '/at::h{"h":"9"}'],
    // Also next to what cannot be decoded, which is compared as it comes
    [['/offer+:n'], '/offer+50%', '/offer+:n{"n":"50%"}'],
    // What only the expression would give a meaning to
    [['/[a]|{b}^c'], '/[a]|{b}^c', '/[a]|{b}^c{}'],
    [['/[a]|{b}^c'], '/a', '']
  ];
  for (const [patterns, url, expected] of table) {
    assert.equal(run(patterns, url), expected, JSON.stringify(patterns) + ' @ ' + url);
  }
  // The two spellings are one route; the literal ":" and "*" are not the parameter nor the wildcard
  const router = makeRouter();
  const seen = [];
  ['/@me', '/%40me', '/p%3Aid', '/p:id', '/w%2A', '/w*'].forEach((pattern) => router.R(pattern, () => { seen.push(pattern); }));
  ['/@me', '/p:id', '/px', '/w*', '/wx'].forEach((address) => router.R.show(address));
  assert.deepEqual(seen, ['/%40me', '/p%3Aid', '/p:id', '/w%2A', '/w*']);
  assert.equal(router.R.off('/@me'), true);
  assert.equal(router.R.off('/%40me'), false);
  router.R.base('/@team');
  assert.equal(router.R.show('/%40team/x').pathname, '/x');
});

test('U-ROU-5: several values in a segment are the same ones as with "[^/]+", and a long address does not freeze the page', () => {
  const router = makeRouter();
  const start = Date.now();
  for (const pattern of ['/:year-:month-:day', '/:a.:b.:c.:d/z', '/:a:b:c:d/z', '/:a.:b-:c%2C:d', '/v/:a?-:b?-:c?/z', '/:a--:b--:c--:d/z', '/:a-:b/:c-:d/:e-:f/z']) {
    router.R(pattern, () => {});
  }
  for (const text of ['x-', '.', 'x', '-', 'a.b-', '.-', '--', '%2C-', 'x.y-z,']) {
    const long = text.repeat(Math.ceil(6000 / text.length));
    ['/' + long + '/y', '/v/' + long + '/y', '/' + long + '/' + long + '/' + long + '/y'].forEach((address) => router.R.show(address));
  }
  assert.ok(Date.now() - start < 5000, (Date.now() - start) + ' ms');

  // Reference: each value is "[^/]+", with the text between them as it is
  let seed = 7;
  const random = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const pick = (list) => list[random(list.length)];
  for (let i = 0; i < 1500; i++) {
    let pattern = '/', expression = '^/';
    const values = 2 + random(3);
    for (let v = 0; v < values; v++) {
      const separator = v ? pick(['-', '.', '--', '-.', '.-.', '', '-a-']) : pick(['', '', 'v-']);
      const optional = random(4) === 0 && (separator || v === 0);
      pattern += separator + ':p' + v + (optional ? '?' : '');
      expression += separator.replace(/\./g, '\\.') + '([^/]+)' + (optional ? '?' : '');
    }
    const suffix = pick(['', '.x', '-', '/z']);
    // Closing its segment, an optional value is another case: the whole segment is optional
    if (/^\/:p0\?(:|$)/.test(pattern)) { continue; }
    const address = '/' + Array.from({ length: 1 + random(9) }, () => pick(['-', '.', 'a', 'x', '-', '.', 'v-'])).join('') + pick(['', '', suffix]);
    const match = new RegExp(expression + suffix.replace(/\./g, '\\.') + '$').exec(address);
    const params = match && {};
    if (match) { for (let v = 0; v < values; v++) { params['p' + v] = match[v + 1]; } }
    assert.equal(run([pattern + suffix], address), match ? pattern + suffix + JSON.stringify(params) : '', pattern + suffix + ' @ ' + address);
  }
});

test('T-ROU-6: a key repeated thousands of times in the query does not freeze the page', () => {
  const router = makeRouter();
  const start = Date.now();
  const query = router.R.show('/?' + 'a=1&'.repeat(60000) + 'b=2&a=3&__proto__=x&__proto__=y', null, false).query;
  assert.ok(Date.now() - start < 3000, (Date.now() - start) + ' ms');
  assert.equal(query.a.length, 60001);
  assert.equal(query.a.at(-1), '3');
  assert.equal(query.b, '2');
  assert.deepEqual(Array.from(Object.getOwnPropertyDescriptor(query, '__proto__').value), ['x', 'y']);
});

test('R-ROU-7: a route removed, or registered again, by one of its callbacks does not run the ones that remain', () => {
  const router = makeRouter();
  const seen = [];
  router.R('/x', (ctx, next) => { seen.push('A'); router.R.off('/x'); next(); }, (ctx, next) => { seen.push('B'); next(); });
  router.R('*', () => { seen.push('*'); });
  router.R.show('/x');
  assert.deepEqual(seen, ['A', '*']);

  seen.length = 0;
  router.R('/y', (ctx, next) => { seen.push('A'); router.R.off(); next(); }, (ctx, next) => { seen.push('B'); next(); });
  router.R.show('/y');
  assert.deepEqual(seen, ['A']);

  // The new callbacks run from the next navigation
  seen.length = 0;
  router.R('/z', (ctx, next) => { seen.push('old 1'); router.R('/z', () => { seen.push('new'); }); next(); }, () => { seen.push('old 2'); });
  router.R.show('/z');
  router.R.show('/z');
  assert.deepEqual(seen, ['old 1', 'new']);
});

test('R-ROU-8: the two spellings of a pattern are one route, and a literal "?" is the "%3F" of an address', () => {
  const router = makeRouter();
  const seen = [];
  router.R('/mi página', () => { seen.push('first'); });
  router.R('/mi%20p%C3%A1gina', () => { seen.push('second'); });
  router.R.show('/mi página');
  assert.deepEqual(seen, ['second']);
  assert.equal(router.R.off('/mi página'), true);
  assert.equal(router.R.off('/mi%20p%c3%a1gina'), false);
  const callback = () => {};
  router.R('/año/:año', callback);
  assert.equal(router.R.off('/a%C3%B1o/:año/', callback), true);
  assert.equal(router.R.off('/año/:año'), false);
  assert.deepEqual(router.messages, []);

  assert.equal(run(['/a?b'], '/a%3Fb'), '/a?b{}');
  assert.equal(run(['/a?b'], '/a%3fb'), '/a?b{}');
  assert.equal(run(['/a%3Fb'], '/a%3Fb'), '/a%3Fb{}');
  assert.equal(run(['/a?b', '/a%3fb'], '/a%3Fb'), '/a%3fb{}');
  // A literal "%" is written "%25": alone, it is the malformed sequence of an address
  assert.equal(run(['/100%25', '/100%'], '/100%25'), '/100%25{}');
  assert.equal(run(['/100%25', '/100%'], '/100%'), '/100%{}');
});

test('R-ROU-12: before text in its segment, only the value of an optional parameter is optional', () => {
  const table = [
    [['/:n?-end'], '/-end', '/:n?-end{}'],
    [['/:n?-end'], '/a-end', '/:n?-end{"n":"a"}'],
    [['/:n?-end'], '/a/-end', ''],
    [['/x/:n?-end'], '/x/-end', '/x/:n?-end{}'],
    [['/x/:n?-end'], '/x/a-end', '/x/:n?-end{"n":"a"}'],
    [['/x/:n?-end'], '/x-end', ''],
    [['/:name?.html'], '/.html', '/:name?.html{}'],
    [['/:name?.html'], '/a.b.html', '/:name?.html{"name":"a.b"}'],
    // Control: when it closes its segment, the whole segment is optional
    [['/x/:n?/end'], '/x/end', '/x/:n?/end{}'],
    [['/x/:n?/end'], '/x/a/end', '/x/:n?/end{"n":"a"}'],
    [['/:a?/:b?'], '/x', '/:a?/:b?{"a":"x"}']
  ];
  for (const [patterns, url, expected] of table) {
    assert.equal(run(patterns, url), expected, JSON.stringify(patterns) + ' @ ' + url);
  }
});
