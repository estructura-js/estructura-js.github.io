'use strict';
// Core: errors without text, registrations with a value that is not valid, and the repeated messages: one is written
// again a second later, and a timer only frees their memory. Each test loads the core in a new vm context with its
// own console, clock and timers: the time passes when the test moves clock.now, and a timer runs when the test calls it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT } = require('./_load.js');

const CORE_SOURCE = fs.readFileSync(path.join(ROOT, 'estructura.umd.js'), 'utf8');

function setup(set_timeout) {
  const messages = [], timers = [], clock = { now: 1700000000000 }, write = (...args) => { messages.push(args.join(' ')); };
  const sandbox = {
    console: { warn: write, error: write, info: write },
    Date: function () { this.getTime = () => clock.now; },
    setTimeout: set_timeout || ((fn, ms) => timers.push({ fn, ms })),
    setInterval: () => { throw new Error('no permanent timer'); }
  };
  vm.createContext(sandbox);
  vm.runInContext(CORE_SOURCE, sandbox);
  return { _e: sandbox._e, messages, timers, clock };
}

test('NUC-2: a thrown object that cannot be converted to text is reported, and the flow continues', () => {
  const { _e, messages } = setup();
  _e.fn({ Number: { f: () => { throw Object.create(null); }, g: () => { throw null; } } });
  assert.equal(typeof _e(1).f(), 'object');
  _e(1).g();
  assert.deepEqual(messages, [
    'Estructura (Default): Method "f" error: [object Object]',
    'Estructura (Default): Method "g" error: null'
  ]);
});

test('R-NUC-10: a thrown value that fails on any use is reported too', () => {
  const { _e, messages } = setup();
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const broken = Object.defineProperty({}, Symbol.toStringTag, { get() { throw new Error('no tag'); } });
  _e.fn({ Number: { f: () => { throw revoked.proxy; }, g: () => { throw broken; } } });
  assert.equal(typeof _e(1).f(), 'object');
  _e(1).g();
  assert.deepEqual(messages, [
    'Estructura (Default): Method "f" error: [unknown error]',
    'Estructura (Default): Method "g" error: [unknown error]'
  ]);
});

test('NUC-3: fn(), subtype() and instance() report a value that is not valid', () => {
  const { _e, messages } = setup();
  assert.equal(_e.fn(undefined), _e);
  _e.fn(5);
  _e.fn('word');
  _e.subtype(null);
  _e.subtype(() => {});
  assert.equal(_e.instance(5), undefined);
  assert.deepEqual(messages.map((text) => text.slice(22)), [
    '"fn" expects an Object or a Function. The given value (Undefined) was ignored.',
    '"fn" expects an Object or a Function. The given value (Number) was ignored.',
    '"fn" expects an Object or a Function. The given value (String) was ignored.',
    '"subtype" expects an Object, or a String with the name of a predefined set. The given value (Null) was ignored.',
    '"subtype" expects an Object, or a String with the name of a predefined set. The given value (Function) was ignored.',
    'The name of an instance must be a String (Number given). No instance was returned.'
  ]);
});

test('Control: fn() and subtype() return the instance, also when they report the value', () => {
  const { _e } = setup();
  const app = _e.instance('app');
  for (const value of [undefined, 5, {}, () => ({})]) {
    assert.equal(app.fn(value), app);
    assert.equal(app.subtype(value), app);
  }
  assert.equal(app.subtype({ String: () => 'Word' }).fn({ Word: { size: (args) => args[0].length } })('four').size(), 4);
});

test('R-NUC-7: the messages of instance() are not repeated within a second either', () => {
  const { _e, messages, clock } = setup();
  for (let i = 0; i < 3; i++) {
    assert.equal(_e.instance(5), undefined);
    assert.equal(_e.instance('fn'), _e);
  }
  assert.deepEqual(messages, [
    'Estructura (Default): The name of an instance must be a String (Number given). No instance was returned.',
    'Estructura (fn): Name "fn" is a reserved word. Using default instance instead.'
  ]);
  clock.now += 1000;
  _e.instance(5);
  _e.instance('fn');
  assert.equal(messages.length, 4);
});

