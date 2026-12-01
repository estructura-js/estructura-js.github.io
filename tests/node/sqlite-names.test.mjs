// SQLite Frontend Worker: .close(), names left empty or repeated after sanitizing, and names that
// Object.prototype also has ("constructor", "__proto__"...)
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWorker } from './_sqlite-worker.mjs';

const { send } = await loadWorker();
const rowCount = async (table) => Number((await send({ sql: 'SELECT count(*) AS c FROM "' + table + '"' })).sql.result[0].c);
// Rows arrive as objects without prototype: they are copied to compare them with object literals
const plain = (response) => (response.result || []).map((row) => ({ ...row }));

test('H-11.3a: .close() opens no database, so it cannot reopen the active one', async () => {
  await send({ db: 'first.db' });
  const closed = await send({ close: 'first.db' });
  assert.equal(closed.close.name, 'first.db');

  // The active database was already closed: nothing to close, and nothing reopened
  const again = await send({ close: 'first.db' });
  assert.equal(again.error, undefined);
  assert.equal(again.close.name, undefined);
  assert.equal(again.db, undefined);
  assert.equal(again.opfs, undefined);

  // A database that was never opened: the active one is not reopened either
  const never = await send({ close: 'never_opened.db' });
  assert.equal(never.close.name, undefined);
  assert.equal(never.db, undefined);
  assert.equal((await send({ close: 'first.db' })).close.name, undefined);
});

test('Control: closing the active database keeps it selected, and the next operation opens it again', async () => {
  await send({ db: 'kept.db' });
  await send({ table: 'notes' });
  await send({ column: 'text' });
  await send({ row: { text: 'kept' } });
  assert.equal((await send({ close: 'kept.db' })).close.name, 'kept.db');

  const read = await send({ get: { text: true } });
  assert.equal(read.db.name, 'kept.db');
  assert.deepEqual(plain(read.get.text), [{ text: 'kept' }]);
  assert.equal((await send({ close: 'kept.db' })).close.name, 'kept.db');
});

test('H-11.3b: .close() with a name left empty after sanitizing is an error', async () => {
  await send({ db: '_default_db' });
  await send({ db: 'other.db' });

  const response = await send({ close: '---' });
  assert.equal(response.error, 'Invalid DB name.');
  assert.equal(response.close.error, 'Invalid DB name.');
  assert.equal(response.close.name, undefined);
  // _default_db was not closed by accident
  assert.equal((await send({ close: '_default_db' })).close.name, '_default_db');
});

test('H-11.3b: .row() keys left empty or repeated after sanitizing are an error', async () => {
  await send({ db: 'rows.db' });
  await send({ table: 'people' });
  await send({ column: 'ab' });
  // .column() keeps its documented default name: '---' is _default_column
  assert.equal((await send({ column: '---' })).column.name, '_default_column');

  const cases = [
    [{ '---': 1 }, 'Invalid column name (---).'],
    [{ ab: 1, '!!': 2 }, 'Invalid column name (!!).'],
    [{ 'a-b': 1, ab: 2 }, 'Duplicate column (ab).'],
    [{ ab: 1, AB: 2 }, 'Duplicate column (AB).']
  ];
  for (const [row, message] of cases) {
    const response = await send({ row });
    assert.equal(response.error, message, JSON.stringify(row));
    assert.equal(response.row.error, message, JSON.stringify(row));
    assert.equal(response.row.id, undefined, JSON.stringify(row));
  }
  assert.equal(await rowCount('people'), 0);
});

test('Control: names that keep valid characters after sanitizing still work', async () => {
  await send({ db: 'rows.db' });
  await send({ table: 'people' });
  await send({ column: 'ab' });
  await send({ column: '---' });
  const response = await send({ row: { 'a-b': 'x', _default_column: 'y' } });
  assert.equal(response.error, undefined);
  const read = (await send({ get: { 'ab, _default_column': response.row.id } })).get['ab, _default_column'];
  assert.deepEqual(plain(read), [{ ab: 'x', _default_column: 'y' }]);

  // .close() sanitizes like .db(), and .db() keeps its documented default name
  assert.equal((await send({ db: 'my-db.db' })).db.name, 'mydb.db');
  assert.equal((await send({ close: 'my-db.db' })).close.name, 'mydb.db');
  assert.equal((await send({ db: '---' })).db.name, '_default_db');
  assert.equal((await send({ table: '---' })).table.name, '_default_table');
});

test('H-11.4a: names that Object.prototype also has work like any other name', async () => {
  for (const name of ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty']) {
    const opened = await send({ db: name });
    assert.equal(opened.error, undefined, name);
    assert.equal(opened.db.name, name);

    const table = await send({ table: name });
    assert.equal(table.error, undefined, name);
    const column = await send({ column: { name, type: 'INTEGER' } });
    assert.equal(column.error, undefined, name);
    const row = await send({ row: { [name]: 7 } });
    assert.equal(row.error, undefined, name);
    assert.deepEqual(plain((await send({ get: { [name]: true } })).get[name]), [{ [name]: 7 }], name);
    assert.equal(await rowCount(name), 1, name);
  }

  // Databases with those names are found when they are open, and only then
  assert.equal((await send({ close: 'valueOf' })).close.name, 'valueOf');
  const notOpen = (await send({ close: 'isPrototypeOf' })).close;
  assert.equal(notOpen.name, undefined);
  assert.equal(notOpen.close, undefined);
  const saved = await send({ save: 'isPrototypeOf' });
  assert.equal(saved.error, undefined);
  assert.equal(saved.save.name, 'isPrototypeOf');
});
