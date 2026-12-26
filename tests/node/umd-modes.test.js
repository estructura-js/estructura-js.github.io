'use strict';
// Core: the options that are not the default ones ("args", "collision", "handlers"), name collisions with what a
// handler returns, and subtype names that are members of an Array
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT, quiet } = require('./_load.js');

const _e = require(path.join(ROOT, 'estructura.umd.js'));
let count = 0;
const instance = (options) => _e.instance('modes-' + (count++), options);

test('args: "array" and "spread" give the dispatcher arguments in one array or one by one', () => {
  const received = (options) => {
    let args;
    const _i = instance(options);
    _i.fn({ Number: { String: { read(...values) { args = values; } } } });
    _i(1, 'a').read('x', 'y');
    return args;
  };
  assert.deepEqual(received(), [[1, 'a'], 'x', 'y']);
  assert.deepEqual(received({ args: 'spread' }), [1, 'a', ['x', 'y']]);
});

test('collision: "general" keeps the most general definition and "specific" the most specific one, with a warning', () => {
  for (const [collision, one, two] of [['general', 'any', 'number'], ['specific', 'array', 'number, array']]) {
    const _i = instance({ collision });
    _i.subtype({ Object: { Array: (input) => Array.isArray(input) } });
    _i.fn({ who: () => 'any', Object: { who: () => 'object' }, Array: { who: () => 'array', Object: { who: () => 'array, object' } }, Number: { who: () => 'number', Array: { who: () => 'number, array' } } });
    let result;
    const messages = quiet(() => { result = _i([]).who(); });
    assert.equal(result, one, collision);
    assert.ok(messages.length > 0 && messages.every((message) => /who/.test(message)), messages.join('\n'));
    quiet(() => { result = _i(1, []).who(); });
    assert.equal(result, collision === 'general' ? 'any' : two, collision);
  }
});

test('collision: "specific" compares the arguments in order, the first one first', () => {
  const _i = instance({ collision: 'specific' });
  _i.subtype({ Object: { Array: (input) => Array.isArray(input) } });
  const who = (name) => ({ who: () => name });
  _i.fn({ Object: { Object: who('object, object'), Array: who('object, array') }, Array: { Object: who('array, object'), Array: who('array, array') } });
  const results = [];
  quiet(() => { results.push(_i([], []).who(), _i({}, []).who(), _i([], {}).who(), _i({}, {}).who()); });
  assert.deepEqual(results, ['array, array', 'object, array', 'array, object', 'object, object']);
});

test('collision: the functions that a handler returns follow the same rule', () => {
  for (const [collision, expected] of [['general', 'returned by Object'], ['specific', 'returned by Array']]) {
    const _i = instance({ collision });
    _i.subtype({ Object: { Array: (input) => Array.isArray(input) } });
    _i.fn({ Object: () => ({ who: () => 'returned by Object' }), Array: () => ({ who: () => 'returned by Array' }) });
    let result;
    const messages = quiet(() => { result = _i([]).who(); });
    assert.equal(result, expected);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /who/);
  }
});

test('handlers: "hidden" does not attach the functions of a type name, and "exposed" does', () => {
  for (const [handlers, expected] of [['hidden', 'undefined'], ['exposed', 'function']]) {
    const _i = instance({ handlers });
    _i.fn({ Number: { String() {}, method() {} } });
    assert.equal(typeof _i(1).String, expected);
    assert.equal(typeof _i(1).method, 'function');
  }
});

test('subtypes cannot take the name of a member of an Array nor an index', () => {
  const _i = instance();
  _i.subtype({ String: { Found: (input) => input } });
  for (const name of ['length', 'map', '0', '7', 'constructor']) {
    let types;
    const messages = quiet(() => { types = _i.type(name); });
    assert.deepEqual(Array.from(types), ['String'], name);
    assert.equal(messages.length, 1, name);
    assert.match(messages[0], new RegExp('"' + name + '"'));
  }
  assert.deepEqual(Array.from(_i.type('Email')), ['String', 'Email']);
});
