'use strict';
// Events extension: dispatch of the registered callbacks (changes during a dispatch, "once"), the native
// listener and its config, and an empty event name followed by a config. Native events go through the
// EventTarget of Node; a callback that throws uses a manual trigger (see the last control).
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./_load.js');

const { events: _events } = load('events');

const fire = (target, type) => target.dispatchEvent(new Event(type));

test('H-06.4c: .off() inside a callback stops the remaining callbacks of that event', () => {
  const target = new EventTarget();
  const ran = [];
  _events(target).on('click', () => { ran.push('A'); _events(target).off('click'); });
  _events(target).on('click', () => { ran.push('B'); });
  _events(target).on('click.ns', () => { ran.push('C'); });
  fire(target, 'click');
  assert.deepEqual(ran, ['A']);
  fire(target, 'click');
  assert.deepEqual(ran, ['A']);
});

test('H-06.4c: replacing or pausing the callbacks inside a callback stops the old ones', () => {
  const replaced = new EventTarget();
  const ran = [];
  _events(replaced).on('click', () => { ran.push('A'); _events(replaced).on('click', () => { ran.push('new'); }, { overwrite: true }); });
  _events(replaced).on('click', () => { ran.push('B'); });
  fire(replaced, 'click');
  assert.deepEqual(ran, ['A'], 'the replaced callback B does not run and the new one waits for the next event');
  fire(replaced, 'click');
  assert.deepEqual(ran, ['A', 'new']);

  const paused = new EventTarget();
  const order = [];
  _events(paused).on('click', () => { order.push('A'); _events(paused).off('click', { pause: true }); });
  _events(paused).on('click', () => { order.push('B'); });
  fire(paused, 'click');
  assert.deepEqual(order, ['A']);
  _events(paused).on('click', { resume: true });
  fire(paused, 'click');
  assert.deepEqual(order, ['A', 'A']);
});

test('H-06.4c: a callback that registers itself again does not run again in the same dispatch', () => {
  const target = new EventTarget();
  let runs = 0;
  function again() {
    runs++;
    if (runs < 20) { _events(target).on('click', again); }
  }
  _events(target).on('click', again);
  fire(target, 'click');
  assert.equal(runs, 1);

  // The same with "once": the registration is removed before its callback runs, so it can be armed again
  const once = new EventTarget();
  let onceRuns = 0;
  function rearm() {
    onceRuns++;
    if (onceRuns < 20) { _events(once).on('click', rearm, { once: true }); }
  }
  _events(once).on('click', rearm, { once: true });
  fire(once, 'click');
  assert.equal(onceRuns, 1);
  fire(once, 'click');
  assert.equal(onceRuns, 2);
});

test('H-06.2b: .on({ once: true }) without a name runs every callback and removes only the once registrations', () => {
  const target = new EventTarget();
  const ran = [];
  _events(target).on('click', () => { ran.push('default'); });
  _events(target).on('click', () => { ran.push('once'); }, { once: true });
  _events(target).on('click', () => { ran.push('once+capture'); }, { once: true, capture: true });
  _events(target).on('keyup', () => { ran.push('keyup once'); }, { once: true });

  _events(target).on({ once: true });
  assert.deepEqual(ran, ['default', 'once', 'once+capture', 'keyup once']);

  ran.length = 0;
  fire(target, 'click');
  fire(target, 'keyup');
  assert.deepEqual(ran, ['default']);
});

test('N-01: "once" registrations in two namespaces of the same event both run', () => {
  const target = new EventTarget();
  const ran = [];
  _events(target).on('click', () => { ran.push('A'); }, { once: true });
  _events(target).on('click.ns', () => { ran.push('B'); }, { once: true });
  fire(target, 'click');
  assert.deepEqual(ran, ['A', 'B']);
  fire(target, 'click');
  assert.deepEqual(ran, ['A', 'B']);
});

test('H-06.3: an empty first argument followed by a config applies the config', () => {
  for (const empty of ['', null, undefined]) {
    const target = new EventTarget();
    let runs = 0;
    _events(target).on('click', () => { runs++; });
    _events(target).off(empty, { pause: true });
    fire(target, 'click');
    assert.equal(runs, 0, JSON.stringify(empty) + ': paused');
    _events(target).on({ resume: true });
    fire(target, 'click');
    assert.equal(runs, 1, JSON.stringify(empty) + ': resumed, so it was not removed');
  }
});

test('N-02: .on("", { resume: true }) resumes without running the callbacks', () => {
  const target = new EventTarget();
  let runs = 0;
  _events(target).on('click', () => { runs++; });
  _events(target).on('', { resume: true });
  assert.equal(runs, 0, 'nothing was paused, and resume without execute runs nothing');

  _events(target).off({ pause: true });
  _events(target).on('', { resume: true });
  assert.equal(runs, 0);
  fire(target, 'click');
  assert.equal(runs, 1, 'resumed');
});

