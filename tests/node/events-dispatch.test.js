'use strict';
// Events extension: dispatch of the registered callbacks (changes during a dispatch, "once"), the native
// listener and its config, an empty event name followed by a config, arguments of another type, live lists and
// the error of a callback. Native events go through the EventTarget of Node; a callback that throws uses a
// manual trigger (see the last control).
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./_load.js');

// gc() for the test that checks that the elements are not kept
require('node:v8').setFlagsFromString('--expose-gc');
const gc = require('node:vm').runInNewContext('gc');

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

// Runs fn with console.warn captured
function warnings(fn) {
  const saved = console.warn, list = [];
  console.warn = (...args) => { list.push(args.map(String).join(' ')); };
  try { fn(); }
  finally { console.warn = saved; }
  return list;
}

test('EVT-1: a callback that throws null or a text does not stop the others', () => {
  _events.config({ errors: 'throw' });
  try {
    for (const value of [null, undefined, 'text', Object.create(null)]) {
      const target = new EventTarget();
      let runs = 0;
      _events(target).on('click', () => { runs++; throw value; });
      _events(target).on('click', () => { runs++; });
      const text = value && typeof value === 'object' ? '[object Object]' : String(value);
      assert.throws(() => _events(target).on('click'), (e) => e.message.endsWith(': 0: ' + text));
      assert.equal(runs, 2);
    }
  }
  finally {
    _events.config({ errors: 'console' });
  }
});

test('EVT-2: arguments of another type neither run nor remove callbacks', () => {
  const target = new EventTarget();
  let runs = 0;
  _events(target).on('click', () => { runs++; });
  const calls = [
    ...['text', 5, true, []].map((value) => () => _events(target).on('click', value)),
    ...[5, true, NaN, []].flatMap((value) => [() => _events(target).off(value), () => _events(target).on(value), () => _events(target).off('click', value)]),
    () => _events(target).off('click', () => {}),
    // R-NUC-1: a callback that is given without a value is not a manual trigger, and what follows the options is another mistake
    ...[undefined, null].flatMap((value) => [() => _events(target).on('click', value), () => _events(target).on('click.ns, keyup', value), () => _events(target).on('click', value, { once: true })]),
    () => _events(target).on('click', { resume: true }, true)
  ];
  for (const call of calls) { assert.equal(warnings(call).length, 1, String(call)); }
  assert.equal(runs, 0);
  fire(target, 'click');
  assert.equal(runs, 1);
  assert.deepEqual(warnings(() => { _events(target).off(null, undefined); }), []);
  fire(target, 'click');
  assert.equal(runs, 1);

  // What stays valid: a third argument that is left out, and a manual trigger without a callback
  const valid = new EventTarget();
  let ran = 0;
  assert.deepEqual(warnings(() => {
    _events(valid).on('click', () => { ran++; }, undefined).on('click', () => { ran++; }, null);
    _events(valid).on('click').on('click', {}).on('click', { capture: false }, undefined);
  }), []);
  assert.equal(ran, 6);
});

test('W-EVT-1: a callback followed by something that is not options (the boolean of addEventListener) is registered, with a warning', () => {
  for (const value of [true, false, 'capture', 5, []]) {
    const target = new EventTarget();
    let runs = 0;
    const fn = () => { runs++; };
    assert.equal(warnings(() => { _events(target).on('click.ns, keyup', fn, value); }).length, 1, String(value));
    fire(target, 'click');
    fire(target, 'keyup');
    assert.equal(runs, 2, String(value));
    // It has no options: the ones of a call without them remove it
    _events(target).off('click.ns');
    fire(target, 'click');
    assert.equal(runs, 2, String(value));
  }
});

