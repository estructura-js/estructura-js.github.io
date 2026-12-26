'use strict';
// Handlers extension: groups of handlers over the same elements (an element is started once, by one group), what
// .end() ends, the contexts that .end() keeps, and the order in which the lists of handlers run. Runs on the DOM of
// _fake-dom.js. What a handler has in progress when its element is ended is in handlers-progress.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./_fake-dom.js');

const click = (dom, node) => dom.dispatch(node, 'click', { bubbles: true });

// The warnings that the library shows while fn runs
function warnings(dom, fn) {
  const saved = console.warn, shown = [];
  dom._handlers.console('warn');
  console.warn = (...args) => { shown.push(args.join(' ')); };
  try { fn(); }
  finally {
    console.warn = saved;
    dom._handlers.console(false);
  }
  return shown;
}

function boxOf(dom, attrs) {
  const box = dom.el('div', { id: 'box' });
  return { box, button: dom.el('button', Object.assign({ 'data-e-handler-event': 'click' }, attrs), box) };
}

test('R-HND-2: a group written again in each call registers its handlers once (init() called three times)', () => {
  const dom = setup();
  const ran = [];
  const { box, button } = boxOf(dom, { 'data-e-handler': 'save', 'data-e-handler-id': 'g' });
  const init = () => dom._handlers({ save() { ran.push('save'); } }).start(box);
  const shown = [init, init, init].map((call) => warnings(dom, call));
  click(dom, button);
  assert.deepEqual(ran, ['save']);
  assert.deepEqual(shown.map((list) => list.length), [0, 1, 1], 'a warning in each call that finds the element started');
  assert.match(shown[1][0], /found 1 element\(s\) already started with other handler functions.*call \.end\(\) first/);
  assert.equal(dom.html.listenerCount(), 1);
});

test('Control: the same functions in another object are the same group: no warning, and the -start handlers run again', () => {
  const dom = setup();
  const ran = [];
  function save() { ran.push('save'); }
  function boot() { ran.push('boot'); }
  const { button } = boxOf(dom, { 'data-e-handler': 'save', 'data-e-handler-id': 'g', 'data-e-handler-start': 'boot' });
  const shown = warnings(dom, () => {
    dom._handlers({ save, boot }).start();
    dom._handlers({ save, boot }).start();
    dom._handlers({ save, boot, more() {} }).start('#box');
  });
  click(dom, button);
  assert.deepEqual(ran, ['boot', 'boot', 'boot', 'save']);
  assert.deepEqual(shown, []);
});

test('R-HND-2: .end() and .start() with the group written again each time leave one registration', () => {
  const dom = setup();
  const ran = [];
  const { box, button } = boxOf(dom, { 'data-e-handler': 'save', 'data-e-handler-id': 'g' });
  const group = () => ({ save() { ran.push('save'); } });
  dom._handlers(group()).start(box);
  for (let i = 0; i < 3; i++) {
    dom._handlers(group()).end(box);
    dom._handlers(group()).start(box);
  }
  click(dom, button);
  assert.deepEqual(ran, ['save']);
  assert.equal(dom.html.listenerCount(), 1);

  dom._handlers(group()).end(box);
  click(dom, button);
  assert.deepEqual(ran, ['save']);
  assert.equal(dom.html.listenerCount(), 0);
});

test('HND-10, R-HND-2: a second group over started elements registers nothing, and .start() says so once', () => {
  const dom = setup();
  const ran = [];
  const box = dom.el('div', { id: 'box' });
  const buttons = [1, 2, 3].map((n) => dom.el('button', { 'data-e-handler': 'op', 'data-e-handler-id': 'g' + n, 'data-e-handler-event': 'click', 'data-e-handler-start': '' }, box));
  const group = (name) => ({ op(event) { ran.push(name + ' ' + (event.type || 'start')); } });
  const first = group('first'), second = group('second');
  dom._handlers(first).start(box);
  assert.deepEqual(ran, ['first start', 'first start', 'first start']);

  // For the started elements it is a repeated .start(): their -start handlers run again, with the functions they have
  ran.length = 0;
  const shown = warnings(dom, () => dom._handlers(second).start(box));
  assert.deepEqual(ran, ['first start', 'first start', 'first start']);
  assert.equal(shown.length, 1, 'one warning for the call, not one per element');
  assert.match(shown[0], /found 3 element\(s\) already started with other handler functions/);
  assert.deepEqual(Object.keys(second.op), [], 'no context of the second group');

  ran.length = 0;
  click(dom, buttons[0]);
  assert.deepEqual(ran, ['first click']);

  // .end() goes by the names of the handlers: either group ends the elements, and then the other one starts them
  dom._handlers(second).end(box);
  assert.deepEqual(Object.keys(first.op), []);
  assert.equal(dom.html.listenerCount(), 0);
  ran.length = 0;
  assert.deepEqual(warnings(dom, () => dom._handlers(second).start(box)), []);
  click(dom, buttons[0]);
  assert.deepEqual(ran, ['second start', 'second start', 'second start', 'second click']);
});

