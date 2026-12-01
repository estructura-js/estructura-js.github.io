// SQLite Frontend Worker: the value given to .set() for a column
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWorker } from './_sqlite-worker.mjs';

const { send } = await loadWorker();
await send({ db: 'set_tests' });
await send({ table: 'items' });
await send({ column: 'v' });

// Each message goes through structuredClone(), as with postMessage(): only values that a page can really send
const post = (message) => send(structuredClone(message));
const reset = async () => {
  await send({ sql: "DELETE FROM items; DELETE FROM sqlite_sequence WHERE name = 'items'" });
  for (const v of ['a', 'b', 'c']) {
    await send({ row: { v } });
  }
};
const values = async () => (await send({ sql: 'SELECT v FROM items ORDER BY _auto_id' })).sql.result.map((row) => row.v);

test('N-19: a value that is an object but not { set, query } is not read as that form', async () => {
  // Read as { set, query } these had no "set": the UPDATE wrote NULL in every row
  // Now they are the value itself, which SQLite cannot store: the bind error is reported and no row changes
  for (const value of [new Date(0), [1, 2], new Map(), new RegExp('x')]) {
    const label = Object.prototype.toString.call(value);
    await reset();
    const response = (await post({ set: { v: value } })).set;
    assert.notEqual(response.v.result, 3, label);
    assert.match(String(response.error || response.v.error), /Unsupported bind/, label);
    assert.deepEqual(await values(), ['a', 'b', 'c'], label);
  }
});

test('N-19: binary data is stored as the value of the column', async () => {
  await reset();
  const response = (await post({ set: { v: { set: new Uint8Array([1, 2]), query: 2 } } })).set.v;
  assert.equal(response.error, undefined);
  assert.equal(response.result, 1);
  await reset();
  const direct = (await post({ set: { v: new Uint8Array([7]) } })).set.v;
  assert.equal(direct.error, undefined);
  const stored = await values();
  assert.equal(stored.length, 3);
  for (const value of stored) {
    assert.deepEqual(Array.from(value), [7]);
  }
});

test('Control: { set, query }, a direct value and { set } work as documented', async () => {
  await reset();
  assert.equal((await post({ set: { v: { set: 'z', query: 2 } } })).set.v.result, 1);
  assert.deepEqual(await values(), ['a', 'z', 'c']);
  assert.equal((await post({ set: { v: { set: 'y', query: { where: { v: 'a' } } } } })).set.v.result, 1);
  assert.deepEqual(await values(), ['y', 'z', 'c']);
  assert.equal((await post({ set: { v: 'all' } })).set.v.result, 3);
  assert.deepEqual(await values(), ['all', 'all', 'all']);
  assert.equal((await post({ set: { v: { set: 'x' } } })).set.v.result, 3);
  assert.deepEqual(await values(), ['x', 'x', 'x']);
  assert.equal((await post({ set: { v: null } })).set.v.result, 3);
  assert.deepEqual(await values(), [null, null, null]);
});
