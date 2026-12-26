'use strict';
// Handlers extension: views whose HTML is replaced, the scopes of .start() and .end(), what .end() releases and
// where it looks for it, .end() during _events.pause(), and an element whose start fails. Runs on the DOM of
// _fake-dom.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT, EXT_ROOT, load } = require('./_load.js');
const { createDom, setup } = require('./_fake-dom.js');

const click = (dom, node) => dom.dispatch(node, 'click', { bubbles: true });

// As setup(), with a step between the load of Events and the load of Handlers
function setupWith(between) {
  const dom = createDom({});
  const extension = (name) => path.join(EXT_ROOT, 'extensions', name, 'estructura.' + name + '.js');
  globalThis.document = dom.document;
  for (const file of [path.join(ROOT, 'estructura.umd.js'), extension('events'), extension('handlers')]) { delete require.cache[require.resolve(file)]; }
  delete globalThis._e;
  dom._events = load('events').events;
  between(dom);
  dom._handlers = load('handlers').handlers;
  dom._handlers.console(false);
  dom._handlers.config({ errors: 'throw' });
  return dom;
}

// A view with one element. show() replaces it by a new one (with the same ID unless another is given), as
// view.innerHTML = '…' does: the old element leaves the document without .end().
function viewOf(dom) {
  const view = dom.el('div', { id: 'view' });
  let current = null;
  const show = (value, id) => {
    if (current) { view.removeChild(current); }
    current = dom.el('b', { 'data-e-handler': 'paint', 'data-e-handler-id': id || 'i', 'data-e-handler-event': 'click', 'data-v': value }, view);
    return current;
  };
  return { view, show };
}

// The handler notes the element it runs with: its value, the one of its copy, and whether it is in the document
function painter(dom) {
  const seen = [];
  const handlers = {
    paint() { seen.push(this.liveElement.getAttribute('data-v') + ' ' + this.initialElement.getAttribute('data-v') + ' ' + dom.html.contains(this.liveElement)); }
  };
  return { seen, handlers };
}

test('R-HND-1: HTML replaced before .end(view) and .start(view): the handler runs with the new element', () => {
  // Also as in IE: without WeakMap and Map (the caches are arrays) and without isConnected
  for (const options of [{}, { hide: ['WeakMap', 'Map'], noIsConnected: true }]) {
    const dom = setup(options);
    const { seen, handlers } = painter(dom);
    const { show } = viewOf(dom);
    let shown = show('one');
    dom._handlers(handlers).start();               // The page loads: the whole document
    click(dom, shown);

    for (const value of ['two', 'three']) {
      shown = show(value);                         // The view is replaced first, then ended and started
      dom._handlers(handlers).end('#view');
      dom._handlers(handlers).start('#view');
      click(dom, shown);
    }

    // And it does not last: the documented order (end, replace, start) works afterwards
    dom._handlers(handlers).end('#view');
    shown = show('four');
    dom._handlers(handlers).start('#view');
    click(dom, shown);

    assert.deepEqual(seen, ['one one true', 'two two true', 'three three true', 'four four true'], JSON.stringify(options));
    assert.equal(dom.html.listenerCount(), 1, 'one native listener');
    assert.deepEqual(dom.errors, []);
  }
});

test('R-HND-1: the same after .start(view), with .end() and .start() of the whole document', () => {
  const dom = setup();
  const { seen, handlers } = painter(dom);
  const { show } = viewOf(dom);
  let shown = show('one');
  dom._handlers(handlers).start('#view');
  click(dom, shown);

  shown = show('two');
  dom._handlers(handlers).end();
  dom._handlers(handlers).start();
  click(dom, shown);
  assert.deepEqual(seen, ['one one true', 'two two true']);
});

test('R-HND-1: the same when the view is ended with another argument than it was started with, or not ended', () => {
  const dom = setup();
  const { seen, handlers } = painter(dom);
  const { view, show } = viewOf(dom);
  let shown = show('one');
  dom._handlers(handlers).start('#view');
  click(dom, shown);

  shown = show('two');
  dom._handlers(handlers).end(view);
  dom._handlers(handlers).start(view);
  click(dom, shown);

  // Without .end(): the element that has the ID now takes the place of the one that left the document
  shown = show('three');
  dom._handlers(handlers).start('#view');
  click(dom, shown);
  assert.deepEqual(seen, ['one one true', 'two two true', 'three three true']);
  assert.equal(dom.html.listenerCount(), 1);
});

