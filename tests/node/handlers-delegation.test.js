'use strict';
// Handlers extension: the delegated listener of bubbling events (one registration per .start() scope and event
// type), the names in data-e-handler-event, and the events registered on each element because they do not
// bubble. Runs on the DOM of _fake-dom.js, which counts native listeners and reads of parentNode.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./_fake-dom.js');

const click = (dom, node) => dom.dispatch(node, 'click', { bubbles: true });
const idOf = (ctx) => ctx.liveElement.getAttribute('data-e-handler-id');

test('H-07.3a: an event walks the DOM once, whatever the number of elements and scopes', () => {
  const dom = setup();
  let runs = 0;
  const handlers = { a() { runs++; } };
  const scope = dom.el('div', { id: 'scope' });
  let first;
  for (let i = 0; i < 20; i++) {
    const button = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'b' + i, 'data-e-handler-event': 'click' }, scope);
    first = first || button;
  }
  let plain = dom.body;
  for (let i = 0; i < 5; i++) { plain = dom.el('div', {}, plain); }
  dom._handlers(handlers).start();

  dom.stats.parentReads = 0;
  click(dom, plain);
  assert.equal(dom.stats.parentReads, dom.depth(plain), 'a click outside the handlers: one walk up to the root');

  dom.stats.parentReads = 0;
  click(dom, first);
  assert.equal(runs, 1);
  assert.equal(dom.stats.parentReads, 0, 'a click on a handler stops there');

  // A second scope over part of the same elements adds no walk
  dom._handlers(handlers).start('#scope');
  dom.stats.parentReads = 0;
  click(dom, plain);
  assert.equal(dom.stats.parentReads, dom.depth(plain));
  click(dom, first);
  assert.equal(runs, 2, 'still one run per click');
  assert.equal(dom.html.listenerCount(), 1, 'one native listener for click');
});

test('H-07.3b: event names are normalized as Events does ("CLICK", "onclick", "Click.ns", "FOCUS")', () => {
  for (const name of ['CLICK', 'onclick', 'Click.ns', 'ONCLICK']) {
    const dom = setup();
    let runs = 0;
    const button = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': name });
    dom._handlers({ a() { runs++; } }).start();
    click(dom, button);
    assert.equal(runs, 1, name);
  }

  const dom = setup();
  let focus = 0;
  const input = dom.el('input', { 'data-e-handler': 'f', 'data-e-handler-id': 'x', 'data-e-handler-event': 'FOCUS' });
  dom._handlers({ f() { focus++; } }).start();
  dom.dispatch(input, 'focus');
  assert.equal(focus, 1);
  assert.equal(input.listenerCount('focus'), 1, 'registered on the element: focus does not bubble');
  assert.equal(dom.html.listenerCount(), 0);
});

test('H-06.4b: a delegated event with a native name in uppercase letters runs its handler', () => {
  for (const name of ['webkitTransitionEnd', 'WEBKITTRANSITIONEND', 'MSPointerDown']) {
    const dom = setup();
    let runs = 0;
    const box = dom.el('div', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': name });
    const child = dom.el('span', {}, box);
    dom._handlers({ a() { runs++; } }).start();
    const real = name === 'MSPointerDown' ? name : 'webkitTransitionEnd';
    dom.dispatch(child, real, { bubbles: true });
    assert.equal(runs, 1, name);
    assert.equal(dom.html.listenerCount(real), 1, name);
  }
});

test('H-07.3c: pointerenter and pointerleave are registered on the element, like mouseenter', () => {
  const dom = setup();
  const seen = [];
  const parent = dom.el('div', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': 'pointerenter pointerleave' });
  const child = dom.el('span', {}, parent);
  dom._handlers({ a(event) { seen.push(event.type + (event.target === parent ? '' : ' from child')); } }).start();
  dom.dispatch(parent, 'pointerenter');
  dom.dispatch(child, 'pointerenter');
  dom.dispatch(child, 'pointerleave');
  dom.dispatch(parent, 'pointerleave');
  assert.deepEqual(seen, ['pointerenter', 'pointerleave']);
  assert.equal(parent.listenerCount(), 2);
  assert.equal(dom.html.listenerCount(), 0);

  // The list of events that do not bubble has no prototype: "constructor" is just another (bubbling) name
  const other = setup();
  const node = other.el('div', { 'data-e-handler': 'a', 'data-e-handler-id': 'y', 'data-e-handler-event': 'constructor' });
  other._handlers({ a() {} }).start();
  assert.equal(node.listenerCount(), 0);
  assert.equal(other.html.listenerCount('constructor'), 1);
});

test('Control: .end() removes the native listeners', () => {
  const dom = setup();
  let runs = 0;
  const buttons = [];
  for (let i = 0; i < 5; i++) {
    buttons.push(dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'b' + i, 'data-e-handler-event': 'click keyup' }));
  }
  const handlers = { a() { runs++; } };
  dom._handlers(handlers).start();
  click(dom, buttons[0]);
  dom.dispatch(buttons[1], 'keyup', { bubbles: true });
  assert.equal(runs, 2);
  assert.equal(dom.html.listenerCount(), 2, 'one per event type');
  dom._handlers(handlers).end();
  assert.equal(dom.html.listenerCount(), 0);
  click(dom, buttons[0]);
  assert.equal(runs, 2);
});

