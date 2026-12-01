'use strict';
// Events extension in a browser without the options object of addEventListener (IE9-11, Chrome < 51, Firefox
// < 49, Safari < 10), where the third argument is the boolean useCapture. The window defined below, before the
// extension loads, reads that argument as those browsers do, so the support check finds no support.
const test = require('node:test');
const assert = require('node:assert/strict');

// A target of those browsers: the third argument is converted to a boolean, and a listener is found again (to
// remove it, or not to add it twice) by type, function and that boolean. dispatch() runs the capture phase on the
// ancestors, then the target, then the bubbling phase.
class LegacyTarget {
  constructor(parent) {
    this.parent = parent || null;
    this.listeners = [];
  }

  addEventListener(type, fn, capture) {
    capture = !!capture;
    if (this.listeners.some((l) => l.type === type && l.fn === fn && l.capture === capture)) { return; }
    this.listeners.push({ type, fn, capture });
  }

  removeEventListener(type, fn, capture) {
    capture = !!capture;
    const index = this.listeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
    if (index !== -1) { this.listeners.splice(index, 1); }
  }

  dispatch(type) {
    const event = { type, target: this };
    const chain = [];
    for (let node = this; node; node = node.parent) { chain.push(node); }
    const run = (node, phase) => {
      for (const listener of node.listeners.slice()) {
        if (listener.type !== type || node.listeners.indexOf(listener) === -1) { continue; }
        if ((phase === 'capture' && !listener.capture) || (phase === 'bubble' && listener.capture)) { continue; }
        listener.fn.call(node, event);
      }
    };
    for (let i = chain.length - 1; i > 0; i--) { run(chain[i], 'capture'); }
    run(this, 'target');
    for (let i = 1; i < chain.length; i++) { run(chain[i], 'bubble'); }
  }
}

globalThis.window = new LegacyTarget();
const { load } = require('./_load.js');
const { events: _events } = load('events');

test('H-06.1: without capture the listener is registered for the bubbling phase', () => {
  const parent = new LegacyTarget();
  const child = new LegacyTarget(parent);
  const order = [];
  _events(parent).on('click', () => { order.push('bubble'); });
  _events(parent).on('click', () => { order.push('capture'); }, { capture: true });
  assert.deepEqual(parent.listeners.map((l) => l.capture), [false, true]);
  child.dispatch('click');
  assert.deepEqual(order, ['capture', 'bubble']);
});

test('H-06.1: .off() removes the native listener', () => {
  const target = new LegacyTarget();
  _events(target).on('click', () => {});
  _events(target).on('keyup', () => {}, { passive: true });
  _events(target).off();
  assert.equal(target.listeners.length, 0);
});

test('H-06.1: .off() and .on() again do not run the callbacks twice', () => {
  const target = new LegacyTarget();
  let runs = 0;
  _events(target).on('click', () => { runs++; });
  _events(target).off('click');
  _events(target).on('click', () => { runs++; });
  target.dispatch('click');
  assert.equal(runs, 1);
  assert.equal(target.listeners.length, 1);
});

test('H-06.1: a "once" registration made twice leaves no listener', () => {
  const target = new LegacyTarget();
  let runs = 0;
  _events(target).on('click', () => { runs++; }, { once: true });
  target.dispatch('click');
  _events(target).on('click', () => { runs++; }, { once: true });
  target.dispatch('click');
  target.dispatch('click');
  assert.equal(runs, 2);
  assert.equal(target.listeners.length, 0);
});

test('H-06.1: aborting a signal removes the native listener, which never got the signal', () => {
  const target = new LegacyTarget();
  const controller = new AbortController();
  let runs = 0;
  _events(target).on('click', () => { runs++; }, { signal: controller.signal });
  controller.abort();
  target.dispatch('click');
  assert.equal(runs, 0);
  assert.equal(target.listeners.length, 0);
});

test('Control: a capture registration is removed with .off(name, { capture: true })', () => {
  const target = new LegacyTarget();
  let runs = 0;
  _events(target).on('click', () => { runs++; }, { capture: true });
  target.dispatch('click');
  _events(target).off('click', { capture: true });
  target.dispatch('click');
  assert.equal(runs, 1);
  assert.equal(target.listeners.length, 0);
});

test('Control: loading the extension leaves no listener on window', () => {
  assert.equal(globalThis.window.listeners.length, 0);
});