test('H-06.2a: the native listener does not read the config of the registration again', () => {
  // "resume" in the first registration of a mode no longer silences that mode
  const resumed = new EventTarget();
  const ran = [];
  _events(resumed).on('click', () => { ran.push('A'); }, { resume: true });
  _events(resumed).on('click', () => { ran.push('B'); });
  fire(resumed, 'click');
  assert.deepEqual(ran, ['A', 'B']);

  // A config changed after registering does not move the listener to another mode
  const mutated = new EventTarget();
  const config = { capture: true };
  let runs = 0;
  _events(mutated).on('click', () => { runs++; }, config);
  config.capture = false;
  config.resume = true;
  fire(mutated, 'click');
  assert.equal(runs, 1);

  // "resume" and "execute" in the registration do not run paused callbacks on native events
  const paused = new EventTarget();
  let pausedRuns = 0;
  _events(paused).on('click', () => { pausedRuns++; }, { resume: true, execute: true });
  _events(paused).off('click', { pause: true });
  fire(paused, 'click');
  assert.equal(pausedRuns, 0);
});

test('Control: "once" runs on the first native event; a manual trigger does not consume it', () => {
  const target = new EventTarget();
  let runs = 0;
  _events(target).on('click', () => { runs++; }, { once: true });
  _events(target).on('click');
  assert.equal(runs, 1, 'manual trigger');
  fire(target, 'click');
  fire(target, 'click');
  assert.equal(runs, 2, 'one native run, then removed');

  const named = new EventTarget();
  let namedRuns = 0;
  _events(named).on('click', () => { namedRuns++; }, { once: true });
  _events(named).on('click', { once: true });
  fire(named, 'click');
  assert.equal(namedRuns, 1, '.on(name, { once: true }) runs it and removes it');
});

test('Control: a paused "once" registration neither runs nor is removed until it is resumed', () => {
  const target = new EventTarget();
  let runs = 0;
  _events(target).on('click', () => { runs++; }, { once: true });
  _events(target).off('click', { pause: true });
  fire(target, 'click');
  assert.equal(runs, 0);
  _events(target).on('click', { resume: true });
  fire(target, 'click');
  fire(target, 'click');
  assert.equal(runs, 1);
});

test('Control: namespaces, modes and removal of the native listeners', () => {
  const calls = { added: 0, removed: 0 };
  const target = new EventTarget();
  const add = target.addEventListener.bind(target);
  const remove = target.removeEventListener.bind(target);
  target.addEventListener = (...args) => { calls.added++; return add(...args); };
  target.removeEventListener = (...args) => { calls.removed++; return remove(...args); };

  const ran = [];
  _events(target).on('click.a', () => { ran.push('a'); });
  _events(target).on('click.b', () => { ran.push('b'); });
  _events(target).on('click', () => { ran.push('capture'); }, { capture: true });
  assert.equal(calls.added, 2, 'one native listener per mode');

  _events(target).off('click.a');
  fire(target, 'click');
  assert.deepEqual(ran.sort(), ['b', 'capture']);

  _events(target).on('.b');
  assert.deepEqual(ran.sort(), ['b', 'b', 'capture'], 'manual trigger of a namespace');

  _events(target).off();
  assert.equal(calls.removed, 2);
  fire(target, 'click');
  assert.equal(ran.length, 3);
});

test('Control: pause, resume and execute', () => {
  const target = new EventTarget();
  let runs = 0;
  _events(target).on('click', () => { runs++; });
  _events(target).on('keyup', () => { runs++; });
  _events(target).off({ pause: true });
  fire(target, 'click');
  fire(target, 'keyup');
  assert.equal(runs, 0);
  _events(target).on('click', { resume: true, execute: true });
  assert.equal(runs, 1, 'resume and execute');
  fire(target, 'keyup');
  assert.equal(runs, 1, 'keyup is still paused');
  _events(target).on({ resume: true });
  fire(target, 'keyup');
  assert.equal(runs, 2);
});

test('Control: _events.pause() stops the native listeners until _events.resume()', () => {
  const target = new EventTarget();
  let runs = 0;
  _events(target).on('click', () => { runs++; });
  _events.pause();
  try { fire(target, 'click'); }
  finally { _events.resume(); }
  assert.equal(runs, 0);
  fire(target, 'click');
  assert.equal(runs, 1);
});

test('Control: .on("", fn) is ignored and .off("") removes everything', () => {
  const target = new EventTarget();
  let runs = 0;
  _events(target).on('', () => { runs++; });
  _events(target).on();
  assert.equal(runs, 0);
  _events(target).on('click', () => { runs++; });
  _events(target).off('');
  fire(target, 'click');
  assert.equal(runs, 0);
});

test('Control: a callback that throws does not stop the others; one error is thrown at the end', () => {
  _events.config({ errors: 'throw' });
  try {
    const target = new EventTarget();
    const ran = [];
    _events(target).on('click', () => { ran.push('A'); throw new Error('boom'); });
    _events(target).on('click', () => { ran.push('B'); });
    assert.throws(() => _events(target).on('click'), (e) => e.name === '_events' && /click\.: 0: boom/.test(e.message));
    assert.deepEqual(ran, ['A', 'B']);
  }
  finally {
    _events.config({ errors: 'console' });
  }
});
