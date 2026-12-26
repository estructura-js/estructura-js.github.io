// SQLite Frontend Worker: values that SQLite would store or compare as a different one, without any error
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWorker } from './_sqlite-worker.mjs';

const { send } = await loadWorker();
await send({ db: 'values_tests' });
await send({ table: 'items' });
await send({ column: { name: 'n', type: 'REAL' } });
await send({ column: 'v' });

const reset = async (list) => {
  await send({ sql: 'DELETE FROM items' });
  for (const n of list) { assert.equal((await send({ row: { n } })).error, undefined, String(n)); }
};
const stored = async () => (await send({ sql: 'SELECT n FROM items ORDER BY rowid' })).sql.result.map((row) => row.n);
const where = async (condition) => (await send({ get: { n: { where: { n: condition } } } })).get.n.result.map((row) => row.n);

test('T-SQL-6: a number from 2^63 on is stored and compared as it is', async () => {
  // Passed as a 64-bit integer, 1e19 was stored as -8446744073709551616, and 1e300 as 0
  const large = [2 ** 63, 1e19, -1e19, 6.02214076e23, 1e300, Number.MAX_VALUE, -Number.MAX_VALUE, Infinity];
  await reset(large);
  assert.deepEqual(await stored(), large);

  await reset([1, 2]);
  assert.equal((await send({ set: { n: { set: 1e25, query: { where: { n: 2 } } } } })).set.n.result, 1);
  assert.deepEqual(await stored(), [1, 1e25]);

  await reset([-5, 10, 20]);
  assert.deepEqual(await where({ '<=': Number.MAX_VALUE }), [-5, 10, 20]);
  assert.deepEqual(await where({ BETWEEN: [0, Number.MAX_VALUE] }), [10, 20]);
  assert.deepEqual(await where({ IN: [1e19, 10] }), [10]);
  // It deleted every row: SQLite received n > -8446744073709551616
  assert.equal((await send({ del: { n: { where: { n: { '>': 1e19 } } } } })).del.n.result, 0);
  assert.deepEqual(await stored(), [-5, 10, 20]);
});

test('Control: the other numbers are stored as integers or as REAL, like before', async () => {
  await send({ table: 'kinds' });
  await send({ column: { name: 'n', type: 'NUMERIC' } });
  for (const n of [0, 5, -7, 2 ** 31, 2 ** 53, -(2 ** 63), 9007199254740993n, 1.5, true]) { await send({ row: { n } }); }
  const rows = (await send({ sql: 'SELECT typeof(n) || CAST(n AS TEXT) AS n FROM kinds ORDER BY rowid' })).sql.result;
  assert.deepEqual(rows.map((row) => row.n), ['integer0', 'integer5', 'integer-7', 'integer2147483648', 'integer9007199254740992',
    'integer-9223372036854775808', 'integer9007199254740993', 'real1.5', 'integer1']);
  await send({ table: 'items' });
});

test('T-SQL-13: NaN is an error, not NULL', async () => {
  await reset([1, 2]);
  const text = 'Unsupported value (NaN); use null for NULL.';
  assert.equal((await send({ row: { n: NaN } })).error, text);
  assert.equal((await send({ set: { n: NaN } })).error, text);
  assert.equal((await send({ set: { n: { set: Number('12,5'), query: { where: { n: 1 } } } } })).set.n.error, text);
  assert.equal((await send({ del: { n: { where: { n: { IS: NaN } } } } })).del.n.error, text);
  assert.deepEqual(await stored(), [1, 2]);
  // null is NULL and, in a new row, undefined too: the column has no value
  await send({ row: { n: null } });
  await send({ row: { n: undefined, v: 'a' } });
  assert.deepEqual(await stored(), [1, 2, null, null]);
});

test('T-SQL-19: undefined inside the values of IN and BETWEEN is an error, like alone', async () => {
  await reset([1, 2]);
  for (const condition of [{ IN: [undefined, 1] }, { 'NOT IN': [1, undefined] }, { BETWEEN: [undefined, 2] }, { 'NOT BETWEEN': [1, undefined] }]) {
    const response = (await send({ get: { n: { where: { n: condition } } } })).get.n;
    assert.equal(response.result, undefined);
    assert.match(response.error, /^Undefined value \(n (NOT )?(IN|BETWEEN)\) in a "where" object; use null for NULL\.$/);
  }
  assert.deepEqual(await where({ IN: [null, 1] }), [1]);
});