test('R-HND-1: .end() without arguments releases the elements that left the document without .end()', () => {
  for (const options of [{}, { hide: ['WeakMap', 'Map'], noIsConnected: true }]) {
    const dom = setup(options);
    const { handlers } = painter(dom);
    const { view, show } = viewOf(dom);
    const old = show('one', 'old');
    dom._handlers(handlers).start('#view');
    show('two', 'new');                            // Another ID: no element takes the place of the old one
    dom._handlers(handlers).start(view);
    assert.equal(handlers.paint.old.liveElement, old, 'still registered');

    dom._handlers(handlers).end();
    assert.deepEqual(Object.keys(handlers.paint), [], 'the contexts of both elements are deleted');
    assert.equal(dom.html.listenerCount(), 0);
  }
});

test('R-HND-1: a "host" property does not lead an element that left the document back into it', () => {
  const dom = setup();
  const handlers = { paint() {}, panel() {} };
  const panel = dom.el('div', { 'data-e-handler': 'panel', 'data-e-handler-id': 'p' }, dom.el('div', { id: 'box' }));
  const inside = dom.el('span', {}, panel);
  const { show } = viewOf(dom);
  // Only a ShadowRoot is left through its host: <a> has a String there, and a custom element anything
  show('one', 'old').host = inside;
  dom._handlers(handlers).start('#box');
  dom._handlers(handlers).start('#view');
  handlers.panel.p.unmount();
  show('two', 'new');

  dom._handlers(handlers).end();
  assert.deepEqual(Object.keys(handlers.paint), [], 'released, though its "host" is inside an unmounted element');
  assert.deepEqual(Object.keys(handlers.panel), ['p'], 'the unmounted element, whose comment is in the page, can still be mounted');
});

test('Control: an unmounted element is not taken for one that left the document', () => {
  const dom = setup();
  const handlers = { panel() {} };
  const first = dom.el('div', { 'data-e-handler': 'panel', 'data-e-handler-id': 'p' });
  dom._handlers(handlers).start();
  handlers.panel.p.unmount();

  // A repeated ID in the document does not take its context
  const box = dom.el('div', { id: 'box' });
  dom.el('div', { 'data-e-handler': 'panel', 'data-e-handler-id': 'p' }, box);
  dom._handlers(handlers).start('#box');
  assert.equal(handlers.panel.p.liveElement, first);
  assert.equal(handlers.panel.p.mount(), first);
  assert.equal(dom.body.contains(first), true);
});

test('R-HND-3: .end(node) looks for what it ends inside the node, not among every started element', () => {
  const reads = [5, 300].map((outside) => {
    const dom = setup();
    const handlers = { a() {} };
    const big = dom.el('div', { id: 'big' });
    for (let i = 0; i < outside; i++) {
      dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'o' + i, 'data-e-handler-event': 'click' }, dom.el('p', {}, big));
    }
    const view = dom.el('div', { id: 'view' });
    dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'v', 'data-e-handler-event': 'click' }, view);
    dom._handlers(handlers).start();

    dom.stats.parentReads = 0;
    dom._handlers(handlers).end(view);
    assert.equal(handlers.a.v, undefined, 'the element of the view is ended');
    assert.equal(Object.keys(handlers.a).length, outside, 'the others are not');
    return dom.stats.parentReads;
  });
  assert.equal(reads[0], reads[1], 'the same work with 5 and with 300 elements outside the node: ' + reads.join(' and ') + ' reads of parentNode');
});