test('Control: .end() on part of a scope keeps the rest working', () => {
  const dom = setup();
  const ran = [];
  const handlers = { a() { ran.push(idOf(this)); } };
  const s1 = dom.el('div', { id: 's1' });
  const s2 = dom.el('div', { id: 's2' });
  const b1 = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x1', 'data-e-handler-event': 'click' }, s1);
  const b2 = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x2', 'data-e-handler-event': 'click' }, s2);
  dom._handlers(handlers).start();
  dom._handlers(handlers).end('#s1');
  click(dom, b1);
  click(dom, b2);
  assert.deepEqual(ran, ['x2']);
  assert.equal(dom.html.listenerCount(), 1);
  dom._handlers(handlers).end('#s2');
  assert.equal(dom.html.listenerCount(), 0);
});

test('Control: .end() of an element whose event list is only a namespace does not affect the others', () => {
  const dom = setup();
  let runs = 0;
  const handlers = { a() { runs++; } };
  const s1 = dom.el('div', { id: 's1' });
  dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': '.ns' }, s1);
  const other = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'y', 'data-e-handler-event': 'click' });
  dom._handlers(handlers).start();
  dom._handlers(handlers).end('#s1');
  click(dom, other);
  assert.equal(runs, 1);
  assert.equal(dom.html.listenerCount(), 1);
});

test('Control: .end() and .start() 100 times do not add listeners or runs', () => {
  const dom = setup();
  let runs = 0;
  const handlers = { a() { runs++; } };
  const button = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click' });
  dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'y', 'data-e-handler-event': 'click' });
  dom._handlers(handlers).start();
  for (let i = 0; i < 100; i++) {
    dom._handlers(handlers).end();
    assert.equal(dom.html.listenerCount(), 0);
    dom._handlers(handlers).start();
  }
  assert.equal(dom.html.listenerCount(), 1);
  assert.equal(dom.stats.added - dom.stats.removed, 1);
  click(dom, button);
  assert.equal(runs, 1);
});

test('Control: two overlapping scopes run a handler once, and .end() from either releases it', () => {
  const dom = setup();
  let runs = 0;
  const handlers = { a() { runs++; } };
  const s1 = dom.el('div', { id: 's1' });
  const b1 = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x1', 'data-e-handler-event': 'click', 'data-e-handler-propagation': '' }, s1);
  const b2 = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x2', 'data-e-handler-event': 'click' });
  dom._handlers(handlers).start();
  dom._handlers(handlers).start('#s1');
  click(dom, b1);
  assert.equal(runs, 1);

  dom._handlers(handlers).end('#s1');
  click(dom, b1);
  assert.equal(runs, 1);
  click(dom, b2);
  assert.equal(runs, 2);
  assert.equal(dom.html.listenerCount(), 1);

  dom._handlers(handlers).end();
  assert.equal(dom.html.listenerCount(), 0);
  dom._handlers(handlers).start();
  click(dom, b1);
  assert.equal(runs, 3);
});

test('Control: nested elements and data-e-handler-propagation', () => {
  const dom = setup();
  const ran = [];
  const handlers = { a() { ran.push(idOf(this)); } };
  const outer = dom.el('div', { 'data-e-handler': 'a', 'data-e-handler-id': 'outer', 'data-e-handler-event': 'click' });
  const mid = dom.el('div', { 'data-e-handler': 'a', 'data-e-handler-id': 'mid', 'data-e-handler-event': 'click', 'data-e-handler-propagation': '' }, outer);
  const inner = dom.el('div', { 'data-e-handler': 'a', 'data-e-handler-id': 'inner', 'data-e-handler-event': 'click' }, mid);
  dom._handlers(handlers).start();
  click(dom, inner);
  click(dom, mid);
  assert.deepEqual(ran, ['inner', 'mid', 'outer']);
});

