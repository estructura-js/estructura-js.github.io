'use strict';
// DOM extension: live collections, property names, errors of a callback, how often a property is read, and the
// paths that are not written
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, quiet, element } = require('./_load.js');

const { dom: _dom } = load('dom');

// A list that, like getElementsByClassName(), only holds the elements with that class
function live(elements, className) {
  return new Proxy([], {
    get(target, key) {
      const now = elements.filter((el) => el.className === className);
      if (key === Symbol.toStringTag) { return 'HTMLCollection'; }
      return key === 'length' ? now.length : now[key];
    }
  });
}

test('DOM-1: every element of a live collection is reached, and the ones added meanwhile are not', () => {
  const elements = [1, 2, 3, 4].map(() => element('I', { className: 'x' }));
  _dom(live(elements, 'x')).set('className', 'y');
  assert.deepEqual(elements.map((el) => el.className), ['y', 'y', 'y', 'y']);
  let visited = 0;
  _dom(live(elements, 'y')).each((el, index) => {
    assert.equal(index, visited++);
    if (elements.length < 50) { elements.push(element('I', { className: 'y' })); }
  });
  assert.equal(visited, 4);
});

test('REP-3: each() and get() over a query, one element and a list of elements', () => {
  const elements = [1, 2, 3].map((n) => element('I', { id: 'e' + n }));
  const list = { 0: elements[0], 1: elements[1], 2: elements[2], length: 3, [Symbol.toStringTag]: 'NodeList' };
  const queries = [];
  const had = 'document' in globalThis, saved = globalThis.document;
  globalThis.document = { querySelectorAll(selector) { queries.push(selector); return list; } };
  try {
    for (const [target, expected] of [['>.item', ['e1', 'e2', 'e3']], [elements[1], ['e2']], [list, ['e1', 'e2', 'e3']]]) {
      const seen = [];
      const chain = _dom(target);
      assert.equal(chain.each((el, index) => { seen.push([index, el.id]); }), chain, 'each() returns the same object');
      assert.deepEqual(seen, expected.map((id, index) => [index, id]));
      assert.deepEqual(_dom(target).get('id'), expected);
      // Not a function: nothing runs and nothing fails
      assert.equal(chain.each('text'), chain);
    }
    assert.deepEqual(queries, ['.item', '.item']);
  }
  finally {
    if (had) { globalThis.document = saved; } else { delete globalThis.document; }
  }
});

test('Control: the error of an incorrect selector talks about the DOMQuery, and has the one of the browser as its cause', () => {
  const had = 'document' in globalThis, saved = globalThis.document;
  const cause = new SyntaxError("Failed to execute 'querySelectorAll' on 'Document': '[' is not a valid selector.");
  globalThis.document = { querySelectorAll() { throw cause; } };
  _dom.config({ errors: 'throw' });
  try {
    for (const use of [() => _dom('>[').each(() => {}), () => _dom('>[').get('id'), () => _dom('>[').set('id', 'x')]) {
      assert.throws(use, { name: 'iteration', message: "Failed to execute 'DOMQuery' on 'Document': '[' is not a valid selector.", cause: cause });
    }
  }
  finally {
    _dom.config({ errors: 'console' });
    if (had) { globalThis.document = saved; } else { delete globalThis.document; }
  }
});

test('DOM-2: a property name that is not a String is an error, also when writing', () => {
  const el = element('B', { style: {}, dataset: {} });
  _dom.config({ errors: 'throw' });
  try {
    for (const name of [undefined, null, 5, {}]) {
      for (const method of ['set', 'style', 'data', 'get']) {
        assert.throws(() => _dom(el)[method](name, 'x'), { message: 'resulting an empty string' }, method + ' ' + name);
      }
    }
  }
  finally { _dom.config({ errors: 'console' }); }
  assert.deepEqual(el, element('B', { style: {}, dataset: {} }));
});

test('DOM-3: names of Object.prototype are ordinary properties', () => {
  const el = element('B', {});
  quiet(() => {
    for (const name of ['constructor', 'toString', 'valueOf', 'hasOwnProperty']) {
      const read = _dom(el).get(name);
      assert.ok(Array.isArray(read), name);
      assert.equal(read[0], el[name], name);
    }
    _dom(el).set('constructor', 'javascript:x');
  });
  assert.equal(el.constructor, 'javascript:x');
});

test('DOM-4: the error of a callback goes out as it is; the one of a property keeps its cause', () => {
  const own = new RangeError('mine');
  const caught = (fn) => { try { fn(); } catch (e) { return { value: e }; } };
  const el = Object.defineProperty(element('B', {}), 'broken', { get() { throw own; }, set() { throw own; } });
  _dom.config({ errors: 'throw' });
  try {
    for (const value of [own, 'text', null]) {
      assert.equal(caught(() => _dom(el).each(() => { throw value; })).value, value);
    }
    for (const fn of [() => _dom(el).get('broken'), () => _dom(el).set('broken', 1)]) {
      const error = caught(fn).value;
      assert.equal(error.name + ': ' + error.message, '"broken": mine');
      assert.equal(error.cause, own);
    }
  }
  finally { _dom.config({ errors: 'console' }); }
});