test('HND-1: content started later with its own scope runs before the handlers of its ancestors', () => {
  const dom = setup();
  const ran = [];
  const handlers = { outer() { ran.push('outer'); }, inner() { ran.push('inner'); } };
  const main = dom.el('main', { 'data-e-handler': 'outer', 'data-e-handler-id': 'ext', 'data-e-handler-event': 'click' });
  const view = dom.el('div', { id: 'view' }, main);
  const attrs = { 'data-e-handler': 'inner', 'data-e-handler-id': 'int', 'data-e-handler-event': 'click' };
  dom._handlers(handlers).start();

  let button = dom.el('button', attrs, view);
  dom._handlers(handlers).start('#view');
  click(dom, button);
  assert.deepEqual(ran, ['inner']);

  dom._handlers(handlers).end('#view');
  view.removeChild(button);
  button = dom.el('button', Object.assign({ 'data-e-handler-propagation': '' }, attrs), view);
  dom._handlers(handlers).start('#view');
  ran.length = 0;
  click(dom, button);
  assert.deepEqual(ran, ['inner', 'outer']);
});

test('HND-4: .end() undoes what .start() registered, whatever the attributes say by then', () => {
  for (const [what, name, value] of [['event', 'data-e-handler-event', 'dblclick'], ['id', 'data-e-handler-id', 'new'], ['handler', 'data-e-handler', null]]) {
    const dom = setup();
    const ran = [];
    const handlers = { act(event) { ran.push(event.type); } };
    const box = dom.el('div', { id: 'box' });
    const button = dom.el('button', { 'data-e-handler': 'act', 'data-e-handler-id': 'old', 'data-e-handler-event': 'click' }, box);
    dom._handlers(handlers).start('#box');
    if (value) { button.setAttribute(name, value); }
    else { button.removeAttribute(name); }

    dom._handlers(handlers).end('#box');
    click(dom, button);
    assert.deepEqual(ran, [], what);
    assert.equal(handlers.act.old, undefined, what + ': the context is deleted');
    assert.equal(dom.html.listenerCount(), 0, what + ': the listener is removed');

    // With the new event, the next .start() answers only to it
    if (what === 'event') {
      dom._handlers(handlers).start('#box');
      click(dom, button);
      dom.dispatch(button, 'dblclick', { bubbles: true });
      assert.deepEqual(ran, ['dblclick']);
    }
  }
});

test('HND-6: a scope ended with another argument than it was started with works when it is started again', () => {
  const dom = setup();
  let runs = 0;
  const handlers = { act() { runs++; } };
  const section = dom.el('section', { id: 'sect' });
  const button = dom.el('button', { 'data-e-handler': 'act', 'data-e-handler-id': 'z1', 'data-e-handler-event': 'click' }, section);
  const start = (node) => (node ? dom._handlers(handlers).start(node) : dom._handlers(handlers).start());
  const end = (node) => (node ? dom._handlers(handlers).end(node) : dom._handlers(handlers).end());

  for (const [started, ended] of [['#sect', '#sect'], ['#sect', section], [null, '#sect'], [section, null]]) {
    runs = 0;
    start(started);
    end(ended);
    start(started);
    click(dom, button);
    assert.equal(runs, 1, 'started with ' + (started && started.tagName || started) + ', ended with ' + (ended && ended.tagName || ended));
    assert.ok(handlers.act.z1);
    end(started);
    assert.equal(dom.html.listenerCount(), 0);
  }
});

test('HND-5, R-HND-9: .end() during _events.pause() removes the handlers and their native listeners', () => {
  const dom = setup();
  const ran = [];
  const handlers = {
    focus() { ran.push(this && this.liveElement ? 'focus with context' : 'focus without context'); },
    press() { ran.push('press'); }
  };
  const box = dom.el('div', { id: 'box' });
  const input = dom.el('input', { 'data-e-handler': 'focus', 'data-e-handler-id': 'f1', 'data-e-handler-event': 'focus' }, box);
  const button = dom.el('button', { 'data-e-handler': 'press', 'data-e-handler-id': 'b1', 'data-e-handler-event': 'click' }, box);
  const act = () => { dom.dispatch(input, 'focus'); click(dom, button); };
  dom._handlers(handlers).start('#box');
  assert.equal(dom.stats.added - dom.stats.removed, 2, 'one on the input (focus does not bubble) and one on <html>');

  dom._events.pause();
  dom._handlers(handlers).end('#box');
  assert.equal(dom.stats.added - dom.stats.removed, 0, 'no native listener is left');
  dom._events.resume();
  act();
  assert.deepEqual(ran, []);

  dom._handlers(handlers).start('#box');
  act();
  assert.deepEqual(ran, ['focus with context', 'press']);
  assert.equal(dom.stats.added - dom.stats.removed, 2);
  assert.deepEqual(dom.errors, []);
});

