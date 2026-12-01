'use strict';
// Events extension: event names. They are lowercased, except the native names with uppercase letters, which get
// their real name back; and the options object reaches addEventListener where it is supported (Node).
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./_load.js');

const { events: _events } = load('events');

const NATIVE_NAMES = [
  'DOMContentLoaded', 'DOMMouseScroll', 'MozMousePixelScroll', 'DOMActivate', 'DOMFocusIn', 'DOMFocusOut',
  'webkitTransitionEnd', 'webkitAnimationStart', 'webkitAnimationIteration', 'webkitAnimationEnd',
  'MSPointerDown', 'MSPointerUp', 'MSPointerMove', 'MSPointerOver', 'MSPointerOut', 'MSPointerCancel', 'MSGestureEnd',
  'beginEvent', 'endEvent', 'repeatEvent'
];

test('H-06.4b: native event names with uppercase letters keep them, however they are written', () => {
  for (const name of NATIVE_NAMES) {
    const target = new EventTarget();
    let runs = 0;
    _events(target).on(name, () => { runs++; });
    _events(target).on(name.toUpperCase() + '.ns', () => { runs++; });
    target.dispatchEvent(new Event(name));
    assert.equal(runs, 2, name);
    _events(target).off(name.toLowerCase());
    target.dispatchEvent(new Event(name));
    assert.equal(runs, 2, name + ' is removed');
  }
});

test('Control: other names are lowercased and lose the "on" prefix', () => {
  const target = new EventTarget();
  const ran = [];
  _events(target).on('myEvent', () => { ran.push('myEvent'); });
  _events(target).on('onClick', () => { ran.push('onClick'); });
  target.dispatchEvent(new Event('myEvent'));
  target.dispatchEvent(new Event('myevent'));
  target.dispatchEvent(new Event('click'));
  assert.deepEqual(ran, ['myEvent', 'onClick']);
});

test('Control: where the options object is supported, addEventListener receives it as before', () => {
  const target = new EventTarget();
  const received = [];
  const add = target.addEventListener.bind(target);
  target.addEventListener = (type, fn, options) => { received.push(options); return add(type, fn, options); };
  _events(target).on('scroll', () => {}, { capture: true, passive: true, once: true });
  assert.equal(received.length, 1);
  assert.deepEqual(received[0], { capture: true, passive: true });
});
