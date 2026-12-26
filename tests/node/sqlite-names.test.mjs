// SQLite Frontend Worker: .close(), names left empty or repeated after sanitizing, and names that
// Object.prototype also has ("constructor", "__proto__"...)
import test from 'node:test';
import assert from 'node:assert/strict';
import sqlite3InitModule from '../../extensions/sqlite.frontend/_dependencies/_sqlite/node.mjs';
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

// A small database, as the bytes that .open() receives
const databaseBytes = async () => {
  const sqlite3 = await sqlite3InitModule();
  const source = new sqlite3.oo1.DB(':memory:');
  source.exec("CREATE TABLE loaded(v TEXT); INSERT INTO loaded VALUES ('x')");
  const data = sqlite3.capi.sqlite3_js_db_export(source);
  source.close();
  return data;
};

test('SQL-1: .open() without a valid name is an error, and _default_db is not replaced', async () => {
  await send({ db: '_default_db' });
  await send({ table: 'kept' });
  await send({ column: 'v' });
  await send({ row: { v: 'important' } });
  const data = await databaseBytes();
  // R-SQL-9: '数据.db' would be stored as '.db', like any other file whose name has no valid character before its dot
  for (const name of [undefined, null, 7, '', '¿¡ñ!?', '---', '数据.db', ' .sqlite3', '数据.backup.db']) {
    const response = await send({ open: { name, data } });
    assert.equal(response.error, 'Invalid DB name.', String(name));
    assert.equal(response.open.error, 'Invalid DB name.', String(name));
    assert.equal(response.open.name, undefined, String(name));
  }
  const kept = await send({ db: '_default_db' });
  assert.equal(kept.db.name, '_default_db');
  assert.equal(await rowCount('kept'), 1);
});

test('Control: .open() keeps the valid characters of the name, and the loaded database is the active one', async () => {
  const data = await databaseBytes();
  for (const [name, stored] of [['loaded.db', 'loaded.db'], ['my-data.db', 'mydata.db'], ['.hidden.db', '.hidden.db'], ['año2026', 'ao2026']]) {
    const response = await send({ open: { name, data } });
    assert.equal(response.error, undefined, name);
    assert.equal(response.open.name, stored, name);
    assert.equal(await rowCount('loaded'), 1, name);
  }
});

test('SQL-5: .save() does not create the active table in the database it exports', async () => {
  const tables = async () => Number((await send({ sql: "SELECT count(*) AS c FROM sqlite_master WHERE name = 'dropped'" })).sql.result[0].c);
  await send({ db: 'export.db' });
  await send({ table: 'dropped' });
  await send({ sql: 'DROP TABLE dropped' });
  assert.equal(await tables(), 0);
  const saved = await send({ save: 'export.db' });
  assert.equal(saved.error, undefined);
  assert.equal(saved.table, undefined);
  assert.ok(saved.save.data.size > 0);
  assert.equal(await tables(), 0);
});

test('SQL-6: a table that cannot be selected does not replace the active one, nor block .save() and .db()', async () => {
  await send({ db: 'reserved.db' });
  await send({ table: 'users' });
  await send({ column: 'v' });
  await send({ row: { v: 'a' } });

  const failed = await send({ table: 'sqlite_logs' });
  assert.match(String(failed.error), /reserved/);
  assert.equal(failed.table.error, failed.error);
  assert.equal(failed.table.name, undefined);

  // Without "id" and "seen" (another client of the Worker), every request counts as sent after the error
  const read = await send({ get: { v: true } });
  assert.equal(read.table.name, 'users');
  assert.deepEqual(plain(read.get.v), [{ v: 'a' }]);
  assert.equal((await send({ save: 'reserved.db' })).error, undefined);
  const other = await send({ db: 'reserved2.db' });
  assert.equal(other.error, undefined);
  assert.equal(other.table.name, 'users');
});

test('R-SQL-1: what the page sent before it knew that .table() had failed does not run on the previous table', async () => {
  const usersIn = async (id, seen) => Number((await send({ id, seen, sql: "SELECT count(*) AS c FROM sqlite_master WHERE name = 'users'" })).sql.result[0].c);
  await send({ db: 'queued.db' });
  await send({ table: 'users' });
  await send({ column: 'v' });
  await send({ row: { v: 'a' } });

  // As the page does: "id" grows with each request, and "seen" is the id of the last response it had received.
  // These were all written one after another, without waiting: S('sqlite_logs').table(); S(...).column(); ...
  const failed = await send({ id: 10, seen: 9, table: 'sqlite_logs' });
  assert.match(String(failed.error), /reserved/);
  const blind = [
    await send({ id: 11, seen: 9, column: 'msg' }),
    await send({ id: 12, seen: 9, row: { v: 'x' } }),
    await send({ id: 13, seen: 9, get: { v: true } }),
    await send({ id: 14, seen: 9, set: { v: 'changed' } }),
    await send({ id: 15, seen: 9, del: { v: true } })
  ];
  for (const response of blind) {
    assert.match(String(response.error), /^Table "sqlite_logs" could not be selected \(.*reserved.*\); this request was sent before that error was received and was not executed\.$/);
    assert.equal(response.table.error, response.error);
    assert.equal(response.table.name, undefined);
  }

  // What does not use the table still works: raw SQL, .save(), and .db(), which does not create the previous table
  assert.equal((await send({ id: 16, seen: 9, sql: 'SELECT 1' })).error, undefined);
  assert.equal((await send({ id: 17, seen: 9, save: 'queued.db' })).error, undefined);
  const other = await send({ id: 18, seen: 9, db: 'queued2.db' });
  assert.equal(other.error, undefined);
  assert.equal(other.db.name, 'queued2.db');
  assert.equal(other.table, undefined);
  assert.equal(await usersIn(19, 9), 0);
  assert.match(String((await send({ id: 20, seen: 9, row: { v: 'y' } })).error), /could not be selected/);

  // Sent after the error was received: the previous table is the active one, untouched
  const back = await send({ id: 21, seen: 20, db: 'queued.db' });
  assert.equal(back.table.name, 'users');
  const rows = plain((await send({ id: 22, seen: 21, get: { '*': true } })).get['*']);
  assert.deepEqual(rows.map((row) => Object.keys(row).join()), ['_auto_id,v']);
  assert.equal(rows[0].v, 'a');

  // A later .table() is a new selection, also for what is sent right after it
  assert.match(String((await send({ id: 23, seen: 22, table: 'sqlite_logs' })).error), /reserved/);
  assert.equal((await send({ id: 24, seen: 22, table: 'logs' })).table.name, 'logs');
  const column = await send({ id: 25, seen: 22, column: 'msg' });
  assert.equal(column.error, undefined);
  assert.equal(column.table.name, 'logs');
});