test('Control: an event runs only the handlers of the elements that have it in data-e-handler-event', () => {
  const dom = setup();
  const ran = [];
  const handlers = { a(event) { ran.push(idOf(this) + ' ' + event.type); } };
  const outer = dom.el('div', { 'data-e-handler': 'a', 'data-e-handler-id': 'outer', 'data-e-handler-event': 'click' });
  // Without that event, an element does not stop it either
  const none = dom.el('div', { 'data-e-handler': 'a', 'data-e-handler-id': 'none' }, outer);
  const field = dom.el('div', { 'data-e-handler': 'a', 'data-e-handler-id': 'field', 'data-e-handler-event': 'input' }, none);
  dom._handlers(handlers).start();
  click(dom, field);
  dom.dispatch(field, 'input', { bubbles: true });
  assert.deepEqual(ran, ['outer click', 'field input']);
  assert.deepEqual(dom.errors, []);
});

test('Control: "click", a second .start() on the same scope and mouseenter', () => {
  const dom = setup();
  let clicks = 0, enters = 0, starts = 0;
  const handlers = { a() { clicks++; }, e() { enters++; }, s() { starts++; } };
  const button = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click.ns', 'data-e-handler-start': 's' });
  const box = dom.el('div', { 'data-e-handler': 'e', 'data-e-handler-id': 'y', 'data-e-handler-event': 'mouseenter' });
  const child = dom.el('span', {}, box);
  dom._handlers(handlers).start();
  dom._handlers(handlers).start();
  assert.equal(starts, 2, 'the start handlers run again');
  click(dom, button);
  assert.equal(clicks, 1, 'the listeners are not duplicated');
  dom.dispatch(child, 'mouseenter');
  dom.dispatch(box, 'mouseenter');
  assert.equal(enters, 1);
});

test('U-HND-2: the elements that get an event are decided when it arrives, before any handler runs', () => {
  // What the handler of a button inside a dialog, with data-e-handler-propagation, does with the elements around it
  const cases = {
    'ends the dialog': [({ end }) => { end(); }, ['close'], ['close', 'page 1']],
    'ends and removes the dialog': [({ end, remove }) => { end(); remove(); }, ['close'], null],
    'replaces the dialog by one with the same ID': [({ end, remove, add, start }) => { end(); remove(); add('2'); start(); }, ['close', 'dialog 2'], ['close', 'dialog 3']]
  };
  for (const name of Object.keys(cases)) {
    for (const options of [{}, { hide: ['WeakMap', 'Map'], noIsConnected: true }]) {
      const dom = setup(options);
      const [action, first, second] = cases[name];
      let ran = [], dialog, button;
      const note = (what) => function () { ran.push(what + ' ' + this.liveElement.getAttribute('data-v')); };
      const element = (what, parent, attrs) => dom.el('div', Object.assign({ 'data-e-handler': what, 'data-e-handler-id': what, 'data-e-handler-event': 'click' }, attrs), parent);
      const page = element('page', undefined, { 'data-v': '1' });
      const add = (value) => {
        dialog = element('dialog', page, { 'data-v': value });
        button = element('close', dialog, { 'data-e-handler-propagation': '' });
      };
      let value = 1;
      const steps = { end: () => dom._handlers(handlers).end(dialog), remove: () => page.removeChild(dialog), add: () => add(String(++value)), start: () => dom._handlers(handlers).start(dialog) };
      const handlers = { page: note('page'), dialog: note('dialog'), close() { ran.push('close'); action(steps); } };
      add('1');
      dom._handlers(handlers).start();
      click(dom, button);
      assert.deepEqual(ran, first, name);
      if (second) {
        ran = [];
        if (!handlers.close.close) { dom._handlers(handlers).start(button); }
        click(dom, button);
        assert.deepEqual(ran, second, name + ': the next click');
      }
      assert.deepEqual(dom.errors, [], name);
    }
  }
});

test('V-HND-2: an element that a previous handler of the event has ended runs none of its handlers, unless another has its place', () => {
  for (const middleware of [false, true]) {
    for (const is_replaced of [false, true]) {
      const dom = setup();
      const ran = [];
      const note = (name) => function (event, data, next) {
        ran.push(name + ' ' + this.liveElement.getAttribute('data-v'));
        if (next) { next(data); }
      };
      // Its list also runs "status" with the context of an element that goes on
      const dialogWith = (value) => dom.el('div', Object.assign({ 'data-e-handler': 'status.bar dialog', 'data-e-handler-id': 'dialog', 'data-e-handler-event': 'click', 'data-v': value },
        middleware ? { 'data-e-handler-middleware': '' } : {}));
      const handlers = {
        status: note('status'),
        dialog: note('dialog'),
        close() {
          ran.push('close');
          dom._handlers(handlers).end(dialog);
          if (is_replaced) {
            dom.body.removeChild(dialog);
            dom._handlers(handlers).start(dialogWith('2'));
          }
        }
      };
      dom.el('p', { 'data-e-handler': 'status', 'data-e-handler-id': 'bar', 'data-v': 'bar' });
      const dialog = dialogWith('1');
      const button = dom.el('button', { 'data-e-handler': 'close', 'data-e-handler-id': 'close', 'data-e-handler-event': 'click', 'data-e-handler-propagation': '' }, dialog);
      dom._handlers(handlers).start();
      click(dom, button);
      assert.deepEqual(ran, is_replaced ? ['close', 'status bar', 'dialog 2'] : ['close'], (middleware ? 'middleware' : 'sequential') + (is_replaced ? ', replaced' : ''));
      assert.deepEqual(dom.errors, []);
    }
  }
});