test('R-HND-9: .end() during _events.pause() leaves Events paused', () => {
  const dom = setup();
  let heard = 0;
  const handlers = { press() {} };
  const button = dom.el('button', { 'data-e-handler': 'press', 'data-e-handler-id': 'b1', 'data-e-handler-event': 'click' });
  dom._events(button).on('click', () => { heard++; });
  dom._handlers(handlers).start();

  dom._events.pause();
  dom._handlers(handlers).end();
  click(dom, button);
  assert.equal(heard, 0, 'still paused');
  dom._events.resume();
  click(dom, button);
  assert.equal(heard, 1);

  // Not paused: .end() does not pause it
  dom._handlers(handlers).start();
  dom._handlers(handlers).end();
  click(dom, button);
  assert.equal(heard, 2);
});

test('R-HND-9: Events paused while Handlers loads: once resumed, .end() during another pause removes the listeners', () => {
  const dom = setupWith((loading) => { loading._events.pause(); });
  const ran = [];
  const handlers = { press() { ran.push('press'); } };
  const button = dom.el('button', { 'data-e-handler': 'press', 'data-e-handler-id': 'b1', 'data-e-handler-event': 'click' });
  dom._events.resume();
  dom._handlers(handlers).start();

  dom._events.pause();
  dom._handlers(handlers).end();
  assert.equal(dom.stats.added - dom.stats.removed, 0, 'no native listener is left');
  dom._events.resume();
  dom._handlers(handlers).start();
  click(dom, button);
  assert.deepEqual(ran, ['press']);
});

test('R-HND-9: with an Events that does not tell whether it is paused, .end() never pauses it', () => {
  const dom = setupWith((loading) => {
    // The manual trigger that Handlers asks with (on an object that is not a node) does nothing in this Events
    const deaf = { on() { return deaf; }, off() { return deaf; } };
    loading._events = globalThis._events = new Proxy(globalThis._events, {
      apply: (events, self, args) => (args[0] && !args[0].nodeType ? deaf : Reflect.apply(events, self, args))
    });
  });
  const ran = [];
  const handlers = { press() { ran.push('press'); } };
  const button = dom.el('button', { 'data-e-handler': 'press', 'data-e-handler-id': 'b1', 'data-e-handler-event': 'click' });
  dom._handlers(handlers).start();
  dom._handlers(handlers).end();
  dom._handlers(handlers).start();
  click(dom, button);
  assert.deepEqual(ran, ['press'], 'Events is not left paused');
});

test('HND-7: an event dispatched without bubbling runs only the handlers of its target', () => {
  const dom = setup();
  const ran = [];
  const handlers = { open(event) { ran.push(event.type + ' on ' + this.liveElement.getAttribute('id')); } };
  const outer = dom.el('details', { id: 'd1', 'data-e-handler': 'open', 'data-e-handler-id': 'd1', 'data-e-handler-event': 'toggle invalid' });
  const inner = dom.el('details', { id: 'd2' }, outer);
  dom._handlers(handlers).start();
  dom.dispatch(inner, 'toggle');
  dom.dispatch(inner, 'invalid');
  assert.deepEqual(ran, []);
  dom.dispatch(outer, 'toggle');
  assert.deepEqual(ran, ['toggle on d1']);
});

test('R-HND-2: an element whose start fails is not left half started, and the next .start() processes it', () => {
  const dom = setup();
  const ran = [];
  function a() { ran.push('a ' + this.liveElement.getAttribute('data-e-handler-id')); }
  const fine = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click' });
  const wrong = dom.el('button', { 'data-e-handler': 'a, b', 'data-e-handler-id': 'y', 'data-e-handler-event': 'click' });
  assert.throws(() => dom._handlers({ a }).start(), /Unknown handler: b/);
  assert.deepEqual(Object.keys(a), ['x'], 'the context that the failed element had created is deleted');

  // The group now has the handler: the element is started with it, and the other one is not started twice
  dom._handlers({ a, b() { ran.push('b'); } }).start();
  click(dom, wrong);
  click(dom, fine);
  assert.deepEqual(ran, ['a y', 'b', 'a x']);
  assert.deepEqual(dom.errors, []);
});