test('T-EVT-1: a callback without an event name is reported, also after an empty value, the options or a namespace', () => {
  const target = new EventTarget();
  let runs = 0;
  const fn = () => { runs++; };
  const reported = [
    ...['', null, undefined, {}, { capture: true }].map((value) => () => _events(target).on(value, fn)),
    () => _events(target).on(fn),
    () => _events(target).on(null, fn, { once: true }),
    () => _events(target).on('.ns', fn)
  ];
  for (const call of reported) { assert.equal(warnings(call).length, 1, String(call)); }
  // The rest of the list is registered, and each one is reported once, not once per element
  assert.equal(warnings(() => { _events(target).on('click, .ns', fn); }).length, 1);
  _events(target).on();
  assert.equal(runs, 1);
  fire(target, 'click');
  assert.equal(runs, 2);
  // Only a namespace is valid without a callback, and the options after an empty value
  assert.deepEqual(warnings(() => { _events(target).on('.ns').on('', {}).on(null, { resume: true }).off('.ns').off('', { pause: true }); }), []);
});

test('EVT-3: removing the callbacks of a signal also removes its "abort" listener', () => {
  // Not a real EventTarget: the one of Node adds its own "abort" listeners to the signal
  const target = { addEventListener() {}, removeEventListener() {} };
  const { signal } = new AbortController();
  let listeners = 0;
  const add = signal.addEventListener, remove = signal.removeEventListener;
  signal.addEventListener = function () { listeners++; return add.apply(this, arguments); };
  signal.removeEventListener = function () { listeners--; return remove.apply(this, arguments); };
  for (let i = 0; i < 5; i++) {
    _events(target).on('click', () => {}, { signal });
    _events(target).off('click');
  }
  assert.equal(listeners, 0);
});

test('X-EVT-6: a "once" callback is removed when it runs, not with the others of its registration', () => {
  const click = (fns) => {
    const target = new EventTarget(), ran = [], left = [];
    fns.forEach((fn, i) => { _events(target).on('click', (e) => { ran.push(i); fn(e, target); }, { once: true }); });
    for (let events = 0; events < 4; events++) { fire(target, 'click'); left.push(ran.splice(0).join('')); }
    return left.join();
  };
  const none = () => {}, stop = (e) => { e.stopImmediatePropagation(); };
  // One that stops the event leaves the others for the next one
  assert.equal(click([stop, stop, none, none]), '0,1,23,');
  // Paused in the middle, they wait until .resume()
  const paused = new EventTarget(), ran = [];
  _events(paused).on('click', () => { ran.push('a'); _events.pause(); }, { once: true });
  _events(paused).on('click', () => { ran.push('b'); }, { once: true });
  fire(paused, 'click');
  _events.resume();
  assert.deepEqual(ran, ['a']);
  fire(paused, 'click');
  fire(paused, 'click');
  assert.deepEqual(ran, ['a', 'b']);
  // What the first one removes neither runs nor comes back, also if it stops the event
  assert.equal(click([(e, target) => { _events(target).off('click'); }, none]), '0,,,');
  assert.equal(click([(e, target) => { _events(target).off('click'); stop(e); }, none]), '0,,,');
  // An event of the same type inside a callback runs the others, which are not run again
  assert.equal(click([(e, target) => { fire(target, 'click'); }, none, none]), '012,,,');
  // The same function twice, which registers itself again
  const target = new EventTarget();
  let runs = 0;
  function again() { runs++; _events(target).on('click', again, { once: true }); }
  _events(target).on('click', again, { once: true });
  _events(target).on('click', again, { once: true });
  fire(target, 'click');
  assert.equal(runs, 2);
  fire(target, 'click');
  assert.equal(runs, 4);
});