test('R-HND-2: .end() ends the elements that have some handler of the group, by name, and no others', () => {
  const dom = setup();
  const group = () => ({ a() {}, b() {}, c() {} });
  const started = group();
  const box = dom.el('div', { id: 'box' });
  dom.el('i', { 'data-e-handler': 'a, b', 'data-e-handler-id': 'ab' }, box);
  dom.el('i', { 'data-e-handler': 'c', 'data-e-handler-id': 'c' }, box);
  dom._handlers(started).start(box);

  dom._handlers({ other() {} }).end(box);
  assert.deepEqual([Object.keys(started.a), Object.keys(started.b), Object.keys(started.c)], [['ab'], ['ab'], ['c']], 'a group without their handlers ends none');

  // A group with only one of the handlers of the element ends it, with the contexts of all its handlers
  dom._handlers({ a() {} }).end(box);
  assert.deepEqual([Object.keys(started.a), Object.keys(started.b), Object.keys(started.c)], [[], [], ['c']]);

  // A group with more handlers than the one that started it
  dom._handlers(Object.assign(group(), { more() {} })).end(box);
  assert.deepEqual(Object.keys(started.c), []);
});

test('R-HND-4: with a function shared by two groups, no handler runs without its context after .end()', () => {
  const dom = setup();
  const ran = [];
  function shared() { ran.push('shared ' + (this && this.liveElement ? 'with context' : 'WITHOUT CONTEXT')); }
  const first = { shared, x() { ran.push('x1'); } }, second = { shared, x() { ran.push('x2'); } };
  const { box, button } = boxOf(dom, { 'data-e-handler': 'shared, x', 'data-e-handler-id': 'b1' });
  dom._handlers(first).start(box);
  dom._handlers(second).start(box);
  click(dom, button);
  assert.deepEqual(ran, ['shared with context', 'x1']);

  ran.length = 0;
  dom._handlers(first).end(box);
  click(dom, button);
  assert.deepEqual(ran, []);
  assert.deepEqual(dom.errors, []);
});

test('R-HND-2: with errors(false), a handler that only the second group has counts for the warning', () => {
  const dom = setup();
  dom._handlers.errors(false);
  const ran = [];
  function common() { ran.push('common'); }
  const { box, button } = boxOf(dom, { 'data-e-handler': 'common, b', 'data-e-handler-id': 'e2' });
  dom._handlers({ common }).start(box);            // "b" is unknown for this group, and it is skipped
  const shown = warnings(dom, () => dom._handlers({ common, b() { ran.push('b'); } }).start(box));
  assert.equal(shown.length, 1);
  assert.match(shown[0], /found 1 element\(s\)/);
  click(dom, button);
  assert.deepEqual(ran, ['common']);
});