test('R-HND-2: an element with data-e-handler-ignore whose start fails is mounted again, with its attribute', () => {
  const dom = setup();
  const handlers = { panel() {} };
  const hidden = dom.el('div', { 'data-e-handler': 'panel, missing', 'data-e-handler-id': 'h', 'data-e-handler-ignore': '' });
  assert.throws(() => dom._handlers(handlers).start(), /Unknown handler: missing/);
  assert.equal(dom.body.contains(hidden), true, 'back in the document');
  assert.equal(hidden.hasAttribute('data-e-handler-ignore'), true);
  assert.deepEqual(Object.keys(handlers.panel), []);

  hidden.setAttribute('data-e-handler', 'panel');
  dom._handlers(handlers).start();
  assert.equal(dom.body.contains(hidden), false, 'unmounted by the start that works');
  assert.equal(handlers.panel.h.mount(), hidden);
});

// ---- Third review: what an application can do between two calls

const boxWith = (dom, id, attrs) => {
  const box = dom.el('div', { id });
  return { box, item: dom.el('b', attrs, box) };
};

test('T-HND-11: .start() uses the same list of elements until .end() is called with its argument', () => {
  const dom = setup();
  let ticks = 0;
  const handlers = { tick() { ticks++; } };
  dom.el('b', { 'data-e-handler': 'tick', 'data-e-handler-id': 't', 'data-e-handler-start': '' });
  boxWith(dom, 'modal', { 'data-e-handler': 'tick', 'data-e-handler-id': 'm' });
  dom._handlers(handlers).start();
  assert.equal(ticks, 1);

  // Content that waits for the .start() of its own group: with a new search, this group would fail with it
  boxWith(dom, 'widget', { 'data-e-handler': 'play', 'data-e-handler-id': 'p' });
  dom._handlers(handlers).end('#modal');
  dom._handlers(handlers).start();
  assert.equal(ticks, 2, 'the elements that were already started run their -start handlers again');
  assert.throws(() => { dom._handlers(handlers).end(); dom._handlers(handlers).start(); }, /Unknown handler: play/, 'after .end() the elements are looked for again');

  // Also after .end() of a group that has only some of them
  const page = setup();
  const ran = [];
  const both = { a() { ran.push('a'); }, b() { ran.push('b'); } };
  for (const name of ['a', 'b']) { page.el('i', { 'data-e-handler': name, 'data-e-handler-id': name }); }
  page._handlers(both).start();
  page._handlers({ b: both.b }).end();
  const added = page.el('i', { 'data-e-handler': 'a', 'data-e-handler-id': 'added', 'data-e-handler-event': 'click' });
  page._handlers(both).start();
  page.dispatch(added, 'click', { bubbles: true });
  assert.deepEqual(ran, ['a']);
});

test('T-HND-14: .end(selector) also ends what is inside the node that the selector finds now', () => {
  const dom = setup();
  const ran = [];
  const handlers = { a() { ran.push(this.liveElement.getAttribute('data-e-handler-id')); } };
  const view = (id) => boxWith(dom, 'view', { 'data-e-handler': 'a', 'data-e-handler-id': id, 'data-e-handler-event': 'click' });
  for (const how of ['node', 'document']) {
    const first = view('one');
    dom._handlers(handlers).start('#view');
    // Added later, and started on its own, inside the node that the selector finds until now
    const added = dom.el('b', { 'data-e-handler': 'a', 'data-e-handler-id': 'added' }, first.box);
    dom._handlers(handlers).start(added);
    dom.body.removeChild(first.box);
    const second = view('two');
    dom._handlers(handlers).start(how === 'node' ? second.box : undefined);
    click(dom, second.item);
    assert.deepEqual(ran, ['two']);
    dom._handlers(handlers).end('#view');
    click(dom, second.item);
    assert.deepEqual(ran, ['two'], 'started from the ' + how);
    assert.deepEqual(Object.keys(handlers.a), []);
    dom._handlers(handlers).end();
    dom.body.removeChild(second.box);
    ran.length = 0;
  }
  assert.deepEqual(dom.errors, []);
});

