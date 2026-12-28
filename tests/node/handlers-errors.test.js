'use strict';
// Handlers extension: what happens after an error when _handlers.errors(false) silences it (the operation goes on
// without the wrong part), and the start node given to .start() and .end(). Runs on the DOM of _fake-dom.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./_fake-dom.js');

const click = (dom, node) => dom.dispatch(node, 'click', { bubbles: true });

test('H-07.1a: a circular shortcut with errors(false) skips that handler and processes the rest', () => {
  const dom = setup();
  dom._handlers.errors(false);
  dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click' });
  const ok = dom.el('button', { 'data-e-handler': 'ok', 'data-e-handler-id': 'y', 'data-e-handler-event': 'click' });
  let runs = 0;
  dom._handlers({ a: 'b', b: 'a', ok() { runs++; } }).start();
  click(dom, ok);
  assert.equal(runs, 1);
  assert.deepEqual(dom.errors, []);
});

test('H-07.1b: an unknown handler in middleware mode with errors(false) is skipped', () => {
  const dom = setup();
  dom._handlers.errors(false);
  const button = dom.el('button', { 'data-e-handler': 'known nope', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click', 'data-e-handler-middleware': '' });
  let runs = 0;
  dom._handlers({ known(event, data, next) { runs++; return next(data); } }).start();
  click(dom, button);
  assert.deepEqual(dom.errors, []);
  assert.equal(runs, 1);

  // Nor does one that cannot have a context (a frozen function) stop the chain
  dom._handlers({ known() {} }).end();
  button.setAttribute('data-e-handler', 'known, frozen, last');
  const ran = [];
  const step = (name) => function (event, data, next) { ran.push(name); return next(data); };
  dom._handlers({ known: step('known'), frozen: Object.freeze(step('frozen')), last: step('last') }).start();
  click(dom, button);
  assert.deepEqual(dom.errors, []);
  assert.deepEqual(ran, ['known', 'last']);
});

test('H-07.1c: with errors(false) an unknown group is skipped and .public() never replaces a group', () => {
  const dom = setup();
  dom._handlers.errors(false);
  const ran = [];
  // The characters of an unknown group name ("go") must not become handlers ("0" -> "g")
  const zero = dom.el('button', { 'data-e-handler': '0', 'data-e-handler-id': 'zero', 'data-e-handler-event': 'click' });
  dom._handlers({ g() { ran.push('g'); } }, 'go').start();
  click(dom, zero);
  assert.deepEqual(ran, []);

  assert.doesNotThrow(() => dom._handlers({ h() {} }).public(undefined));
  dom._handlers({ h() { ran.push('first'); } }).public('dup');
  dom._handlers({ h() { ran.push('second'); } }).public('dup');
  dom._handlers({ h() { ran.push('too long'); } }).public('x'.repeat(129));
  const button = dom.el('div', { id: 'scope' });
  const inner = dom.el('button', { 'data-e-handler': 'h', 'data-e-handler-id': 'h1', 'data-e-handler-event': 'click' }, button);
  dom._handlers('dup').start('#scope');
  click(dom, inner);
  assert.deepEqual(ran, ['first']);

  dom._handlers('dup').end('#scope');
  dom._handlers('x'.repeat(129)).start('#scope');
  click(dom, inner);
  assert.deepEqual(ran, ['first'], 'a name of 129 characters was not registered');
});

test('H-07.1d, N-05: a selector without matches with errors(false) is not cached', () => {
  const dom = setup();
  dom._handlers.errors(false);
  let runs = 0;
  const handlers = { a() { runs++; } };
  dom._handlers(handlers).start('#late');

  const root = dom.el('div', { id: 'late' });
  const button = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click' }, root);
  dom._handlers(handlers).start('#late');
  click(dom, button);
  assert.equal(runs, 1);

  dom._handlers(handlers).end('#late');
  dom._handlers(handlers).start('#late');
  click(dom, button);
  assert.equal(runs, 2);
  assert.deepEqual(dom.errors, []);
});

test('H-07.1e: with errors(false) an element without ID or handlers is skipped', () => {
  const dom = setup();
  dom._handlers.errors(false);
  const handlers = { a() {} };
  dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-event': 'click' });
  dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': '  ', 'data-e-handler-event': 'click' });
  dom.el('button', { 'data-e-handler': '', 'data-e-handler-id': 'empty', 'data-e-handler-event': 'click' });
  dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'ok', 'data-e-handler-event': '' });
  dom._handlers(handlers).start();
  assert.deepEqual(Object.keys(handlers.a), ['ok']);
  assert.equal(dom.html.listenerCount(), 0, 'no listener for the skipped elements nor for an empty event list');
});

