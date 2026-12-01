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
    hash: ''
  };
  const history = {
    state: null,
    log: [],
    pushState(state, title, url) { this.state = state; this.log.push(['push', url]); },
    replaceState(state, title, url) { this.state = state; this.log.push(['replace', url]); }
  };
  const record = (...args) => { messages.push(args.map(String).join(' ')); };
  const win = {
    location, history,
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
    setTimeout, clearTimeout, URL, Map, Set, queueMicrotask, structuredClone,
    console: { log: record, info: record, warn: record, error: record }
  };
  win.window = win;
  win.self = win;
  win.document = { title: 't', createTextNode() { return {}; }, addEventListener() {}, documentElement: {} };
  const context = vm.createContext(win);
  vm.runInContext(CORE, context);
  vm.runInContext(ROUTING, context);
  return {
    R: vm.runInContext('_routing', context),
    location, history, messages,
    fire(type, event) { (listeners[type] || []).slice().forEach((fn) => fn(event)); }
  };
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
  router.location.pathname = '/current';
  router.fire('popstate', { state: null });
  router.fire('popstate', { state: { cleanPath: '/ok', path: '/ok' } });
  router.fire('popstate', { state: { path: '/p' } });
  assert.deepEqual(seen, ['/current', '/ok', '/p']);
  assert.deepEqual(router.history.log, []);
});

test('H-10.4a: blob: links of the same origin are not intercepted', () => {
  const { router } = started();
  assert.deepEqual(click(router, 'blob:https://a.com/1b9d-uuid'), { prevented: false, history: [] });
});

test('Control: which links are intercepted', () => {
  const { router } = started();
  assert.deepEqual(click(router, '/p1'), { prevented: true, history: [['push', '/p1']] });
  assert.deepEqual(click(router, 'https://a.com/p2?x=1#h'), { prevented: true, history: [['push', '/p2?x=1#h']] });
  assert.deepEqual(click(router, 'https://b.com/p'), { prevented: false, history: [] });
  assert.deepEqual(click(router, 'mailto:x@y.z'), { prevented: false, history: [] });
  assert.deepEqual(click(router, '/p3', { which: 2, button: 1 }), { prevented: false, history: [] });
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