test('T-HND-15: the elements that a -start handler replaces are not started once they are out of the page', () => {
  const dom = setup();
  const ran = [];
  const box = dom.el('div', { id: 'box' });
  const element = (name, id, more) => dom.el('b', Object.assign({ 'data-e-handler': name, 'data-e-handler-id': id }, more), box);
  const handlers = {
    guard() {
      dom._handlers(handlers).end(box);
      for (const node of box.childNodes.slice()) { box.removeChild(node); }
      element('login', 'login', { 'data-e-handler-event': 'click' });
      dom._handlers(handlers).start(box);
    },
    load() { ran.push('load'); },
    login() { ran.push('login'); }
  };
  element('guard', 'g', { 'data-e-handler-start': '' });
  element('load', 'l', { 'data-e-handler-start': '', 'data-e-handler-event': 'click' });
  dom._handlers(handlers).start(box);
  click(dom, box.childNodes[0]);
  assert.deepEqual(ran, ['login']);
  assert.deepEqual([Object.keys(handlers.guard), Object.keys(handlers.load), Object.keys(handlers.login)], [[], [], ['login']]);
  dom._handlers(handlers).end(box);
  assert.equal(dom.html.listenerCount(), 0);
  assert.deepEqual(dom.errors, []);
});

test('T-HND-15: a -start handler that writes its content again and starts it: the content runs once', () => {
  const dom = setup();
  const ran = [];
  const list = dom.el('div', { 'data-e-handler': 'list', 'data-e-handler-id': 'list', 'data-e-handler-start': '' });
  const items = dom.el('div', { id: 'items' }, list);
  const item = (value) => dom.el('b', { 'data-e-handler': 'item', 'data-e-handler-id': '1', 'data-e-handler-start': '', 'data-v': value }, items);
  const handlers = {
    list() { items.removeChild(items.childNodes[0]); item('new'); dom._handlers(handlers).start(items); },
    item() { ran.push(this.liveElement.getAttribute('data-v')); }
  };
  item('old');
  dom._handlers(handlers).start();
  assert.deepEqual(ran, ['new']);
});

test('T-HND-8: an element with data-e-handler-ignore waits, with its content, until it is mounted and started', () => {
  // What the application calls once .start() has unmounted the panel, and what has run by then
  const flows = {
    'nothing': [() => {}, []],
    'start': [({ start }) => { start(); }, []],
    'mount': [({ mount }) => { mount(); }, []],
    'start, mount': [({ start, mount }) => { start(); mount(); }, []],
    'mount, start': [({ mount, start }) => { mount(); start(); }, ['setup p', 'inner b']],
    'start, mount, start': [({ mount, start }) => { start(); mount(); start(); }, ['setup p', 'inner b']],
    'mount, start(panel)': [({ mount, startPanel }) => { mount(); startPanel(); }, ['setup p', 'inner b']],
    'mount, end, start': [({ mount, end, start }) => { mount(); end(); start(); }, ['setup p', 'inner b']],
    'mount, start, start': [({ mount, start }) => { mount(); start(); start(); }, ['setup p', 'inner b', 'setup p', 'inner b']]
  };
  for (const flow of Object.keys(flows)) {
    const dom = setup();
    const ran = [];
    const note = (name) => function () { ran.push(name + ' ' + (this.liveElement ? this.liveElement.getAttribute('data-e-handler-id') : 'WITHOUT ELEMENT')); };
    const handlers = { panel: note('panel'), setup: note('setup'), inner: note('inner') };
    const box = dom.el('div', { id: 'box' });
    const panel = dom.el('section', { 'data-e-handler': 'panel', 'data-e-handler-id': 'p', 'data-e-handler-ignore': '', 'data-e-handler-event': 'click', 'data-e-handler-start': 'setup' }, box);
    const button = dom.el('button', { 'data-e-handler': 'inner', 'data-e-handler-id': 'b', 'data-e-handler-event': 'click', 'data-e-handler-start': '', 'data-e-handler-propagation': '' }, panel);
    const calls = {
      start: () => { dom._handlers(handlers).start(box); },
      startPanel: () => { dom._handlers(handlers).start(panel); },
      end: () => { dom._handlers(handlers).end(box); },
      mount: () => { assert.equal(handlers.panel.p.mount(), panel); }
    };
    calls.start();
    assert.equal(panel.isConnected, false);
    assert.deepEqual(ran, []);

    flows[flow][0](calls);
    assert.deepEqual(ran, flows[flow][1], flow);
    ran.length = 0;
    click(dom, button);
    assert.deepEqual(ran, flows[flow][1].length ? ['inner b', 'panel p'] : [], flow + ': click');

    dom._handlers(handlers).end(box);
    assert.deepEqual([handlers.panel, handlers.setup, handlers.inner].map((fn) => Object.keys(fn).length), [0, 0, 0], flow + ': .end()');
    assert.equal(dom.html.listenerCount(), 0, flow + ': listeners');
    assert.deepEqual(dom.errors, [], flow);
  }
});

