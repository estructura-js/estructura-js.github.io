// SQLite Frontend Worker: conditions written as a "where" object
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWorker } from './_sqlite-worker.mjs';

const { send } = await loadWorker();
await send({ db: 'where_tests' });
await send({ table: 'users' });
await send({ column: { name: 'user' } });
await send({ row: { user: 'alice' } });
await send({ row: { user: 'bob' } });
await send({ sql: "CREATE TABLE other(a, b); INSERT INTO other VALUES('top', 'secret')" });

const get = async (where) => (await send({ get: { user: { where } } })).get.user;
const users = (response) => (response.result || []).map((row) => row.user).sort();
const otherRows = async () => Number((await send({ sql: 'SELECT count(*) AS c FROM other' })).sql.result[0].c);

test('H-11.1a: operators that would insert raw SQL are rejected', async () => {
  for (const operator of ['OR', 'AND', ' or ', 'Not', 'EXISTS', 'NOT EXISTS', '~']) {
    const response = await get({ user: { [operator]: '1=1' } });
    assert.match(String(response.error), /Unsupported operator/, operator);
    assert.equal(response.result, undefined, operator);
  }
});

test('H-11.1a: a crafted condition cannot run other statements', async () => {
  await get({ user: { OR: '1=1); DELETE FROM other; --' } });
  assert.equal(await otherRows(), 1);
  const removal = (await send({ del: { user: { where: { user: { OR: '1=1); DROP TABLE other; --' } } } } })).del.user;
  assert.match(String(removal.error), /Unsupported operator/);
  assert.equal(await otherRows(), 1);
});

test('Control: parameterized conditions still work', async () => {
  assert.deepEqual(users(await get({ user: 'alice' })), ['alice']);
  assert.deepEqual(users(await get({ user: { IN: ['alice', 'bob'] } })), ['alice', 'bob']);
  assert.deepEqual(users(await get({ user: { LIKE: 'b%' } })), ['bob']);
  assert.deepEqual(users(await get({ user: { '!=': 'alice' } })), ['bob']);
  assert.deepEqual(users(await get('"user" = \'alice\' OR "user" = \'bob\'')), ['alice', 'bob']);
});

// BETWEEN runs on its own table: every message names it, and each test makes "users" active again at the end.
const scores = (message) => send(Object.assign({ table: 'scores' }, message));
const scoresOf = async (where) => (await scores({ get: { n: { where } } })).get.n;
const allScores = async () => numbers((await scores({ get: { n: true } })).get.n);
const numbers = (response) => (response.result || []).map((row) => row.n).sort((a, b) => a - b);
const resetScores = async () => {
  await scores({ column: { name: 'n', type: 'INTEGER' } });
  await send({ sql: 'DELETE FROM scores' });
  for (const n of [1, 2, 3, 4, 5]) {
    await scores({ row: { n } });
  }
};

test('H-11.1b: BETWEEN and NOT BETWEEN take [min, max] as two parameters', async () => {
  try {
    await resetScores();
    assert.deepEqual(numbers(await scoresOf({ n: { BETWEEN: [2, 4] } })), [2, 3, 4]);
    assert.deepEqual(numbers(await scoresOf({ n: { 'not between': [2, 4] } })), [1, 5]);
    assert.deepEqual(numbers(await scoresOf({ n: { BETWEEN: [2, 4], '!=': 3 } })), [2, 4]);
    assert.deepEqual(numbers(await scoresOf({ n: { ' Between ': ['4', '9'] } })), [4, 5]);
    assert.equal((await scores({ get: { n: { count: true, where: { n: { BETWEEN: [1, 3] } } } } })).get.n.result, 3);

    const updated = (await scores({ set: { n: { set: 0, query: { where: { n: { 'NOT BETWEEN': [2, 5] } } } } } })).set.n;
    assert.equal(updated.error, undefined);
    assert.equal(updated.result, 1);
    const removed = (await scores({ del: { n: { where: { n: { BETWEEN: [4, 5] } } } } })).del.n;
    assert.equal(removed.error, undefined);
    assert.equal(removed.result, 2);
    assert.deepEqual(await allScores(), [0, 2, 3]);
  }
  finally {
    await send({ table: 'users' });
  }
});