test('U-HND-2: an element started by a handler gets the next event, not the one that started it', () => {
  const dom = setup();
  const ran = [];
  const handlers = { open() { ran.push('open'); dom._handlers(handlers).start(menu); }, close() { ran.push('close'); } };
  const menu = dom.el('div', { 'data-e-handler': 'close', 'data-e-handler-id': 'menu', 'data-e-handler-event': 'click' });
  const bar = dom.el('div', { id: 'bar' }, menu);
  const button = dom.el('button', { 'data-e-handler': 'open', 'data-e-handler-id': 'open', 'data-e-handler-event': 'click', 'data-e-handler-propagation': '' }, bar);
  dom._handlers(handlers).start('#bar');
  click(dom, button);
  assert.deepEqual(ran, ['open']);
  click(dom, button);
  assert.deepEqual(ran, ['open', 'open', 'close']);
});

test('U-HND-4: an element whose events are paused does not stop the ones of the elements around it', () => {
  const dom = setup();
  const ran = [];
  const handlers = { a() { ran.push(idOf(this)); } };
  const outer = dom.el('div', { 'data-e-handler': 'a', 'data-e-handler-id': 'outer', 'data-e-handler-event': 'click' });
  const inner = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'inner', 'data-e-handler-event': 'click' }, outer);
  dom._handlers(handlers).start(inner);
  dom._events(dom.html).off('click', { pause: true });
  dom._handlers(handlers).start();
  click(dom, inner);
  assert.deepEqual(ran.splice(0), ['outer']);
  dom._events(dom.html).on('click', { resume: true });
  click(dom, inner);
  assert.deepEqual(ran, ['inner']);
});

test('U-HND-4: .start() leaves paused what the page paused with Events, and what it starts responds', () => {
  const dom = setup();
  let ran = [];
  const handlers = { a() { ran.push(idOf(this)); }, b() { ran.push(idOf(this)); } };
  const outer = dom.el('div', { 'data-e-handler': 'a', 'data-e-handler-id': 'outer', 'data-e-handler-event': 'click' });
  const notice = dom.el('div', { id: 'notice' }, outer);
  const inner = dom.el('button', { 'data-e-handler': 'b', 'data-e-handler-id': 'inner', 'data-e-handler-event': 'click', 'data-e-handler-propagation': '' }, notice);
  const after = (node) => { ran = []; click(dom, node); return ran.join(); };
  const html = () => dom._events(dom.html);

  dom._handlers({ a: handlers.a, b() {} }).start(outer);
  dom._handlers(handlers).end(notice);
  assert.equal(after(outer), 'outer');

  html().off('click', { pause: true });
  assert.equal(after(inner), '');
  dom._handlers(handlers).start('#notice');
  assert.equal(after(inner), 'inner', 'only what was started after the pause');
  assert.equal(after(outer), '');
  dom._handlers(handlers).start(outer);
  assert.equal(after(outer), '', 'a repeated .start() does not lift the pause');
  dom._events.pause();
  dom._handlers(handlers).start(outer);
  assert.equal(after(inner), '');
  dom._events.resume();
  assert.equal(after(inner), 'inner', 'nor does one during _events.pause()');

  html().on('click', { resume: true });
  assert.equal(after(inner), 'inner,outer', 'from the inside out, whatever the order of the listeners');
  assert.equal(after(outer), 'outer');
  dom._handlers(handlers).start();
  assert.equal(after(inner), 'inner,outer', 'and once');

  html().off('click');
  assert.equal(after(inner), '');
  dom._handlers(handlers).start('#notice');
  assert.equal(after(inner), 'inner,outer', 'the ones that the page removed are back');

  html().off('click', { pause: true });
  dom._handlers(handlers).end(notice);
  html().on('click', { resume: true });
  assert.equal(after(inner), 'outer');
  dom._handlers(handlers).end();
  assert.equal(dom.html.listenerCount(), 0);
  assert.deepEqual(dom.errors, []);
});
