'use strict';
// SQLite Frontend, the part of the page: its queue, the time limit and a Worker that cannot start. The Worker is a
// fake one; the real one is tested in sqlite-*.test.mjs and in tests/browser/sqlite-cases.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, EXT_ROOT } = require('./_load.js');

const CORE = fs.readFileSync(path.join(ROOT, 'estructura.umd.js'), 'utf8');
const SQLITE = fs.readFileSync(path.join(EXT_ROOT, 'extensions/sqlite.frontend/estructura.sqlite.frontend.js'), 'utf8');

// A promise that never settles would leave the test waiting: it fails after this time instead
const LIMIT = { timeout: 10000 };

function page() {
  const posted = [], errors = [];
  let worker;
  function Worker(url) { this.url = url; worker = this; }
  Worker.prototype.postMessage = function (message) {
    if (typeof message.row === 'object' && message.row.fails) { throw new Error('cannot be cloned'); }
    posted.push(message);
  };
  const context = vm.createContext({ Worker, setTimeout, clearTimeout, console: { log() {}, warn() {}, error: (...args) => { errors.push(args.map(String).join(' ')); } } });
  vm.runInContext(CORE, context);
  vm.runInContext(SQLITE, context);
  return { sqlite: vm.runInContext('_sqlite_frontend', context), posted, errors, worker, answer: (data) => worker.onmessage({ data }) };
}

test('the requests wait until the Worker is ready, and are sent in their order', LIMIT, async () => {
  const { sqlite, posted, answer } = page();
  const first = sqlite('one').db();
  sqlite({ a: 1 }).row(() => {});
  assert.deepEqual(posted, []);
  answer({ sqlite: true });
  assert.deepEqual(posted.map((message) => Object.keys(message)[0]), ['db', 'row']);
  answer({ id: posted[0].id, db: { name: 'one' } });
  assert.equal((await first).db.name, 'one');
  assert.equal(sqlite('').sql(), undefined, 'an empty String sends nothing');
  assert.equal(posted.length, 2);
});

test('REP-3: a Worker that cannot be loaded, or SQLite without WebAssembly, fails every request', LIMIT, async () => {
  for (const fail of [(p) => p.worker.onerror({ message: 'not found' }), (p) => p.answer({ error: 'no WebAssembly' })]) {
    const p = page();
    let response;
    const promise = p.sqlite('one').db();
    p.sqlite('one').db((data) => { response = data; });
    fail(p);
    const text = /not found|no WebAssembly/;
    await assert.rejects(promise, text);
    assert.match(response.error, text);
    await assert.rejects(p.sqlite({ a: 1 }).row(), text, 'the later ones too');
    assert.deepEqual(p.posted, []);
    // If the Worker is ready after all, it does not run what the page has already taken as failed
    p.answer({ sqlite: true });
    const row = p.sqlite({ b: 1 }).row();
    assert.deepEqual(p.posted.map((message) => Object.keys(message.row)), [['b']]);
    p.answer({ id: p.posted[0].id, row: { id: 1 } });
    assert.equal((await row).row.id, 1);
  }
});

test('REP-3: the time limit rejects the promise; a late response goes to unhandledResponse', LIMIT, async () => {
  const { sqlite, posted, answer } = page();
  answer({ sqlite: true });
  const late = [];
  sqlite.unhandledResponse = (data) => { late.push(data.id); };
  await assert.rejects(sqlite({ '*': true }).get(null, 5), { message: 'SQLite request timeout.' });
  answer({ id: posted[0].id, get: {} });
  assert.deepEqual(late, [posted[0].id]);
  const inTime = sqlite({ '*': true }).get(null, 1000);
  answer({ id: posted[1].id, get: { '*': { result: [] } } });
  assert.deepEqual((await inTime).get['*'].result, []);
});

test('X-SQL-8: a time limit that setTimeout() does not admit is the longest one', LIMIT, async () => {
  const { sqlite, posted, answer } = page();
  answer({ sqlite: true });
  const results = [Infinity, 2 ** 31, 1e12].map((limit) => sqlite({ '*': true }).get(null, limit));
  const called = new Promise((resolve) => { sqlite({ '*': true }).get(resolve, 2 ** 31); });
  await new Promise((resolve) => { setTimeout(resolve, 50); });
  posted.forEach(({ id }) => { answer({ id, get: { '*': { result: [id] } } }); });
  assert.deepEqual((await Promise.all(results.concat(called))).map((res) => res.get['*'].result), posted.map(({ id }) => [id]));
});

