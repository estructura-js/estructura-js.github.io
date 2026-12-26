// SQLite Frontend Worker: "limit" in .get()
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWorker } from './_sqlite-worker.mjs';

const { send } = await loadWorker();
await send({ db: 'limit_tests' });
await send({ table: 'items' });
await send({ column: { name: 'n', type: 'INTEGER' } });
for (const n of [1, 2, 3, 4, 5]) {
  await send({ row: { n } });
}

const get = async (limit) => (await send({ get: { n: { limit } } })).get.n;
const count = (response) => (response.result || []).length;

test('H-11.4d: a limit that is not an integer from 0 up is an error on the key', async () => {
  const wrong = ['abc', -1, '-1', 1.5, '1.5', null, true, false, Infinity, NaN, '', ' ', [2], {}, Number.MAX_SAFE_INTEGER + 1];
  for (const limit of wrong) {
    const response = await get(limit);
    assert.equal(response.error, 'Wrong LIMIT (' + limit + ').', String(limit));
    assert.equal(response.result, undefined, String(limit));
  }
  // The other keys of the same call still run
  const response = await send({ get: { n: { limit: -1 }, '*': { limit: 2 } } });
  assert.equal(response.get.n.error, 'Wrong LIMIT (-1).');
  assert.equal(count(response.get['*']), 2);
});

test('T-SQL-19: a wrong limit is an error with count too', async () => {
  const counted = async (limit) => (await send({ get: { n: { count: true, limit } } })).get.n;
  for (const limit of ['abc', -1, null]) {
    const response = await counted(limit);
    assert.equal(response.error, 'Wrong LIMIT (' + limit + ').');
    assert.equal(response.result, undefined);
  }
  // A valid one has no effect: the count is one row
  assert.equal((await counted(2)).result, 5);
});

test('U-SQL-7: a "where" that ends with a comment does not take the limit into it', async () => {
  const response = (await send({ get: { n: { where: 'n > 1 -- all but the first', limit: 2 } } })).get.n;
  assert.equal(response.error, undefined);
  assert.deepEqual(response.result.map((row) => row.n), [2, 3]);
});

test('Control: valid limits and the queries without limit are unchanged', async () => {
  assert.equal(count(await get(0)), 0);
  assert.equal(count(await get(2)), 2);
  assert.equal(count(await get('3')), 3);
  assert.equal(count(await get(' 4 ')), 4);
  assert.equal(count(await get(10)), 5);
  assert.equal(count(await get(Number.MAX_SAFE_INTEGER)), 5);
  assert.equal(count((await send({ get: { n: { where: { n: { '>': 1 } }, limit: 2 } } })).get.n), 2);
  assert.equal(count((await send({ get: { n: { where: { n: { '>': 1 } } } } })).get.n), 4);
  assert.equal(count((await send({ get: { n: true } })).get.n), 5);
  // limit only applies in .get()
  const removal = (await send({ del: { n: { where: { n: 1 }, limit: 1 } } })).del.n;
  assert.equal(removal.error, 'LIMIT unsupported in this query.');
  assert.equal(count((await send({ get: { n: true } })).get.n), 5);
});