test('NUC-4: there is a timer only while there are messages to forget', () => {
  const { _e, messages, timers, clock } = setup();
  assert.equal(timers.length, 0);
  _e.config(5);
  _e.config(5);
  _e.instance('other').config(5);
  assert.equal(messages.length, 2);
  assert.deepEqual(timers.map((timer) => timer.ms), [1000]);
  clock.now += 1000;
  timers[0].fn();
  assert.equal(timers.length, 1, 'nothing is left to forget');
  _e.config(5);
  assert.equal(messages.length, 3);
  assert.equal(timers.length, 2);
});

test('R-NUC-2: a message is written at most once per second, whenever the timer fires', () => {
  const { _e, messages, timers, clock } = setup();
  const one = () => _e.config(5), two = () => _e.fn(5);
  one();
  clock.now += 900;
  two();
  assert.equal(messages.length, 2);
  // The timer of the first message: the second one is 100 ms old, so it is kept and another timer forgets it
  clock.now += 100;
  timers[0].fn();
  assert.equal(timers.length, 2);
  clock.now += 50;
  two();
  assert.equal(messages.length, 2, 'written 150 ms ago');
  one();
  assert.equal(messages.length, 3, 'written 1050 ms ago');
  clock.now += 849;
  two();
  assert.equal(messages.length, 3, 'written 999 ms ago');
  clock.now += 1;
  two();
  assert.equal(messages.length, 4, 'written a second ago');
});

test('R-NUC-2: a timer that never fires silences nothing, and it is replaced', () => {
  const { _e, messages, timers, clock } = setup();
  _e.config(5);
  assert.equal(timers.length, 1);
  // Nobody runs that timer: cleared by other code, or simulated by a test that discarded it
  clock.now += 1300;
  _e.config(5);
  assert.equal(messages.length, 2);
  assert.equal(timers.length, 1, 'it may only be late');
  clock.now += 1300;
  _e.config(5);
  assert.equal(messages.length, 3);
  assert.equal(timers.length, 2, 'two seconds later it is taken for lost');
  // The lost one, if it fires after all, does nothing: the new one is still the only one
  clock.now += 1000;
  timers[0].fn();
  assert.equal(timers.length, 2);
  timers[1].fn();
  assert.equal(timers.length, 2, 'nothing is left to forget');
  // A clock that is set back does not silence a message either
  clock.now -= 5000;
  _e.config(5);
  assert.equal(messages.length, 4);
});

test('T-NUC-1: a simulated timer that runs before its second does not set timers without end', () => {
  // setTimeout that calls the function at once, as jest.spyOn(global, 'setTimeout').mockImplementation((fn) => fn())
  const immediate = setup((fn) => { fn(); });
  for (let i = 0; i < 3; i++) { immediate._e.config(5); }
  assert.equal(immediate.messages.length, 1, 'the time of the message still decides if it is repeated');
  immediate.clock.now += 1000;
  immediate._e.config(5);
  assert.equal(immediate.messages.length, 2);

  // Timers that a test runs one after another, also the ones that they set, without moving the clock
  const { _e, messages, timers, clock } = setup();
  const run_all = () => {
    for (let i = 0; i < timers.length; i++) {
      assert.ok(i < 10, 'timers without end');
      timers[i].fn();
    }
    timers.length = 0;
  };
  _e.config(5);
  run_all();
  _e.fn(5);
  assert.equal(timers.length, 1, 'the next message sets the timer again');
  clock.now += 600;
  _e.subtype(5);
  run_all();
  assert.equal(messages.length, 3);
});

test('R-NUC-2: with the timers of a test runner, discarded when the test ends, a repeated message is written again', async () => {
  const _e = require(path.join(ROOT, 'estructura.umd.js'));
  const written = [], saved = console.warn;
  console.warn = (text) => { written.push(text); };
  try {
    test.mock.timers.enable({ apis: ['setTimeout'] });
    _e.instance('lost_timer').config(5);
    test.mock.timers.reset();
    await new Promise((resolve) => { setTimeout(resolve, 1100); });
    _e.instance('lost_timer').config(5);
  }
  finally {
    console.warn = saved;
  }
  assert.equal(written.length, 2);
});