test('R-HND-10: a context kept by .end() keeps its data, not its element, and does not run until it is started again', () => {
  const dom = setup();
  const ran = [];
  const box = dom.el('div', { id: 'box' });
  const handlers = {
    give() { this.success = 1; this.connect('hello'); },
    paint() { this.times = (this.times || 0) + 1; ran.push('paint ' + this.liveElement.getAttribute('id') + ' ' + this.times); },
    hear() { ran.push('hear ' + this.liveElement.getAttribute('id')); }
  };
  const view = (id, instance) => dom.el('b', {
    id, 'data-e-handler': 'give', 'data-e-handler-id': instance, 'data-e-handler-event': 'click', 'data-e-give-success': 'paint', 'data-e-give-connect': 'hear'
  }, box);

  const first = view('v1', 'i');
  dom._handlers(handlers).start(box);
  click(dom, first);
  assert.deepEqual(ran, ['paint v1 1', 'hear v1']);

  dom._handlers(handlers).end(box);
  assert.equal(handlers.give.i, undefined);
  assert.equal(handlers.paint.i.times, 1, 'the data of the handler are kept');
  assert.equal(handlers.paint.i.liveElement, undefined, 'the element is not');
  assert.equal(handlers.paint.i.initialElement, undefined);
  assert.equal(handlers.paint.i.mounted, false);
  assert.equal(handlers.paint.i.mount(), undefined);
  assert.equal(handlers.paint.i.connect('x'), undefined);

  // Another view, with another ID: the kept contexts do not run
  box.removeChild(first);
  const second = view('v2', 'j');
  dom._handlers(handlers).start(box);
  ran.length = 0;
  click(dom, second);
  assert.deepEqual(ran, ['paint v2 1', 'hear v2']);

  // The first ID again: its kept contexts get the new element, and they still have their data
  dom._handlers(handlers).end(box);
  box.removeChild(second);
  const third = view('v3', 'i');
  dom._handlers(handlers).start(box);
  ran.length = 0;
  click(dom, third);
  assert.deepEqual(ran, ['paint v3 2', 'hear v3']);
  assert.equal(handlers.paint.i.liveElement, third);
  assert.deepEqual(dom.errors, []);
});

test('HND-14: after .end() and .start(), the -success, -error and -connect handlers use the new element', () => {
  const dom = setup();
  const seen = [];
  const box = dom.el('div', { id: 'box' });
  const note = (name) => function () { seen.push(name + ' ' + this.liveElement.getAttribute('data-v') + ' ' + this.initialElement.getAttribute('data-v') + ' ' + this.liveElement.isConnected); };
  const handlers = {
    give() { this.success = 1; this.error = 1; this.connect('hello'); },
    ok: note('ok'), bad: note('bad'), told: note('told')
  };
  let shown = null;
  for (const value of ['one', 'two']) {
    if (shown) { box.removeChild(shown); }
    shown = dom.el('b', {
      'data-e-handler': 'give', 'data-e-handler-id': 'i', 'data-e-handler-event': 'click', 'data-v': value,
      'data-e-give-success': 'ok', 'data-e-give-error': 'bad', 'data-e-give-connect': 'told'
    }, box);
    dom._handlers(handlers).start(box);
    click(dom, shown);
    dom._handlers(handlers).end(box);
  }
  assert.deepEqual(seen, ['ok one one true', 'bad one one true', 'told one one true', 'ok two two true', 'bad two two true', 'told two two true']);
});

test('HND-2: the IDs of "handler.a.b.c" run in the written order, also in middleware mode', () => {
  const dom = setup();
  let ran = [];
  const handlers = {
    step(event, data, next) { ran.push(this.liveElement.getAttribute('id')); return next ? next(data) : undefined; },
    fire() { this.success = 1; }
  };
  for (const id of ['a', 'b', 'c']) { dom.el('i', { id, 'data-e-handler': 'step', 'data-e-handler-id': id }); }
  const buttons = {
    sequential: dom.el('button', { 'data-e-handler': 'step.a.b.c', 'data-e-handler-id': 's', 'data-e-handler-event': 'click' }),
    middleware: dom.el('button', { 'data-e-handler': 'step.a.b.c', 'data-e-handler-id': 'm', 'data-e-handler-event': 'click', 'data-e-handler-middleware': '' }),
    '-success with middleware': dom.el('button', { 'data-e-handler': 'fire', 'data-e-handler-id': 'd', 'data-e-handler-event': 'click', 'data-e-fire-success': 'step.a.b.c', 'data-e-fire-middleware': '' })
  };
  dom._handlers(handlers).start();
  for (const mode of Object.keys(buttons)) {
    ran = [];
    click(dom, buttons[mode]);
    assert.deepEqual(ran, ['a', 'b', 'c'], mode);
  }
  assert.deepEqual(dom.errors, []);
});