test('H-07.4a: .start(null) and .end(null) fail instead of acting on the whole document', () => {
  const dom = setup();
  let clicks = 0, starts = 0;
  const handlers = { a() { clicks++; }, s() { starts++; } };
  const button = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click' });
  dom.el('div', { 'data-e-handler': 's', 'data-e-handler-id': 'z', 'data-e-handler-start': '' });
  dom._handlers(handlers).start();
  assert.equal(starts, 1);

  assert.throws(() => dom._handlers(handlers).start(dom.document.querySelector('#missing')), /Start Node must be a Node or a CSS selector, not: Null\. Omit it/);
  assert.equal(starts, 1);
  assert.throws(() => dom._handlers(handlers).end(null), /Start Node must be/);
  for (const value of ['', false, 0]) {
    assert.throws(() => dom._handlers(handlers).end(value), /Start Node must be/, JSON.stringify(value));
  }
  assert.throws(() => dom._handlers(handlers).start('#missing'), /Start Node must not be: String, or: no element matches "#missing"/);
  assert.throws(() => dom._handlers(handlers).start({}), /Start Node must not be: Object/);
  assert.ok(handlers.a.x, 'the contexts are still there');
  click(dom, button);
  assert.equal(clicks, 1);
});

test('N-06: .start() followed by .start(null) does not run the non-bubbling handlers twice', () => {
  const dom = setup();
  dom._handlers.errors(false);
  let focus = 0;
  const handlers = { f() { focus++; } };
  const input = dom.el('input', { 'data-e-handler': 'f', 'data-e-handler-id': 'y', 'data-e-handler-event': 'focus' });
  dom._handlers(handlers).start();
  dom._handlers(handlers).start(null);
  dom.dispatch(input, 'focus');
  assert.equal(focus, 1);
  assert.equal(input.listenerCount('focus'), 1);
});

test('Control: with errors(true), an unknown handler or a circular shortcut stops .start()', () => {
  const dom = setup();
  dom.el('button', { 'data-e-handler': 'nope', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click' });
  assert.throws(() => dom._handlers({ a() {} }).start(), /Unknown handler: nope/);

  const other = setup();
  other.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click' });
  assert.throws(() => other._handlers({ a: 'b', b: 'a' }).start(), /Circular shortcut reference detected/);
  assert.equal(other.html.listenerCount(), 0, 'no listener is registered after the error');
});

test('Z-HND-6: a value of a group that is neither a function nor a shortcut is skipped with a warning that names it', () => {
  const setupGroup = (value) => {
    const dom = setup(), ran = [];
    dom.el('b', { 'data-e-handler': 'save', 'data-e-handler-id': 's' });
    const both = dom.el('b', { 'data-e-handler': 'ok save', 'data-e-handler-id': 'o', 'data-e-handler-event': 'click' });
    return { dom, ran, both, group: { save: value, ok() { ran.push(this.liveElement); } } };
  };
  // Also a handler that is there only for some users: { save: is_admin && save }
  const skipped = [
    [false, 'Boolean'], [null, 'Null'], [5, 'Number'], [{ default: () => {} }, 'Object'], [[() => {}], 'Function'], [['ok', null], 'Null']
  ];
  for (const [value, type] of skipped) {
    const { dom, ran, both, group } = setupGroup(value), saved = console.warn, warnings = [];
    dom._handlers.console('warn');
    console.warn = (text) => { warnings.push(text); };
    try {
      dom._handlers(group).start();
      dom.dispatch(both, 'click', { bubbles: true });
      dom._handlers(group).public('group');
      dom._handlers('group').end();
    }
    finally { console.warn = saved; }
    const expected = '_handlers: "save" must be a Function, a String or an Array of names, not: ' + type + '. Skipped.';
    // Once for each group, and not when it is imported by its name
    assert.deepEqual(warnings, [expected, expected]);
    // In a list, the names that are right run
    assert.deepEqual(ran, Array.isArray(value) && value[0] === 'ok' ? [both, both] : [both]);
  }

  for (const [value, expected] of [[undefined, /Unknown handler: save/], ['nope', /Unknown handler: nope/], [['nope'], /Unknown handler: nope/]]) {
    const { dom, ran, both, group } = setupGroup(value);
    assert.throws(() => dom._handlers(group).start(), expected);
    // With errors(false) what is wrong is skipped
    dom._handlers.errors(false);
    dom._handlers(group).start();
    dom.dispatch(both, 'click', { bubbles: true });
    assert.deepEqual(ran, [both]);
  }

  // An empty list is a shortcut without handlers
  const dom = setup();
  dom.el('b', { 'data-e-handler': 'save', 'data-e-handler-id': 's' });
  dom._handlers({ save: [] }).start();
});

test('Control: a Node or a CSS selector as start node limits the scope', () => {
  const dom = setup();
  const ran = [];
  const handlers = { a() { ran.push(this.liveElement.getAttribute('data-e-handler-id')); } };
  const first = dom.el('div', { id: 'first' });
  const second = dom.el('div', { id: 'second' });
  const one = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'one', 'data-e-handler-event': 'click' }, first);
  const two = dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'two', 'data-e-handler-event': 'click' }, second);
  dom._handlers(handlers).start('#first');
  dom._handlers(handlers).start(second);
  click(dom, one);
  click(dom, two);
  assert.deepEqual(ran, ['one', 'two']);
  dom._handlers(handlers).end(second);
  click(dom, two);
  assert.deepEqual(ran, ['one', 'two']);
  assert.equal(handlers.a.two, undefined);
});