test('H-11.1b: BETWEEN without an array of two values leaves an error on the key', async () => {
  try {
    await resetScores();
    for (const operator of ['BETWEEN', 'NOT BETWEEN']) {
      for (const value of [3, '2, 4', [2], [1, 2, 3], [], null, { 0: 1, 1: 2 }]) {
        const response = await scoresOf({ n: { [operator]: value } });
        assert.equal(response.error, operator + ' requires an array of two values.', operator + ' ' + JSON.stringify(value));
        assert.equal(response.result, undefined);
      }
    }
    const removal = (await scores({ del: { n: { where: { n: { BETWEEN: 2 } } } } })).del.n;
    assert.equal(removal.error, 'BETWEEN requires an array of two values.');
    assert.deepEqual(await allScores(), [1, 2, 3, 4, 5]);
  }
  finally {
    await send({ table: 'users' });
  }
});

// N-21: a BigInt written directly as the value of a column, on its own table. Messages go through structuredClone(),
// as with postMessage(), which keeps a BigInt.
const owners = (message) => send(structuredClone(Object.assign({ table: 'owners' }, message)));
const ownerRows = (response) => (response.result || []).map((row) => row.owner + row.n).sort();
const allOwners = async () => ownerRows((await owners({ get: { 'owner, n': true } })).get['owner, n']);
const ownersWhere = async (where) => (await owners({ get: { 'owner, n': { where } } })).get['owner, n'];
const resetOwners = async () => {
  await owners({ column: { name: 'owner' } });
  await owners({ column: { name: 'n', type: 'INTEGER' } });
  await send({ sql: 'DELETE FROM owners' });
  for (const [owner, n] of [['ana', 1], ['ana', 2], ['bob', 2]]) {
    await owners({ row: { owner, n } });
  }
};

test('N-21: a BigInt in a "where" object is a condition, like the same number', async () => {
  try {
    await resetOwners();
    assert.deepEqual(ownerRows(await ownersWhere({ n: 2n })), ['ana2', 'bob2']);
    assert.deepEqual(ownerRows(await ownersWhere({ owner: 'ana', n: 2n })), ['ana2']);
    assert.deepEqual(ownerRows(await ownersWhere({ n: 0n })), []);
    assert.deepEqual(ownerRows(await ownersWhere({ n: -1n })), []);
    assert.equal((await owners({ get: { n: { count: true, where: { n: 1n } } } })).get.n.result, 1);
  }
  finally {
    await send({ table: 'users' });
  }
});

test('N-21: .set() and .del() with a BigInt in "where" only affect the rows that match it', async () => {
  try {
    await resetOwners();
    const updated = (await owners({ set: { n: { set: 3, query: { where: { owner: 'bob', n: 2n } } } } })).set.n;
    assert.equal(updated.error, undefined);
    assert.equal(updated.result, 1);
    const removed = (await owners({ del: { 'owner, n': { where: { owner: 'ana', n: 1n } } } })).del['owner, n'];
    assert.equal(removed.error, undefined);
    assert.equal(removed.result, 1);
    assert.deepEqual(await allOwners(), ['ana2', 'bob3']);
  }
  finally {
    await send({ table: 'users' });
  }
});

test('N-21: a BigInt outside the 64-bit range leaves an error on the key and changes nothing', async () => {
  try {
    await resetOwners();
    for (const n of [2n ** 63n, -(2n ** 63n) - 1n]) {
      const found = await ownersWhere({ owner: 'ana', n });
      assert.ok(found.error, String(n));
      assert.equal(found.result, undefined, String(n));
      const removed = (await owners({ del: { 'owner, n': { where: { owner: 'ana', n } } } })).del['owner, n'];
      assert.ok(removed.error, String(n));
    }
    assert.deepEqual(await allOwners(), ['ana1', 'ana2', 'bob2']);
  }
  finally {
    await send({ table: 'users' });
  }
});

test('Control: a BigInt inside an operator object was already a parameter', async () => {
  try {
    await resetOwners();
    assert.deepEqual(ownerRows(await ownersWhere({ n: { '=': 2n } })), ['ana2', 'bob2']);
    assert.deepEqual(ownerRows(await ownersWhere({ n: { IN: [1n, 5n] } })), ['ana1']);
  }
  finally {
    await send({ table: 'users' });
  }
});