test('HND-12: the data-e-handler-end-start handlers run in the order of the elements', () => {
  const dom = setup();
  const ran = [];
  const handlers = {
    A() { ran.push('A:' + this.liveElement.getAttribute('id')); },
    B() { ran.push('B:' + this.liveElement.getAttribute('id')); }
  };
  for (const [id, name] of [['u1', 'A'], ['u2', 'B'], ['u3', 'A']]) {
    dom.el('b', { id, 'data-e-handler': name, 'data-e-handler-id': id, 'data-e-handler-end-start': '' });
  }
  dom._handlers(handlers).start();
  assert.deepEqual(ran, ['A:u1', 'B:u2', 'A:u3']);
});

test('HND-3: what a handler throws is not modified, and the error names the handler and the original message', () => {
  const thrown = { frozen: Object.freeze(new Error('ice')), text: 'notice', nothing: null, range: new RangeError('out of range') };
  const messages = { frozen: 'ice', text: 'notice', nothing: 'null', range: 'out of range' };
  for (const name of Object.keys(thrown)) {
    const dom = setup();
    const button = dom.el('button', { 'data-e-handler': name, 'data-e-handler-id': 'i', 'data-e-handler-event': 'click' });
    dom._handlers({ [name]() { throw thrown[name]; } }).start();
    click(dom, button);
    assert.equal(dom.errors.length, 1, name);
    assert.ok(dom.errors[0].message.indexOf('"' + name + '" sequential: ' + messages[name]) !== -1, name + ': ' + dom.errors[0].message);
  }
  assert.equal(thrown.range.name, 'RangeError');
  assert.equal(thrown.range.message, 'out of range');
  assert.equal(thrown.frozen.name, 'Error');
  assert.equal(thrown.frozen.message, 'ice');

  // In .start(), the error of the library carries the original in its "cause"
  const dom = setup();
  dom.el('i', { 'data-e-handler': 'range', 'data-e-handler-id': 'k', 'data-e-handler-start': '' });
  let caught = null;
  try { dom._handlers({ range() { throw thrown.range; } }).start(); }
  catch (e) { caught = e; }
  assert.ok(caught && /"range" sequential: out of range/.test(caught.message), caught && caught.message);
  let cause = caught;
  while (cause && cause !== thrown.range && cause.cause) { cause = cause.cause; }
  assert.equal(cause, thrown.range, 'the original error is at the end of the chain of causes');
});

test('R-HND-11: data-e-handler-event added to a started element has no effect until .end() and .start()', () => {
  const dom = setup();
  let runs = 0;
  const handlers = { act() { runs++; } };
  const button = dom.el('button', { 'data-e-handler': 'act', 'data-e-handler-id': 'x' });
  dom._handlers(handlers).start();
  button.setAttribute('data-e-handler-event', 'click');
  dom._handlers(handlers).start();
  click(dom, button);
  assert.equal(runs, 0);
  assert.equal(dom.html.listenerCount(), 0);

  dom._handlers(handlers).end();
  dom._handlers(handlers).start();
  click(dom, button);
  assert.equal(runs, 1);
});

// ---- Third review: two groups in the same page, and the order of the lists

test('T-HND-3: with errors(false), an element whose handlers the group does not have is left for another group', () => {
  const dom = setup();
  dom._handlers.errors(false);
  const ran = [];
  const one = dom.el('button', { 'data-e-handler': 'one', 'data-e-handler-id': '1', 'data-e-handler-event': 'click' });
  const two = dom.el('button', { 'data-e-handler': 'two', 'data-e-handler-id': '2', 'data-e-handler-event': 'click', 'data-e-handler-start': '' });
  const first = { one() { ran.push('one'); } }, second = { two(event) { ran.push('two ' + (event.type || 'start')); } };
  const shown = warnings(dom, () => {
    dom._handlers(first).start();
    dom._handlers(second).start();
  });
  click(dom, one);
  click(dom, two);
  assert.deepEqual(ran, ['two start', 'one', 'two click']);
  assert.deepEqual(shown, []);
  dom._handlers(first).end();
  dom._handlers(second).end();
  assert.equal(dom.html.listenerCount(), 0);
  dom._handlers.errors(true);
});

