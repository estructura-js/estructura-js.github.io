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

test('Y-HTT-1: also when what is thrown has no text', async () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const thrown of [Object.create(null), revoked.proxy]) {
    const calls = [];
    const control = _http({ url: '/x', method: 'POST', data: { toJSON() { throw thrown; } }, onError: (error) => { calls.push(error); } });
    assert.equal(typeof control.abort, 'function');
    await nextTask();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].type, 'start');
  }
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

// Answers "xhr" as a browser does; what the handler throws is returned
function answer(xhr, properties) {
  Object.assign(xhr, { readyState: 4, status: 200 }, properties);
  try { xhr.onreadystatechange(); }
  catch (e) { return e; }
}

test('HTTP-1: an onReadyStateChange that throws does not leave the request without outcome', async () => {
  const thrown = [], capture = (e) => { thrown.push(e.message); };
  const previous = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  process.on('uncaughtException', capture);
  const seen = [];
  const control = _http({ url: '/x', onReadyStateChange() { throw new Error('callback'); }, onSuccess(body) { seen.push(body); } });
  assert.equal(answer(FakeXHR.last, { responseText: 'ok' }), undefined);
  assert.equal((await control).data, 'ok');
  await nextTask();
  process.removeListener('uncaughtException', capture);
  previous.forEach((listener) => process.on('uncaughtException', listener));
  assert.deepEqual(seen, ['ok']);
  assert.deepEqual(thrown, ['callback']);
});

test('Control: onReadyStateChange together with the callbacks of the response is warned, and all of them run', async () => {
  const warnings = [], warn = console.warn;
  console.warn = (text) => { warnings.push(text); };
  try {
    for (const [names, expected] of [
      [['onReadyStateChange', 'onSuccess'], 1], [['onReadyStateChange', 'onError'], 1], [['onReadyStateChange', 'onHeadersReceived'], 1],
      [['onReadyStateChange'], 0], [['onReadyStateChange', 'onProgress'], 0], [['onSuccess', 'onError', 'onHeadersReceived'], 0]
    ]) {
      const options = { url: '/x' }, seen = [];
      for (const name of names) { options[name] = () => { seen.push(name); }; }
      warnings.length = 0;
      const control = _http(options);
      answer(FakeXHR.last, { responseText: 'ok' });
      await control;
      assert.equal(warnings.filter((text) => /"onReadyStateChange" has been defined in conjunction/.test(text)).length, expected, names.join());
      assert.ok(['onReadyStateChange', 'onSuccess'].every((name) => names.includes(name) === seen.includes(name)), names.join());
    }
  }
  finally { console.warn = warn; }
});

test('HTTP-2: with another "responseType" set in the XHR, the body is its "response"', async () => {
  const buffer = new ArrayBuffer(3);
  for (const responseType of [undefined, 'json']) {
    let received;
    const control = _http({ url: '/x', responseType, onSuccess(body) { received = body; } });
    const xhr = control.getXHR();
    xhr.responseType = 'arraybuffer';
    Object.defineProperty(xhr, 'responseText', { get() { throw new Error('InvalidStateError'); } });
    assert.equal(answer(xhr, { response: buffer }), undefined);
    const response = await control;
    assert.equal(received, buffer);
    assert.equal(response.data, buffer);
    assert.equal(response.text, null);
  }
});

test('X-HTT-1: each request keeps the callbacks and the "responseType" that its options had when it started', () => {
  const seen = [], options = { url: '/a', onSuccess(body) { seen.push(['a', body, this === options]); } };
  _http(options);
  const first = FakeXHR.last;
  options.url = '/b';
  options.responseType = 'json';
  options.onSuccess = (body) => { seen.push(['b', body]); };
  options.onError = () => { seen.push(['b error']); };
  _http(options);
  answer(FakeXHR.last, { responseText: '{"b":1}' });
  answer(first, { responseText: '{"a":1}' });
  _http(Object.assign(options, { onError: null }));
  const failed = FakeXHR.last;
  options.onError = () => { seen.push(['added later']); };
  answer(failed, { status: 500 });
  assert.deepEqual(seen, [['b', { b: 1 }], ['a', '{"a":1}', true]]);
});

test('Control: the options can be an instance, with its callbacks in the class', () => {
  class Request {
    constructor(url) { this.url = url; this.seen = []; }
    onSuccess(body) { this.seen.push(body); }
    onProgress(loaded) { this.seen.push(loaded); }
  }
  const request = new Request('/x');
  _http(request);
  FakeXHR.last.onprogress({ lengthComputable: true, loaded: 1, total: 2 });
  answer(FakeXHR.last, { responseText: 'ok' });
  assert.deepEqual(request.seen, [1, 'ok']);
});

test('X-HTT-2: "patch" is sent in upper case, as the browser does with the other methods', () => {
  for (const [method, sent] of [['patch', 'PATCH'], ['Patch', 'PATCH'], ['PATCH', 'PATCH'], ['post', 'post'], ['purge', 'purge'], [undefined, 'GET']]) {
    _http({ url: '/x', method });
    assert.equal(FakeXHR.last.method, sent);
  }
});

