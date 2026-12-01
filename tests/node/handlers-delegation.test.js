'use strict';
// Handlers extension: the delegated listener of bubbling events (one registration per .start() scope and event
// type), the names in data-e-handler-event, and the events registered on each element because they do not
// bubble. Runs on the DOM of _fake-dom.js, which counts native listeners and reads of parentNode.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./_fake-dom.js');

const click = (dom, node) => dom.dispatch(node, 'click', { bubbles: true });
const idOf = (ctx) => ctx.liveElement.getAttribute('data-e-handler-id');

test('H-07.3a: an event walks the DOM once per scope, whatever the number of elements', () => {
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

  // A second scope over part of the same elements adds one walk, not one per element
  dom._handlers(handlers).start('#scope');
  dom.stats.parentReads = 0;
  click(dom, plain);
  assert.equal(dom.stats.parentReads, 2 * dom.depth(plain));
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