test('T-HND-3: a group that finds elements of another one, and has none of their handlers, starts the rest without warnings', () => {
  const dom = setup();
  const ran = [];
  const box = dom.el('div', { 'data-e-handler': 'outer', 'data-e-handler-id': 'o', 'data-e-handler-event': 'click' });
  const button = dom.el('button', { 'data-e-handler': 'inner', 'data-e-handler-id': 'i', 'data-e-handler-event': 'click', 'data-e-handler-propagation': '' }, box);
  dom._handlers({ inner() { ran.push('inner'); } }).start(button);
  assert.deepEqual(warnings(dom, () => { dom._handlers({ outer() { ran.push('outer'); } }).start(); }), []);
  click(dom, button);
  assert.deepEqual(ran, ['inner', 'outer']);
});

test('T-HND-13: a group written again with its shortcuts and the same functions is the same group', () => {
  const dom = setup();
  const a = () => {}, b = () => {};
  dom.el('button', { 'data-e-handler': 'both', 'data-e-handler-id': '1' });
  const start = (both) => warnings(dom, () => { dom._handlers({ a, b, both }).start(); }).length;
  assert.deepEqual([start(['a', 'b']), start(['a', 'b']), start(['b', 'a']), start('a')], [0, 0, 1, 1]);
});

test('T-HND-15: the IDs of "handler.b.a" run in the written order in -success, -error and -connect too', () => {
  for (const middleware of [false, true]) {
    const dom = setup();
    let ran = [];
    const handlers = {
      go() { this.success = 1; this.error = 1; this.connect(1); this.connect(1, undefined, ['c', 'b']); },
      paint(value, data, next) { ran.push(this.liveElement.getAttribute('data-e-handler-id')); return next ? next(data) : undefined; }
    };
    for (const id of ['a', 'b', 'c']) { dom.el('i', { 'data-e-handler': 'paint', 'data-e-handler-id': id }); }
    const attrs = { 'data-e-handler': 'go', 'data-e-handler-id': 'g', 'data-e-handler-event': 'click' };
    for (const list of ['success', 'error', 'connect']) { attrs['data-e-go-' + list] = 'paint.c.a.b'; }
    if (middleware) { attrs['data-e-go-middleware'] = ''; }
    const button = dom.el('button', attrs);
    dom._handlers(handlers).start();
    click(dom, button);
    assert.deepEqual(ran, ['c', 'a', 'b', 'c', 'a', 'b', 'c', 'a', 'b', 'c', 'b'], middleware ? 'middleware' : 'sequential');
    assert.deepEqual(dom.errors, []);
  }
});

test('T-HND-15: this.success and this.error give the value that was assigned, with or without a list of handlers', () => {
  for (const attrs of [{}, { 'data-e-go-success': 'ok', 'data-e-go-error': 'ok' }, { 'data-e-go-success': 'ok', 'data-e-go-error': 'ok', 'data-e-go-middleware': '' }]) {
    const dom = setup();
    const seen = [], value = { any: 'object' };
    const handlers = {
      go() { seen.push(this.success, this.error); this.success = value; this.error = 'text'; seen.push(this.success, this.error); },
      ok(received, data, next) { return next ? next(data) : 'what the handler returns'; }
    };
    const button = dom.el('button', Object.assign({ 'data-e-handler': 'go', 'data-e-handler-id': 'g', 'data-e-handler-event': 'click' }, attrs));
    dom._handlers(handlers).start();
    click(dom, button);
    assert.deepEqual(seen, [false, false, value, 'text'], JSON.stringify(attrs));
    assert.deepEqual(dom.errors, []);
  }
});

test('T-HND-15: this.success already has the value while its handlers run, and keeps it if one of them fails', () => {
  const dom = setup();
  const seen = [];
  const handlers = {
    go() {
      try { this.success = 'new'; } catch (e) { seen.push(e.message); }
      seen.push(this.success);
    },
    bad() { seen.push(handlers.go.g.success); throw new Error('boom'); }
  };
  const button = dom.el('button', { 'data-e-handler': 'go', 'data-e-handler-id': 'g', 'data-e-handler-event': 'click', 'data-e-go-success': 'bad' });
  dom._handlers(handlers).start();
  click(dom, button);
  assert.equal(seen.length, 3);
  assert.equal(seen[0], 'new');
  assert.match(seen[1], /"bad\.g" direct sequential execution: boom/);
  assert.equal(seen[2], 'new');
});