test('X-EVT-1: stopImmediatePropagation() stops the callbacks that follow, which share one native listener', () => {
  const target = new EventTarget(), ran = [];
  let stop = true;
  _events(target).on('click.check', (e) => { ran.push('check'); if (stop) { e.stopImmediatePropagation(); } });
  _events(target).on('click.check', () => { ran.push('check 2'); });
  _events(target).on('click.pay', () => { ran.push('pay'); });
  _events(target).on('click.pay', () => { ran.push('once'); }, { once: true });
  _events(target).on('click.pay', () => { ran.push('capture'); }, { capture: true });
  const event = new Event('click', { cancelable: true });
  target.dispatchEvent(event);
  // In Node, as in the browsers, the listeners of the capture phase run before the others also in the target
  assert.deepEqual(ran.filter((name) => name !== 'capture'), ['check']);
  assert.equal(Object.hasOwn(event, 'stopImmediatePropagation'), false, 'the event is left as it was');

  // What has not run is still there, also the "once" one
  stop = false;
  ran.length = 0;
  fire(target, 'click');
  assert.deepEqual(ran.filter((name) => name !== 'capture').sort(), ['check', 'check 2', 'once', 'pay']);

  // stopPropagation() is not it, nor is a call once the dispatch has ended
  const other = new EventTarget(), later = [];
  let kept;
  _events(other).on('click', (e) => { kept = e; e.stopPropagation(); later.push('a'); });
  _events(other).on('click', () => { later.push('b'); });
  fire(other, 'click');
  kept.stopImmediatePropagation();
  fire(other, 'click');
  assert.deepEqual(later, ['a', 'b', 'a', 'b']);

  // The property that the event had is there again, and an event that cannot be changed is dispatched as before
  const emitter = { addEventListener(name, fn) { this.fn = fn; }, removeEventListener() {} }, seen = [];
  _events(emitter).on('data', (e) => { seen.push(e.stopImmediatePropagation()); });
  _events(emitter).on('data', () => { seen.push('second'); });
  const own = { stopImmediatePropagation() { return 'own'; } }, method = own.stopImmediatePropagation;
  emitter.fn(own);
  emitter.fn(Object.freeze({ stopImmediatePropagation() { return 'frozen'; } }));
  assert.deepEqual([seen, own.stopImmediatePropagation === method], [['own', 'frozen', 'second'], true]);
});

test('X-EVT-7: the event that the callbacks share can be copied, frozen or changed by one of them', () => {
  const emitter = { addEventListener(name, fn) { this.dispatch = fn; }, removeEventListener() {} }, ran = [];
  class Message { stopImmediatePropagation() { ran.push(this.name || 'stop'); } }
  const listen = (...fns) => {
    ran.length = 0;
    _events(emitter).off('data');
    fns.forEach((fn) => { _events(emitter).on('data', fn); });
  };

  // Its own properties are the ones that it had
  listen((e) => { ran.push(Object.keys(e).join()); }, () => { ran.push('b'); });
  emitter.dispatch(Object.assign(new Message(), { items: 2 }));
  emitter.dispatch({ items: 2, stopImmediatePropagation() {} });
  assert.deepEqual(ran, ['items', 'b', 'items,stopImmediatePropagation', 'b']);

  // Frozen or sealed: the others run, and the error of one of them is the one that is thrown
  for (const change of [Object.freeze, Object.seal]) {
    listen((e) => { change(e); ran.push('a'); }, () => { ran.push('b'); }, () => { ran.push('c'); });
    emitter.dispatch(new Message());
    assert.deepEqual(ran, ['a', 'b', 'c'], change.name);
    listen((e) => { change(e); }, () => { throw new Error('mine'); }, () => { ran.push('c'); });
    assert.throws(() => { emitter.dispatch(new Message()); }, /data\.: 1: mine/, change.name);
    assert.deepEqual(ran, ['c'], change.name);
  }

  // A page that puts its own method in the event has it after the dispatch
  const event = new Message();
  listen((e) => {
    const native = e.stopImmediatePropagation;
    e.stopImmediatePropagation = function () { ran.push('noted'); return native.apply(this, arguments); };
  }, () => { ran.push('b'); });
  emitter.dispatch(event);
  event.stopImmediatePropagation();
  assert.deepEqual(ran, ['b', 'noted', 'stop']);

  // The method can be called for another event
  listen((e) => { e.stopImmediatePropagation.call(Object.assign(new Message(), { name: 'other' })); }, () => { ran.push('b'); });
  emitter.dispatch(new Message());
  assert.deepEqual(ran, ['other', 'b']);

  // One that cannot even be read, or not any longer
  listen(() => { ran.push('a'); }, () => { ran.push('b'); });
  emitter.dispatch(new Proxy({}, { get() { throw new Error('unknown'); } }));
  assert.deepEqual(ran, ['a', 'b']);
  const revocable = Proxy.revocable(new Message(), {});
  listen(() => { revocable.revoke(); throw new Error('mine'); }, () => { ran.push('b'); });
  assert.throws(() => { emitter.dispatch(revocable.proxy); }, /data\.: 0: mine/);
  assert.deepEqual(ran, ['b']);
});

