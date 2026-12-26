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

test('SQL-2: a misplaced or misspelled key in { set, query }, or no value, changes no row', async () => {
  const one = { v: 'a' };
  const cases = [
    [{ set: 'X', where: one }, /Unknown key \(where\)/],
    [{ set: 'X', qurey: { where: one } }, /Unknown key \(qurey\)/],
    [{ value: 'X' }, /Unknown key \(value\)/],
    [{}, /Missing "set"/],
    [{ set: undefined }, /Missing "set"/],
    // R-SQL-4: a variable that was never assigned, given as the value itself
    [undefined, /Undefined value \("v"\); use null to write NULL/]
  ];
  for (const [value, message] of cases) {
    await reset();
    const response = (await post({ set: { v: value } })).set.v;
    assert.match(String(response.error), message);
    assert.equal(response.result, undefined, String(message));
    assert.deepEqual(await values(), ['a', 'b', 'c'], String(message));
  }
});

test('T-SQL-9, T-SQL-19: a key with an invalid column name changes no row, and says so', async () => {
  // "ñ" has no valid character: only "v" was written, or the message was an error of SQLite ("incomplete input")
  for (const key of ['v, ñ', '名前,v']) {
    await reset();
    const response = (await post({ set: { [key]: 'x' } })).set[key];
    assert.equal(response.error, 'Invalid column name in (' + key + '); UPDATE was not executed.');
    assert.equal(response.result, undefined);
    assert.deepEqual(await values(), ['a', 'b', 'c']);
  }
  for (const key of ['', ' ', 'ñ', ',']) {
    const text = 'Columns (' + key + ') results in an empty string.';
    assert.equal((await post({ set: { [key]: 'x' } })).set[key].error, text);
    assert.equal((await post({ get: { [key]: true } })).get[key].error, text);
    assert.equal((await post({ del: { [key]: true } })).del[key].error, text);
    assert.deepEqual(await values(), ['a', 'b', 'c']);
  }
  // A comma at the end is not a column
  assert.equal((await post({ set: { 'v, ': 'x' } })).set['v, '].result, 3);
});

test('Control: { set, query } with its filter changes only the rows of the filter', async () => {
  await reset();
  assert.equal((await post({ set: { v: { set: 'X', query: { where: { v: 'a' } } } } })).set.v.result, 1);
  assert.deepEqual(await values(), ['X', 'b', 'c']);
  assert.equal((await post({ set: { v: { set: null, query: 2 } } })).set.v.result, 1);
  assert.deepEqual(await values(), ['X', null, 'c']);
});
