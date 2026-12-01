'use strict';
// Handlers extension in ES5-era browsers: nodes without isConnected (IE, Edge Legacy), no WeakMap or no Map
// (IE9, IE10), and console methods that need console as receiver (IE10/11, old WebKit). Runs on the DOM of
// _fake-dom.js; setup({ hide }) loads the extensions while those globals are undefined.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./_fake-dom.js');

// gc() for the test that checks that events are not kept
require('node:v8').setFlagsFromString('--expose-gc');
const gc = require('node:vm').runInNewContext('gc');

const click = (dom, node) => dom.dispatch(node, 'click', { bubbles: true });

test('H-07.2: without isConnected, data-e-handler-ignore, unmount() and mount() work', () => {
  const dom = setup({ noIsConnected: true });
  const handlers = { panel() {} };
  const panel = dom.el('div', { 'data-e-handler': 'panel', 'data-e-handler-id': 'p' });
  const hidden = dom.el('div', { 'data-e-handler': 'panel', 'data-e-handler-id': 'h', 'data-e-handler-ignore': '' });
  dom._handlers(handlers).start();

  assert.equal(dom.body.contains(hidden), false, 'the ignored element is unmounted');
  assert.equal(hidden.hasAttribute('data-e-handler-ignore'), false);
  assert.equal(handlers.panel.h.mounted, false);
  assert.equal(handlers.panel.h.mount(), hidden);
  assert.equal(dom.body.contains(hidden), true);
  assert.equal(handlers.panel.h.mounted, true);

  const fragment = handlers.panel.p.unmount();
  assert.equal(fragment && fragment.nodeType, 11);
  assert.equal(dom.body.contains(panel), false);
  assert.equal(handlers.panel.p.mount(), panel);
  assert.equal(dom.body.contains(panel), true);
});

test('H-07.2: data-e-handler-ignore stays on an element that could not be unmounted', () => {
  const dom = setup();
  const handlers = { panel() {} };
  const outside = dom.create('div');
  const hidden = dom.el('div', { 'data-e-handler': 'panel', 'data-e-handler-id': 'h', 'data-e-handler-ignore': '' }, outside);
  dom._handlers(handlers).start(outside);
  assert.equal(outside.contains(hidden), true);
  assert.equal(hidden.hasAttribute('data-e-handler-ignore'), true, 'not in the document: not unmounted');

  // In the document, a new .start() unmounts it
  dom.body.appendChild(outside);
  dom._handlers(handlers).end(outside);
  dom._handlers(handlers).start(outside);
  assert.equal(outside.contains(hidden), false);
  assert.equal(hidden.hasAttribute('data-e-handler-ignore'), false);
});

test('H-07.2: with WeakMap but without Map the caches use arrays', () => {
  const dom = setup({ hide: ['Map'] });
  let runs = 0;
  const button = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click' });
  dom._handlers({ a() { runs++; } }).start();
  click(dom, button);
  assert.equal(runs, 1);
});

test('N-07: the delegated listener does not keep the events (with and without WeakMap)', async () => {
  for (const hide of [['WeakMap', 'Map'], []]) {
    const dom = setup({ hide });
    let runs = 0;
    const button = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click' });
    const plain = dom.el('div', {});
    dom._handlers({ a() { runs++; } }).start();
    const refs = [];
    (() => {
      for (let i = 0; i < 3; i++) {
        refs.push(new WeakRef(click(dom, plain)));
        refs.push(new WeakRef(click(dom, button)));
      }
    })();
    assert.equal(runs, 3);
    assert.deepEqual(dom.errors, []);
    await new Promise((resolve) => setImmediate(resolve));
    gc();
    assert.equal(refs.filter((ref) => ref.deref()).length, 0, 'hidden: ' + hide.join());
  }
});

test('Control: without WeakMap, two overlapping scopes still run a handler once per event', () => {
  const dom = setup({ hide: ['WeakMap', 'Map'] });
  let runs = 0;
  const scope = dom.el('div', { id: 'scope' });
  const button = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click', 'data-e-handler-propagation': '' }, scope);
  const handlers = { a() { runs++; } };
  dom._handlers(handlers).start();
  dom._handlers(handlers).start('#scope');
  const event = click(dom, button);
  assert.equal(runs, 1);
  assert.equal(Object.keys(event).some((key) => /_e_handlers/.test(key)), false, 'the mark on the event is not enumerable');
});

test('H-07.4f: console methods are called with console as receiver, and a missing one is skipped', () => {
  const dom = setup();
  dom._handlers.console(true);
  const saved = console.info;
  let receiver = 'not called';
  console.info = function () { receiver = this; };
  try { dom._handlers({ a() {} }).public('first'); }
  finally { console.info = saved; }
  assert.equal(receiver, console);

  console.info = undefined;
  try { assert.doesNotThrow(() => dom._handlers({ a() {} }).public('second')); }
  finally { console.info = saved; }
});
