'use strict';
// HTTP extension: response headers and request bodies, with a fake XMLHttpRequest
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EXT_ROOT, load } = require('./_load.js');

const { http: _http } = load('http');

// parse_headers is internal: take it from the source of the extension under test
const SOURCE = fs.readFileSync(path.join(EXT_ROOT, 'extensions/http/estructura.http.js'), 'utf8');
const start = SOURCE.indexOf('function parse_headers');
const parse_headers = new Function('var has_own_prop = Object.prototype.hasOwnProperty;\n' + SOURCE.slice(start, SOURCE.indexOf('_http.fn(', start)) + '\nreturn parse_headers;')();

// A fake XMLHttpRequest whose send() converts objects to text first, as WebIDL does before ignoring
// the body of a GET or HEAD request (an object without prototype makes that conversion throw)
function FakeXHR() {
  this.readyState = 0;
  this.status = 0;
  this.responseText = '';
  this.headers = {};
  FakeXHR.last = this;
}
FakeXHR.prototype.open = function (method) { this.method = method; this.readyState = 1; };
FakeXHR.prototype.setRequestHeader = function (name, value) { this.headers[name] = value; };
FakeXHR.prototype.getResponseHeader = function () { return null; };
FakeXHR.prototype.getAllResponseHeaders = function () { return ''; };
FakeXHR.prototype.abort = function () {};
FakeXHR.prototype.send = function (body) {
  if (body !== null && body !== undefined && typeof body === 'object') { body = String(body); }
  this.sent = body;
};
global.XMLHttpRequest = FakeXHR;

test('H-05.1: a "__proto__" response header is kept as an own property', () => {
  const headers = parse_headers('Content-Type: text/plain\r\n__proto__: one\r\nX-A: 1\r\nx-a: 2\r\n__proto__: two\r\n');
  assert.ok(Object.prototype.hasOwnProperty.call(headers, '__proto__'));
  assert.equal(Object.getOwnPropertyDescriptor(headers, '__proto__').value, 'one, two');
  assert.equal(Object.getPrototypeOf(headers), Object.prototype);
  assert.deepEqual(Object.keys(headers), ['content-type', '__proto__', 'x-a']);
});

test('Control: repeated headers are joined and names are lowercased', () => {
  const headers = parse_headers('X-A: 1\r\nx-a: 2\r\nConstructor: c\r\n');
  assert.equal(headers['x-a'], '1, 2');
  assert.equal(headers.constructor, 'c');
});

test('H-05.2: GET and HEAD never hand "data" to send()', () => {
  for (const method of ['GET', 'HEAD', 'get']) {
    const control = _http({ url: '/x', method: method, data: Object.create(null) });
    assert.equal(typeof control.abort, 'function', method);
    assert.equal(FakeXHR.last.sent, null, method);
    _http({ url: '/x', method: method, data: { a: 1 } });
    assert.equal(FakeXHR.last.sent, null, method);
    assert.equal('Content-Type' in FakeXHR.last.headers, false, method);
  }
});

// IE9: reading "status" throws before a response and after abort(); abort() fires readystatechange
// but no "abort" event. Errors thrown by the handler are collected as the browser would report them.
function OldIEXHR() {
  FakeXHR.call(this);
  this.hostErrors = [];
}
OldIEXHR.prototype = Object.create(FakeXHR.prototype);
Object.defineProperty(OldIEXHR.prototype, 'status', {
  get() {
    if (this.aborted || this.readyState < 2) { throw new Error('c00c023f'); }
    return 200;
  },
  set() {}
});
OldIEXHR.prototype.abort = function () {
  this.aborted = true;
  this.readyState = 4;
  try { if (this.onreadystatechange) { this.onreadystatechange(); } }
  catch (e) { this.hostErrors.push(e.message); }
};