test('X-HTT-3: a "timeout" that is not valid is warned, and a decimal is rounded up', () => {
  const warnings = [], warn = console.warn;
  console.warn = (text) => { warnings.push(text); };
  try {
    for (const [timeout, expected] of [[100, 100], ['100', 100], [0.5, 1], [99.2, 100], [0, undefined], [undefined, undefined], [null, undefined], [false, undefined], ['', undefined]]) {
      _http({ url: '/x', timeout });
      assert.equal(FakeXHR.last.timeout, expected, String(timeout));
    }
    assert.deepEqual(warnings, []);
    for (const timeout of ['100ms', -20, NaN, {}, Symbol('x'), Object.create(null)]) {
      assert.equal(typeof _http({ url: '/x', timeout }).then, 'function');
      assert.equal(FakeXHR.last.timeout, undefined);
    }
  }
  finally { console.warn = warn; }
  assert.deepEqual(warnings.map((text) => /Invalid timeout "(.*?)"/.exec(text)[1]), ['100ms', '-20', '[object Object]', 'Symbol(x)', 'object']);
});

test('X-HTT-4: the XHR aborted in onReadyStateChange, when the response is complete, is a canceled request', async () => {
  const calls = [];
  const control = _http({
    url: '/x',
    onReadyStateChange(state, status, xhr) { if (state === 4) { xhr.abort(); } },
    onAbort() { calls.push('abort'); }
  });
  const xhr = FakeXHR.last;
  // As the browser does then: back to 0, without the "abort" event
  xhr.abort = () => { Object.assign(xhr, { readyState: 0, status: 0, responseText: '' }); };
  answer(xhr, { responseText: 'ok' });
  // Without an outcome, waiting for the promise itself would never end
  const outcome = await Promise.race([control.then(() => 'resolved', (e) => e.type + ': ' + e.message), nextTask().then(() => 'pending')]);
  assert.equal(outcome, 'abort: Request aborted: /x');
  assert.deepEqual(calls, ['abort']);
});

test('REP-3: a request that takes too long calls onTimeout, or onError if there is none', async () => {
  const calls = [];
  const control = _http({ url: '/slow', timeout: 50, onTimeout: (xhr) => { calls.push(['timeout', xhr]); }, onError: () => { calls.push(['error']); } });
  const xhr = FakeXHR.last;
  assert.equal(xhr.timeout, 50);
  xhr.ontimeout();
  xhr.ontimeout();
  assert.deepEqual(calls, [['timeout', xhr]]);
  await assert.rejects(control, (e) => e.type === 'timeout' && e.message === 'Request timed out (50ms): /slow');
  _http({ url: '/slow', timeout: 50, onError: (e) => { calls.push(['error', e.type]); } });
  FakeXHR.last.ontimeout();
  assert.deepEqual(calls[1], ['error', 'timeout']);
});

test('REP-3: the progress of the download and of the upload', () => {
  const calls = [];
  const Real = global.XMLHttpRequest;
  global.XMLHttpRequest = function () { FakeXHR.call(this); this.upload = {}; };
  global.XMLHttpRequest.prototype = FakeXHR.prototype;
  try {
    _http({ url: '/x', method: 'POST', data: 'text', onProgress: (...args) => { calls.push(['down', ...args]); }, onUploadProgress: (...args) => { calls.push(['up', ...args]); } });
    const xhr = FakeXHR.last;
    xhr.onprogress({ lengthComputable: true, loaded: 25, total: 100 });
    xhr.onprogress({ lengthComputable: false, loaded: 30, total: 0 });
    xhr.upload.onprogress({ lengthComputable: true, loaded: 1, total: 2 });
    xhr.upload.onprogress({ lengthComputable: false, loaded: 1, total: 0 });
    _http({ url: '/x' });
    assert.equal(FakeXHR.last.onprogress, undefined);
  }
  finally { global.XMLHttpRequest = Real; }
  assert.deepEqual(calls, [['down', 25, 100, 25], ['up', 1, 2, 50]]);
});

test('REP-3: a network failure is one error, with the event of the XHR or without it', async () => {
  for (const event of [true, false]) {
    const errors = [];
    const control = _http({ url: '/off', onError: (e) => { errors.push(e.type); } });
    const xhr = FakeXHR.last;
    xhr.readyState = 4;
    xhr.onreadystatechange();
    if (event) { xhr.onerror(); }
    await assert.rejects(control, (e) => e.type === 'network' && e.status === 0);
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(errors, ['network']);
  }
});

test('REP-3: finally() runs after a success and after an error, also where promises do not have it', async () => {
  const native = Promise.prototype.finally;
  for (const without of [false, true]) {
    if (without) { delete Promise.prototype.finally; }
    try {
      let ran = 0;
      const good = _http({ url: '/x' }).finally(() => { ran++; return 'ignored'; });
      Object.assign(FakeXHR.last, { readyState: 4, status: 200, responseText: 'ok' }).onreadystatechange();
      assert.equal((await good).data, 'ok');
      const bad = _http({ url: '/x' }).finally(() => { ran++; });
      Object.assign(FakeXHR.last, { readyState: 4, status: 500 }).onreadystatechange();
      await assert.rejects(bad, { type: 'http' });
      assert.equal(ran, 2);
    }
    finally { Object.defineProperty(Promise.prototype, 'finally', { value: native, writable: true, configurable: true }); }
  }
});