test('X-EVT-8: a target that registers its own callback when it gets its first listener keeps both', () => {
  class Feed extends EventTarget {
    addEventListener(type, fn, options) {
      if (!this.started) { this.started = true; _events(this).on(type, () => { ran.push('feed'); }); }
      super.addEventListener(type, fn, options);
    }
  }
  const feed = new Feed(), ran = [];
  _events(feed).on('data', () => { ran.push('page'); });
  fire(feed, 'data');
  assert.deepEqual(ran.sort(), ['feed', 'page']);
  _events(feed).off('data');
  fire(feed, 'data');
  assert.equal(ran.length, 2, 'and .off() removes both');
});

test('X-EVT-2: a registration that the browser rejects leaves nothing: the ones that follow work', () => {
  const target = new EventTarget(), ran = [];
  _events(target).on('click', () => { ran.push('wrong'); }, { signal: null });
  _events(target).on('click', () => { ran.push('valid'); });
  _events(target).on('click', () => { ran.push('valid once'); }, { once: true });
  fire(target, 'click');
  assert.deepEqual(ran, ['valid', 'valid once']);
});

test('X-EVT-9: a target whose addEventListener() throws after it has kept the listener does not run the callbacks twice', () => {
  class Late extends EventTarget {
    constructor() { super(); this.added = this.removed = 0; }
    addEventListener(...args) { super.addEventListener(...args); if (++this.added === 1) { throw new Error('late'); } }
    removeEventListener(...args) { super.removeEventListener(...args); this.removed++; }
  }
  const error = console.error, reported = [];
  console.error = (...args) => { reported.push(args.map(String).join(' ')); };
  try {
    for (const options of [{}, { capture: true }, { once: true }]) {
      const target = new Late(), ran = [];
      _events(target).on('data', () => { ran.push('failed'); }, options);
      _events(target).on('data', () => { ran.push('valid'); }, options);
      fire(target, 'data');
      assert.deepEqual(ran, ['valid'], JSON.stringify(options));
      _events(target).off('data');
      fire(target, 'data');
      assert.deepEqual([ran.length, target.added, target.removed], [1, 2, 2], JSON.stringify(options));
    }
  }
  finally { console.error = error; }
  assert.match(reported.join('\n'), /late/);
});

test('X-EVT-3: a signal that lasts more than the elements does not keep them in memory', async () => {
  const controller = new AbortController(), refs = [];
  (() => {
    for (let i = 0; i < 5; i++) {
      const target = new EventTarget();
      _events(target).on('click', () => { target.used = true; }, { signal: controller.signal });
      refs.push(new WeakRef(target));
    }
  })();
  for (let i = 0; i < 5 && refs.some((ref) => ref.deref()); i++) {
    await new Promise((resolve) => { setTimeout(resolve, 10); });
    gc();
  }
  assert.equal(refs.filter((ref) => ref.deref()).length, 0);

  // One that is in use loses its registration with the abort, and can have another one
  const target = new EventTarget(), ran = [];
  _events(target).on('click.a', () => { ran.push('a'); }, { signal: controller.signal });
  _events(target).on('click.b', () => { ran.push('b'); });
  controller.abort();
  fire(target, 'click');
  _events(target).on('click.a', () => { ran.push('a2'); }, { signal: new AbortController().signal });
  fire(target, 'click');
  assert.deepEqual(ran, ['b', 'b', 'a2']);
});