test('H-05.3: "status" is read safely when the engine throws (IE9 after abort)', () => {
  global.XMLHttpRequest = OldIEXHR;
  try {
    const calls = [];
    const control = _http({
      url: '/x',
      onReadyStateChange: (readyState, status) => { calls.push('state ' + readyState + ' ' + status); },
      onAbort: () => { calls.push('abort'); }
    });
    control.abort();
    assert.deepEqual(FakeXHR.last.hostErrors, []);
    assert.deepEqual(calls, ['state 4 0', 'abort']);
  }
  finally {
    global.XMLHttpRequest = FakeXHR;
  }
});

// N-20: a request that the browser refuses to start. The step named in RefusingXHR.refuse throws, as open() does
// with a URL that the browser cannot parse, or setRequestHeader() with an invalid header name.
function RefusingXHR() {
  FakeXHR.call(this);
}
RefusingXHR.prototype = Object.create(FakeXHR.prototype);
['open', 'setRequestHeader', 'send'].forEach((step) => {
  RefusingXHR.prototype[step] = function () {
    if (RefusingXHR.refuse === step) { throw new SyntaxError(step + ' refused'); }
    return FakeXHR.prototype[step].apply(this, arguments);
  };
});

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 5));

test('N-20: a request that the browser refuses to start reaches onError, after the call returns', async () => {
  global.XMLHttpRequest = RefusingXHR;
  try {
    for (const step of ['open', 'setRequestHeader', 'send']) {
      RefusingXHR.refuse = step;
      const calls = [];
      const control = _http({
        url: '/x', method: 'POST', data: { a: 1 }, headers: { 'X-A': '1' },
        onSuccess: () => { calls.push('success'); },
        onError: (error, xhr) => { calls.push(error); calls.push(xhr); }
      });
      assert.equal(typeof control.abort, 'function', step + ': the call returns the request control');
      assert.equal(calls.length, 0, step + ': onError does not run during the call');
      await nextTask();
      assert.equal(calls.length, 2, step);
      assert.equal(calls[0].type, 'start', step);
      assert.equal(calls[0].status, 0, step);
      assert.match(calls[0].message, new RegExp(step + ' refused'), step);
      assert.equal(calls[1], control.getXHR(), step);
      assert.equal(await control.catch((error) => error), calls[0], step + ': the promise rejects with the same error');
    }
  }
  finally {
    RefusingXHR.refuse = null;
    global.XMLHttpRequest = FakeXHR;
  }
});

test('N-20: without onError, the failure to start is in the promise and the call does not throw', async () => {
  global.XMLHttpRequest = RefusingXHR;
  RefusingXHR.refuse = 'open';
  try {
    const control = _http({ url: 'http://[' });
    assert.equal(typeof control.abort, 'function');
    const error = await control.then(() => null, (reason) => reason);
    assert.equal(error && error.type, 'start');
    control.abort();
    assert.equal(await control.catch((reason) => reason), error, 'abort() after the failure changes nothing');
  }
  finally {
    RefusingXHR.refuse = null;
    global.XMLHttpRequest = FakeXHR;
  }
});

test('N-20: a body that cannot be converted to JSON fails the same way', async () => {
  const data = { a: 1 };
  data.self = data;
  const calls = [];
  const control = _http({ url: '/x', method: 'POST', data, onError: (error) => { calls.push(error); } });
  assert.equal(typeof control.abort, 'function');
  await nextTask();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'start');
  assert.match(calls[0].message, /circular/i);
});

test('Control: a request that starts normally calls no callback until the browser answers', async () => {
  const calls = [];
  _http({ url: '/x', onSuccess: () => { calls.push('success'); }, onError: () => { calls.push('error'); } });
  await nextTask();
  assert.deepEqual(calls, []);
  assert.equal(FakeXHR.last.method, 'GET');
});

test('Control: other methods still send the body as JSON', () => {
  const control = _http({ url: '/x', method: 'POST', data: Object.create(null) });
  assert.equal(typeof control.abort, 'function');
  assert.equal(FakeXHR.last.sent, '{}');
  _http({ url: '/x', method: 'PUT', data: { a: 1 } });
  assert.equal(FakeXHR.last.sent, '{"a":1}');
  _http({ url: '/x', method: 'POST', data: 'raw text' });
  assert.equal(FakeXHR.last.sent, 'raw text');
});
