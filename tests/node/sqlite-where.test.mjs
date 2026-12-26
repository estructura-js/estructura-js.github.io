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

// SQL-7 and R-SQL-3 run on their own table, and make "users" active again at the end
const people = (message) => send(Object.assign({ table: 'people' }, message));
const peopleOf = async (where) => (await people({ get: { name: { where } } })).get.name;
const names = (response) => (response.result || []).map((row) => row.name).sort();

test('SQL-7: undefined in a "where" object is an error, not NULL', async () => {
  try {
    await people({ column: 'name' });
    await people({ sql: 'DELETE FROM people' });
    for (const name of ['ann', 'bo', null]) {
      await people({ row: { name } });
    }
    let unassigned;
    assert.match(String((await peopleOf({ name: unassigned })).error), /Undefined value \(name\) in a "where" object/);
    assert.match(String((await peopleOf({ name: { '!=': unassigned } })).error), /Undefined value \(name !=\) in a "where" object/);
    const removal = (await people({ del: { name: { where: { name: unassigned } } } })).del.name;
    assert.match(String(removal.error), /Undefined value \(name\)/);
    assert.equal(removal.result, undefined);
    // null is still the way to ask for NULL
    assert.equal((await peopleOf({ name: null })).result.length, 1);
    assert.deepEqual(names(await peopleOf({ name: { 'IS NOT': null } })), ['ann', 'bo']);
  }
  finally {
    await send({ table: 'users' });
  }
});

test('R-SQL-3: null in IN and NOT IN is the value NULL, which selects no row', async () => {
  try {
    assert.deepEqual(names(await peopleOf({ name: { 'NOT IN': null } })), []);
    assert.deepEqual(names(await peopleOf({ name: { in: null } })), []);
    const removal = (await people({ del: { name: { where: { name: { 'NOT IN': null } } } } })).del.name;
    assert.equal(removal.error, undefined);
    assert.equal(removal.result, 0);
    assert.equal((await people({ get: { '*': { count: true } } })).get['*'].result, 3);
    // An empty array is the documented empty list
    assert.deepEqual(names(await peopleOf({ name: { IN: [] } })), []);
    assert.equal((await peopleOf({ name: { 'NOT IN': [] } })).result.length, 3);
    assert.deepEqual(names(await peopleOf({ name: { IN: 'ann' } })), ['ann']);
    assert.deepEqual(names(await peopleOf({ name: { 'NOT IN': ['ann'] } })), ['bo']);
  }
  finally {
    await send({ table: 'users' });
  }
});

test('T-SQL-9: .set() and .del() do not run without one of the conditions of their "where"', async () => {
  // What could not be a condition was left out, and the query ran with the rest: over more rows than the ones requested
  const ignored = [
    [{ name: 'ann', score: { '=>': 5 } }, 'score =>'],
    [{ name: 'ann', score: { '>=': 5, '=<': 9 } }, 'score =<'],
    [{ name: 'ann', score: {} }, 'score'],
    [{ name: 'ann', score: { '': 5 } }, 'score '],
    [{ name: 'ann', 'año-ñ': 5, 'ñ': 5 }, 'ñ'],
    [{ name: 'ann', or: { score: 5 } }, 'or'],
    [{ name: 'ann', '': 5 }, "''"]
  ];
  const score = (message) => send(Object.assign({ table: 'conditions' }, message));
  const all = async () => (await score({ get: { 'name, score': true } })).get['name, score'].result.map((row) => row.name + row.score);
  try {
    await score({ column: 'name' });
    await score({ column: { name: 'score', type: 'INTEGER' } });
    await score({ column: 'ao' });
    for (const row of [{ name: 'ann', score: 1, ao: '5' }, { name: 'ann', score: 5, ao: '5' }, { name: 'bo', score: 5, ao: '5' }]) { await score({ row }); }

    for (const [where, text] of ignored) {
      const removal = (await score({ del: { name: { where } } })).del.name;
      assert.equal(removal.error, 'Condition ignored in "where" (' + text + '); DELETE was not executed.');
      assert.equal(removal.result, undefined);
      const change = (await score({ set: { name: { set: 'x', query: { where } } } })).set.name;
      assert.equal(change.error, 'Condition ignored in "where" (' + text + '); UPDATE was not executed.');
      assert.equal(change.result, undefined);
      assert.deepEqual(await all(), ['ann1', 'ann5', 'bo5']);
      // In .get() what cannot be a condition does not filter, as documented
      assert.equal((await score({ get: { name: { where } } })).get.name.error, undefined);
    }

    // With all its conditions, it runs
    assert.equal((await score({ del: { name: { where: { name: 'ann', score: { '>=': 5, '<=': 9 } } } } })).del.name.result, 1);
    assert.deepEqual(await all(), ['ann1', 'bo5']);
  }
  finally {
    await send({ table: 'users' });
  }
});

test('SQL-7: COUNT takes one column, and "*" can go with other columns', async () => {
  try {
    const twoColumns = (await people({ get: { 'name, _auto_id': { count: true } } })).get['name, _auto_id'];
    assert.match(String(twoColumns.error), /COUNT accepts only one column or "\*"/);
    assert.equal((await people({ get: { name: { count: true } } })).get.name.result, 2);
    const distinctAll = (await people({ get: { '*': { count: true, distinct: true } } })).get['*'];
    assert.match(String(distinctAll.error), /requires a column instead of "\*"/);
    // "*" used to be dropped, and only "name" was returned
    const row = (await people({ get: { '*, name': 1 } })).get['*, name'].result[0];
    assert.deepEqual(Object.keys(row).sort(), ['_auto_id', 'name']);
    // In an UPDATE or a DELETE, "*" is not a column
    assert.match(String((await people({ del: { '*, name': true } })).del['*, name'].error), /Unsupported columns \(\*\) for DELETE/);
    assert.equal((await people({ get: { '*': { count: true } } })).get['*'].result, 3);
  }
  finally {
    await send({ table: 'users' });
  }
});