test('SQL-3: a request that cannot be cloned fails alone; an error of a started Worker is only reported', LIMIT, async () => {
  const { sqlite, posted, errors, worker, answer } = page();
  answer({ sqlite: true });
  await assert.rejects(sqlite({ fails: true }).row(), /could not be sent to the SQLite worker: cannot be cloned/);
  const next = sqlite({ a: 1 }).row();
  worker.onerror({ message: 'late error' });
  assert.match(errors[0], /worker error: late error/);
  answer({ id: posted[0].id, row: { id: 1 } });
  assert.equal((await next).row.id, 1);
});

// Lets the pending microtasks and timers of the page run
const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });
const firstKey = (message) => Object.keys(message.column || message.row)[0];

test('SQL-3, R-SQL-6: while the Worker starts, a request that cannot be cloned fails alone and after the queue is sent', LIMIT, async () => {
  const { sqlite, posted, answer } = page();
  let failure;
  sqlite({ name: 'v' }).column(() => {});
  sqlite({ fails: true }).row((data) => { failure = data; sqlite({ d: 1 }).row(() => {}); });
  sqlite({ b: 1 }).row(() => {});
  const last = sqlite({ c: 1 }).row();
  answer({ sqlite: true });

  // The rest of the queue was sent, and the callback has not run yet: what it sends does not get ahead
  assert.equal(failure, undefined);
  assert.deepEqual(posted.map(firstKey), ['name', 'b', 'c']);
  await tick();
  assert.match(failure.error, /could not be sent to the SQLite worker: cannot be cloned/);
  assert.deepEqual(posted.map(firstKey), ['name', 'b', 'c', 'd']);
  answer({ id: posted[2].id, row: { id: 3 } });
  assert.equal((await last).row.id, 3);
});

test('R-SQL-6: a callback never runs before its method returns', LIMIT, async () => {
  const started = page();
  started.answer({ sqlite: true });
  const failed = page();
  failed.answer({ error: 'no WebAssembly' });
  for (const [p, text] of [[started, /cannot be cloned/], [failed, /no WebAssembly/]]) {
    let returned = false, ranAfterReturn, response;
    p.sqlite({ fails: true }).row((data) => { ranAfterReturn = returned; response = data; });
    returned = true;
    assert.equal(response, undefined);
    await tick();
    assert.equal(ranAfterReturn, true);
    assert.match(response.error, text);
  }
  // A callback that throws is reported, and the page keeps working
  started.sqlite({ fails: true }).row(() => { throw new Error('in the callback'); });
  await tick();
  assert.match(started.errors[0], /callback error: Error: in the callback/);
});

test('R-SQL-1: each request tells the Worker which response was the last one received', LIMIT, async () => {
  const { sqlite, posted, answer } = page();
  answer({ sqlite: true });
  // Written one after another, without waiting: the three are sent before any response arrives
  const table = sqlite('sqlite_logs').table();
  sqlite({ v: 1 }).row(() => {});
  let inCallback;
  sqlite({ v: 2 }).row(() => { sqlite({ v: 3 }).row(() => {}); inCallback = posted[posted.length - 1]; });
  assert.deepEqual(posted.map((message) => message.seen), [-1, -1, -1]);

  answer({ id: posted[0].id, error: 'reserved', table: { error: 'reserved' } });
  await assert.rejects(table, /reserved/);
  // Sent once the error is known, from the code that waited for the promise or from a callback
  sqlite({ v: 4 }).row(() => {});
  assert.equal(posted[3].seen, posted[0].id);
  answer({ id: posted[2].id, row: { id: 2 } });
  assert.equal(inCallback.seen, posted[2].id);
  // A late response with a lower id does not move it back
  answer({ id: posted[1].id, row: { id: 1 } });
  sqlite({ v: 5 }).row(() => {});
  assert.equal(posted[posted.length - 1].seen, posted[2].id);
});

test('R-SQL-7: a load that fails because the Worker cannot be created is not recorded as done', LIMIT, () => {
  let blocked = true;
  const warnings = [];
  function Worker() { if (blocked) { throw new Error('blocked by the policy'); } }
  Worker.prototype.postMessage = function () {};
  const context = vm.createContext({ Worker, setTimeout, clearTimeout, console: { log() {}, error() {}, warn: (...args) => { warnings.push(args.map(String).join(' ')); } } });
  vm.runInContext(CORE, context);
  assert.throws(() => vm.runInContext(SQLITE, context), /blocked by the policy/);

  // Loaded again once it can work: it is a complete load, not "already loaded" with an instance without methods
  blocked = false;
  vm.runInContext(SQLITE, context);
  assert.equal(vm.runInContext('typeof _sqlite_frontend("SELECT 1").sql', context), 'function');
  assert.deepEqual(warnings, []);
  vm.runInContext(SQLITE, context);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /already loaded/);
});