test('X-EVT-4: what changes during a dispatch, also in the namespaces that follow', () => {
  // A callback that is registered waits for the next event, in any namespace
  const target = new EventTarget(), ran = [];
  _events(target).on('click.a', () => { ran.push('a'); if (ran.length < 9) { _events(target).on('click.b', () => { ran.push('new'); }); _events(target).on('click.c', () => { ran.push('c'); }); } });
  _events(target).on('click.b', () => { ran.push('b'); });
  fire(target, 'click');
  assert.deepEqual(ran, ['a', 'b']);
  fire(target, 'click');
  assert.deepEqual(ran, ['a', 'b', 'a', 'b', 'new', 'c']);

  // An aborted signal, in its namespace and in the others, with "once" too
  for (const once of [false, true]) {
    const aborted = new EventTarget(), controller = new AbortController(), options = { signal: controller.signal, once }, left = [];
    _events(aborted).on('click.a', () => { left.push('a'); controller.abort(); }, options);
    _events(aborted).on('click.a', () => { left.push('a2'); }, options);
    _events(aborted).on('click.b', () => { left.push('b'); }, options);
    _events(aborted).on('click.b', () => { left.push('other mode'); });
    fire(aborted, 'click');
    assert.deepEqual(left, ['a', 'other mode'], 'once: ' + once);
  }

  // _events.pause()
  const paused = new EventTarget(), order = [];
  _events(paused).on('click', () => { order.push('1'); _events.pause(); });
  _events(paused).on('click', () => { order.push('2'); });
  _events(paused).on('click.b', () => { order.push('3'); });
  try { fire(paused, 'click'); }
  finally { _events.resume(); }
  assert.deepEqual(order, ['1']);

  // A manual trigger that resumes everything: what a callback pauses again does not run
  const resumed = new EventTarget(), again = [];
  _events(resumed).on('click.a', () => { again.push('a'); _events(resumed).off('click.b', { pause: true }); });
  _events(resumed).on('click.b', () => { again.push('b'); });
  _events(resumed).off('click', { pause: true });
  _events(resumed).on('click', { resume: true, execute: true });
  assert.deepEqual(again, ['a']);
});

test('X-EVT-5: in a list, or with several events, an error does not leave out what follows', () => {
  const list = [new EventTarget(), new EventTarget(), new EventTarget()], ran = [];
  const nodes = Object.assign({ [Symbol.toStringTag]: 'NodeList', length: 3 }, list);
  const reported = [], error = console.error;
  console.error = (...args) => { reported.push(args.map(String).join(' ')); };
  try {
    _events(nodes).on('sync other', function () { if (this === list[0]) { throw new Error('boom'); } ran.push(list.indexOf(this)); });
    _events(nodes).on('sync, other');
  }
  finally { console.error = error; }
  assert.deepEqual(ran, [1, 1, 2, 2]);
  const text = reported.join('\n');
  assert.match(text, /sync\.: 0: boom/);
  assert.match(text, /other\.: 0: boom/);
});

test('EVT-4, EVT-5: "passive: false" is a mode of its own, and an unknown option is not a mode', () => {
  const target = new EventTarget();
  const options = [];
  const add = target.addEventListener;
  target.addEventListener = function (type, fn, config) { options.push(config && config.passive); return add.call(this, type, fn, config); };
  const ran = [];
  _events(target).on('wheel', () => { ran.push('default'); });
  _events(target).on('wheel', () => { ran.push('active'); }, { passive: false });
  assert.deepEqual(options, [undefined, false]);
  _events(target).off('wheel', { passive: false });
  fire(target, 'wheel');
  assert.deepEqual(ran, ['default']);
  _events(target).on('wheel', () => { ran.push('capture'); }, { capture: true });
  _events(target).off('wheel', { reason: 'close' });
  fire(target, 'wheel');
  assert.deepEqual(ran, ['default']);
});

test('Control: .off() of an event with options that are undefined or null removes its callbacks, as without them', () => {
  for (const options of [undefined, null]) {
    const target = new EventTarget(), ran = [];
    _events(target).on('click', () => { ran.push('click'); });
    _events(target).on('input', () => { ran.push('input'); });
    _events(target).off('click', options);
    fire(target, 'click');
    fire(target, 'input');
    assert.deepEqual(ran, ['input']);
  }
});