test('W-HND-2: .start() does not process what is inside an element with data-e-handler-ignore at that time', () => {
  for (const options of [{}, { hide: ['WeakMap', 'Map'], noIsConnected: true }]) {
    const dom = setup(options);
    const ran = [];
    const handlers = { a() { ran.push(this.liveElement.getAttribute('data-e-handler-id')); } };
    const start = () => { dom._handlers(handlers).start(zone); return ran.splice(0); };
    const add = (id, parent, attrs) => dom.el('b', Object.assign({ 'data-e-handler': 'a', 'data-e-handler-id': id, 'data-e-handler-start': '' }, attrs), parent);
    const zone = dom.el('div', { id: 'zone' });
    const before = add('before', zone);
    add('nested', before);
    const panel = add('panel', zone, { 'data-e-handler-ignore': '' });
    const [, two] = ['one', 'two', 'three'].map((id) => add(id, panel));
    add('other', zone, { 'data-e-handler-ignore': '' });
    const after = add('after', zone);
    assert.deepEqual(start(), ['before', 'nested', 'after']);

    // The page takes an element out of it: only that one is started, not the ones that follow it in the list
    zone.appendChild(two);
    assert.deepEqual(start(), ['before', 'nested', 'two', 'after']);
    assert.deepEqual(Object.keys(handlers.a).sort(), ['after', 'before', 'nested', 'other', 'panel', 'two']);

    // And puts others in it, that came before it or after another one with the attribute
    panel.appendChild(before);
    panel.appendChild(after);
    assert.deepEqual(start(), ['two']);
    // Unless they are what .start() is given, with what they contain
    dom._handlers(handlers).start(before);
    assert.deepEqual(ran.splice(0), ['before', 'nested']);

    handlers.a.panel.mount();
    assert.deepEqual(start(), ['before', 'nested', 'panel', 'one', 'two', 'three', 'after']);
    assert.deepEqual(dom.errors, []);
  }
});

test('T-HND-8: starting the only element of a scope once it is mounted does not make the next .start() search again', () => {
  const dom = setup();
  const handlers = { panel() {} };
  const { box } = boxWith(dom, 'box', { 'data-e-handler': 'panel', 'data-e-handler-id': 'p', 'data-e-handler-ignore': '' });
  dom._handlers(handlers).start(box);
  handlers.panel.p.mount();
  dom._handlers(handlers).start(box);
  dom.el('b', { 'data-e-handler': 'unknown', 'data-e-handler-id': 'u' }, box);
  assert.doesNotThrow(() => { dom._handlers(handlers).start(box); });
});

test('T-HND-13: the listeners that the page removed from <html> are back with the next .start()', () => {
  const dom = setup();
  const ran = [];
  const handlers = { a() { ran.push(this.liveElement.getAttribute('data-e-handler-id')); } };
  const one = boxWith(dom, 'one', { 'data-e-handler': 'a', 'data-e-handler-id': '1', 'data-e-handler-event': 'click' });
  dom._handlers(handlers).start('#one');
  dom._events(dom.html).off('click');
  click(dom, one.item);
  assert.deepEqual(ran, []);
  const two = boxWith(dom, 'two', { 'data-e-handler': 'a', 'data-e-handler-id': '2', 'data-e-handler-event': 'click' });
  dom._handlers(handlers).start('#two');
  click(dom, two.item);
  click(dom, one.item);
  assert.deepEqual(ran, ['2', '1']);
  assert.equal(dom.html.listenerCount('click'), 1);
});