test('DOM-5: writing does not read the property, and reading does it once', () => {
  let reads = 0;
  const el = Object.defineProperty(element('B', {}), 'value', { get() { reads++; return 1; }, set() {} });
  _dom(el).set('value', 2);
  assert.equal(reads, 0);
  assert.deepEqual(_dom(el).get('value'), [1]);
  assert.equal(reads, 1);
});

test('R-NUC-9: each part of a path is read once', () => {
  let reads = 0;
  const inner = { value: 1 };
  const el = Object.defineProperty(element('B', {}), 'part', { get() { reads++; return inner; } });
  assert.deepEqual(_dom(el).get('part.value'), [1]);
  assert.equal(reads, 1);
  _dom(el).set('part.value', 2);
  assert.equal(reads, 2);
  assert.equal(inner.value, 2);

  // A getter that only gives its object the first time
  let given = false;
  const once = Object.defineProperty(element('B', {}), 'part', { get() { const value = given ? null : inner; given = true; return value; } });
  assert.deepEqual(_dom(once).get('part.value'), [2]);
});

test('R-NUC-5: a path that is written does not go through "__proto__", "constructor" or "prototype"', () => {
  const el = element('B', { style: {}, dataset: {}, nested: { inner: {} } });
  const paths = [
    '__proto__', '__proto__.polluted', 'nested.__proto__.polluted', 'nested.inner.__proto__', ' __proto__ . polluted ',
    'constructor.polluted', 'constructor.prototype.polluted', 'nested.constructor.prototype.polluted', 'prototype.polluted',
    'style.__proto__', 'dataset.__proto__'
  ];
  _dom.config({ errors: 'throw' });
  try {
    for (const path of paths) {
      assert.throws(() => _dom(el).set(path, { polluted: 1 }), (e) => / property$/.test(e.name) && / is not allowed there in a path that is written$/.test(e.message), path);
    }
    assert.throws(() => _dom(el).style('__proto__', 'x'), { name: '"style.__proto__" property', message: '"__proto__" is not allowed there in a path that is written' });
    assert.throws(() => _dom(el).data('data-__proto__', 'x'), { name: '"dataset.__proto__" property' });
    assert.equal('polluted' in {}, false, 'Object.prototype');
    assert.equal('polluted' in Object, false, 'Object and Function.prototype');
    assert.equal(Object.getPrototypeOf(el), Object.prototype);
    assert.equal(Object.getPrototypeOf(el.style), Object.prototype);

    // Reading does not change, and the last part of a path that is written can have those names
    assert.equal(_dom(el).get('__proto__')[0], Object.prototype);
    assert.equal(_dom(el).get('constructor.prototype')[0], Object.prototype);
    assert.equal(_dom(el).get('nested.__proto__.constructor')[0], Object);
    _dom(el).set('nested.constructor', 1);
    _dom(el).set('nested.prototype', 2);
    assert.deepEqual(el.nested, { inner: {}, constructor: 1, prototype: 2 });
  }
  finally {
    _dom.config({ errors: 'console' });
    delete Object.prototype.polluted;
    delete Function.prototype.polluted;
    delete Object.polluted;
  }

  // Without "throw", the error goes to the console as the others do, and nothing is written
  const messages = quiet(() => { _dom(el).set('__proto__.polluted', 1); });
  try {
    assert.equal(messages.length, 1);
    assert.match(messages[0], /Method "set" error: "__proto__\.polluted" property: "__proto__" is not allowed there in a path that is written$/);
    assert.equal('polluted' in {}, false);
  }
  finally { delete Object.prototype.polluted; }
});

test('R-NUC-10: a value that fails when it is read is reported too, as a thrown value and as a property name', () => {
  const caught = (fn) => { try { fn(); } catch (e) { return e; } };
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const no_message = { get message() { throw new Error('no message'); } };
  _dom.config({ errors: 'throw' });
  try {
    for (const [value, text] of [[Object.create(null), '[object Object]'], [no_message, '[object Object]'], [revoked.proxy, '[unknown error]']]) {
      const el = Object.defineProperty(element('B', {}), 'broken', { get() { throw value; }, set() { throw value; } });
      for (const fn of [() => _dom(el).get('broken'), () => _dom(el).set('broken', 1)]) {
        const error = caught(fn);
        assert.equal(error.name + ': ' + error.message, '"broken": ' + text);
        assert.ok(error.cause === value);
      }
    }
    for (const [name, text] of [[Object.create(null), '[object Object]'], [revoked.proxy, '[unknown]']]) {
      for (const method of ['set', 'style', 'data', 'get']) {
        const error = caught(() => _dom(element('B', { style: {}, dataset: {} }))[method](name, 'x'));
        assert.equal(error.name + ': ' + error.message, '"' + text + '" property: resulting an empty string', method);
      }
    }
  }
  finally { _dom.config({ errors: 'console' }); }
});