test('EVT-6: a callback registered in a paused namespace waits for "resume"; "overwrite" ends the pause', () => {
  const target = new EventTarget();
  const ran = [];
  _events(target).on('click.a', () => { ran.push('a1'); });
  _events(target).off('click.a', { pause: true });
  _events(target).on('click.a', () => { ran.push('a2'); });
  _events(target).on('click.b', () => { ran.push('b'); });
  fire(target, 'click');
  assert.deepEqual(ran, ['b']);
  _events(target).on('click.a', { resume: true });
  fire(target, 'click');
  assert.deepEqual(ran, ['b', 'a1', 'a2', 'b']);
  _events(target).off('click.a', { pause: true });
  _events(target).on('click.a', () => { ran.push('a3'); }, { overwrite: true });
  ran.length = 0;
  fire(target, 'click');
  assert.deepEqual(ran, ['a3', 'b']);
});

test('The error thrown at the end has in "cause" what the first callback that failed threw', () => {
  const caught = (fn) => { try { fn(); } catch (e) { return e; } };
  _events.config({ errors: 'throw' });
  try {
    for (const value of [null, undefined, 'text', Object.create(null), new RangeError('mine')]) {
      const target = new EventTarget();
      _events(target).on('click', () => { throw value; });
      _events(target).on('click', () => { throw new Error('second'); });
      const error = caught(() => _events(target).on('click'));
      assert.equal(error.name, '_events');
      assert.equal(error.message.split('\n').length, 2);
      assert.ok(Object.prototype.hasOwnProperty.call(error, 'cause'), 'it has a "cause", also when it is undefined');
      assert.ok(Object.is(error.cause, value));
      assert.equal(Object.prototype.propertyIsEnumerable.call(error, 'cause'), false, 'as the one of new Error(message, { cause })');
    }
  }
  finally {
    _events.config({ errors: 'console' });
  }

  // The native listener throws the same error: here the core is not in between
  const fake = { addEventListener(type, listener) { this.listener = listener; }, removeEventListener() {} };
  const own = new RangeError('mine');
  _events(fake).on('click', () => { throw own; });
  const error = caught(() => fake.listener.call(fake, {}));
  assert.equal(error.name + ': ' + error.message, '_events: Error from: EventTarget: click.: 0: mine');
  assert.equal(error.cause, own);
});

test('R-NUC-6: every element of a live collection is reached', () => {
  const elements = [1, 2, 3, 4].map(() => Object.assign(new EventTarget(), { className: 'x' }));
  // A list that, like getElementsByClassName(), only holds the elements with that class
  const live = (className) => new Proxy([], {
    get(target, key) {
      const now = elements.filter((el) => el.className === className);
      if (key === Symbol.toStringTag) { return 'HTMLCollection'; }
      return key === 'length' ? now.length : now[key];
    }
  });
  const ran = [];
  _events(live('x')).on('click', function () { ran.push(elements.indexOf(this)); this.className = 'y'; });
  _events(live('x')).on('click');
  assert.deepEqual(ran, [0, 1, 2, 3]);
  assert.deepEqual(elements.map((el) => el.className), ['y', 'y', 'y', 'y']);
});

test('R-NUC-10: a thrown value that fails when it is read does not stop the other callbacks', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const values = [[revoked.proxy, '[unknown error]'], [{ get message() { throw new Error('no message'); } }, '[object Object]']];
  _events.config({ errors: 'throw' });
  try {
    for (const [value, text] of values) {
      const target = new EventTarget();
      let runs = 0;
      _events(target).on('click', () => { runs++; throw value; });
      _events(target).on('click', () => { runs++; });
      assert.throws(() => _events(target).on('click'), (e) => e.name === '_events' && e.message.endsWith(': 0: ' + text) && e.cause === value);
      assert.equal(runs, 2);
    }
  }
  finally {
    _events.config({ errors: 'console' });
  }
});
