// SQLite Frontend Worker: the value that selects the rows in .get(), .set() (query) and .del(): numeric IDs,
// BigInt IDs, true, falsy values and criteria objects
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWorker } from './_sqlite-worker.mjs';

const { send } = await loadWorker();
await send({ db: 'ids_tests' });
await send({ table: 'items' });
await send({ column: 'v' });

// Each message goes through structuredClone(), as with postMessage(): only values that a page can really send
const post = (message) => send(structuredClone(message));
// Three rows with the IDs 1, 2 and 3
const reset = async () => {
  await send({ sql: "DELETE FROM items; DELETE FROM sqlite_sequence WHERE name = 'items'" });
  for (const v of ['a', 'b', 'c']) {
    await send({ row: { v } });
  }
};
const values = async () => (await send({ sql: 'SELECT v FROM items ORDER BY _auto_id' })).sql.result.map((row) => row.v);
const selectors = async (value) => [
  (await post({ get: { v: value } })).get.v,
  (await post({ set: { v: { set: 'z', query: value } } })).set.v,
  (await post({ del: { v: value } })).del.v
];

test('N-18: a BigInt ID selects the same row as the number', async () => {
  await reset();
  assert.deepEqual((await post({ get: { v: 2n } })).get.v.result.map((row) => row.v), ['b']);
  assert.equal((await post({ set: { v: { set: 'z', query: 3n } } })).set.v.result, 1);
  assert.equal((await post({ del: { v: 1n } })).del.v.result, 1);
  assert.deepEqual(await values(), ['b', 'z']);

  // The largest ID is valid too
  const last = (await post({ get: { v: BigInt(Number.MAX_SAFE_INTEGER) } })).get.v;
  assert.equal(last.error, undefined);
  assert.deepEqual(last.result, []);
});

test('N-18: a BigInt that is not a valid ID leaves Wrong ID, and 0n selects no row like 0', async () => {
  const tooLarge = BigInt(Number.MAX_SAFE_INTEGER) + 2n;
  for (const id of [-1n, tooLarge, 2n ** 64n]) {
    await reset();
    for (const response of await selectors(id)) {
      assert.equal(response.result, undefined, String(id));
      assert.equal(response.error, 'Wrong ID (' + id + ').');
    }
    assert.deepEqual(await values(), ['a', 'b', 'c'], String(id));
  }
  assert.equal(String(tooLarge), '9007199254740993');

  await reset();
  for (const response of await selectors(0n)) {
    assert.equal(response.error, undefined);
    assert.deepEqual(response.result, []);
  }
  assert.deepEqual(await values(), ['a', 'b', 'c']);
});

test('N-18: other objects that postMessage can send are not criteria objects and select no row', async () => {
  // The first ones have elements: before, .get() read every row with them
  const others = [
    [2], [1, 2], new Uint8Array([1]), new Float64Array([2]), new String('ab'), [], new ArrayBuffer(8),
    new DataView(new ArrayBuffer(2)), new Number(1), new Boolean(true), Object(1n), new Date(0), /x/, new Map([[1, 2]]),
    new Set([1]), new Error('x'), new Blob(['x'])
  ];
  for (const value of others) {
    const label = Object.prototype.toString.call(value);
    await reset();
    for (const response of await selectors(value)) {
      assert.equal(response.result, undefined, label);
      assert.match(String(response.error), /^Wrong ID \(/, label);
    }
    assert.deepEqual(await values(), ['a', 'b', 'c'], label);
  }
});

test('Control: true, numeric IDs, falsy values and criteria objects keep working', async () => {
  await reset();
  assert.equal((await post({ get: { v: true } })).get.v.result.length, 3);
  assert.deepEqual((await post({ get: { v: 2 } })).get.v.result.map((row) => row.v), ['b']);
  assert.deepEqual((await post({ get: { v: '3' } })).get.v.result.map((row) => row.v), ['c']);
  for (const value of [0, false, null, '', NaN]) {
    assert.deepEqual((await post({ get: { v: value } })).get.v.result, [], String(value));
  }
  for (const [value, message] of [[0.5, 'Wrong ID (0.5).'], [-1, 'Wrong ID (-1).'], ['abc', 'Wrong ID (NaN).'], [Infinity, 'Wrong ID (Infinity).']]) {
    assert.equal((await post({ get: { v: value } })).get.v.error, message);
  }
  assert.deepEqual((await post({ get: { v: { where: { v: 'c' } } } })).get.v.result.map((row) => row.v), ['c']);
  assert.equal((await post({ get: { v: { limit: 2 } } })).get.v.result.length, 2);
  assert.equal((await post({ get: { v: { count: true } } })).get.v.result, 3);
  assert.equal((await post({ get: { v: {} } })).get.v.error, 'Empty criteria object; nothing was executed.');

  assert.equal((await post({ set: { v: { set: 'z', query: { where: { v: 'a' } } } } })).set.v.result, 1);
  assert.equal((await post({ set: { v: { set: 'y', query: 0 } } })).set.v.result.length, 0);
  assert.equal((await post({ set: { v: { set: 'y', query: true } } })).set.v.result, 3);
  assert.deepEqual(await values(), ['y', 'y', 'y']);
  assert.equal((await post({ del: { v: { where: { v: 'nothing' } } } })).del.v.result, 0);
  assert.equal((await post({ del: { v: true } })).del.v.result, 3);
  assert.deepEqual(await values(), []);
});
