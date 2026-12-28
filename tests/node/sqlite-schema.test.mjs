// SQLite Frontend Worker: schema changes made with .sql(), column types, and tables without _auto_id
import test from 'node:test';
import assert from 'node:assert/strict';
import sqlite3InitModule from '../../extensions/sqlite.frontend/_dependencies/_sqlite/node.mjs';
import { loadWorker } from './_sqlite-worker.mjs';

const { send } = await loadWorker();
await send({ db: 'schema_tests' });

const columnsOf = async (table) => (await send({ sql: "SELECT name, type FROM pragma_table_info('" + table + "')" })).sql.result
  .map((column) => column.name + ' ' + column.type);
// Rows arrive as objects without prototype: they are copied to compare them with object literals
const plain = (response) => (response.result || []).map((row) => ({ ...row }));

test('H-11.4b: .table() and .column() create again a table dropped with .sql()', async () => {
  await send({ table: 'notes' });
  await send({ column: 'text' });
  await send({ row: { text: 'before' } });
  assert.equal((await send({ sql: 'DROP TABLE notes' })).error, undefined);

  assert.equal((await send({ table: 'notes' })).error, undefined);
  assert.equal((await send({ column: 'text' })).error, undefined);
  const row = await send({ row: { text: 'after' } });
  assert.equal(row.error, undefined);
  assert.deepEqual(plain((await send({ get: { text: true } })).get.text), [{ text: 'after' }]);
});

test('H-11.4b: .column() creates again a column dropped with .sql()', async () => {
  await send({ table: 'tags' });
  await send({ column: 'label' });
  assert.equal((await send({ sql: 'ALTER TABLE tags DROP COLUMN label' })).error, undefined);

  assert.equal((await send({ column: 'label' })).error, undefined);
  assert.equal((await send({ row: { label: 'x' } })).error, undefined);
  assert.deepEqual(await columnsOf('tags'), ['_auto_id INTEGER', 'label TEXT']);
});

test('H-11.4b: the cache is discarded even when .sql() fails after changing the schema', async () => {
  await send({ table: 'logs' });
  await send({ column: 'line' });
  const failed = await send({ sql: 'DROP TABLE logs; SELECT * FROM no_such_table' });
  assert.match(String(failed.error), /no such table: no_such_table/);

  await send({ table: 'logs' });
  await send({ column: 'line' });
  assert.equal((await send({ row: { line: 'x' } })).error, undefined);
});

test('H-11.4c: column types keep signs, decimal points and underscores', async () => {
  await send({ table: 'typed' });
  const types = [
    ['neg', 'INTEGER DEFAULT -1'],
    ['dec', 'REAL DEFAULT 1.5'],
    ['pos', 'integer default +2'],
    ['created', 'TEXT DEFAULT CURRENT_TIMESTAMP'],
    ['owner', 'INTEGER REFERENCES typed(_auto_id)']
  ];
  for (const [name, type] of types) {
    const column = await send({ column: { name, type } });
    assert.equal(column.error, undefined, type);
    assert.equal(column.column.type, type.toUpperCase());
  }

  const id = (await send({ row: { owner: null } })).row.id;
  const [row] = plain((await send({ get: { 'neg, dec, pos, created': id } })).get['neg, dec, pos, created']);
  assert.deepEqual({ neg: row.neg, dec: row.dec, pos: row.pos }, { neg: -1, dec: 1.5, pos: 2 });
  assert.match(row.created, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.ok((await columnsOf('typed')).includes('owner INTEGER'));
});

test('X-SQL-7: a text after DEFAULT keeps its case', async () => {
  await send({ table: 'defaults' });
  const types = [
    ['status', 'text default Pending', 'TEXT DEFAULT Pending'],
    ['code', 'TEXT NOT NULL DEFAULT aB_1 collate nocase', 'TEXT NOT NULL DEFAULT aB_1 COLLATE NOCASE'],
    ['active', 'integer default true', 'INTEGER DEFAULT true'],
    ['empty', 'text default null', 'TEXT DEFAULT null']
  ];
  for (const [name, type, expected] of types) {
    const column = await send({ column: { name, type } });
    assert.deepEqual([column.error, column.column.type], [undefined, expected]);
  }
  await send({ column: 'line' });
  await send({ row: { line: 'x' } });
  const [row] = plain((await send({ get: { '*': true } })).get['*']);
  assert.deepEqual([row.status, row.code, row.active, row.empty], ['Pending', 'aB_1', 1, null]);
  assert.equal(plain((await send({ get: { line: { where: { status: 'Pending' } } } })).get.line).length, 1);
});

test('H-11.4c: other characters in the type are an error, and "--" does not start a comment', async () => {
  await send({ table: 'typed_errors' });
  const unsupported = ["TEXT DEFAULT 'x'", 'TEXT DEFAULT "x"', 'INTEGER; DROP TABLE typed', 'INTEGER CHECK (bad > 0)', 'INTEGER /* x */', 'TEXT COLLATE `x`'];
  for (const type of unsupported) {
    const response = await send({ column: { name: 'bad', type } });
    assert.equal(response.column.error, 'Unsupported characters in column type (' + type + ').', type);
    assert.equal(response.error, response.column.error, type);
    assert.equal(response.column.type, undefined, type);
  }

  // Without the comment, "INTEGER --" is not a valid type: the error comes from SQLite, and nothing is hidden
  const comment = await send({ column: { name: 'bad', type: 'INTEGER --' } });
  assert.match(String(comment.column.error), /syntax error/);
  assert.equal(comment.column.type, undefined);
  assert.deepEqual(await columnsOf('typed_errors'), ['_auto_id INTEGER']);
});

test('Control: usual column types are unchanged', async () => {
  await send({ table: 'usual' });
  const types = [
    ['c1', undefined, 'TEXT'],
    ['c2', '', 'TEXT'],
    ['c3', 'integer', 'INTEGER'],
    ['c4', 'VARCHAR(255)', 'VARCHAR(255)'],
    ['c5', 'DECIMAL(10, 2)', 'DECIMAL(10, 2)'],
    ['c6', 'INTEGER NOT NULL DEFAULT 0', 'INTEGER NOT NULL DEFAULT 0']
  ];
  for (const [name, type, expected] of types) {
    const column = await send({ column: { name, type } });
    assert.equal(column.error, undefined, String(type));
    assert.equal(column.column.type, expected);
  }
  // An existing column is not modified, and the cache keeps working without .sql()
  assert.equal((await send({ column: { name: 'c3', type: 'TEXT' } })).error, undefined);
  assert.equal((await send({ row: { c3: 5, c6: 1 } })).error, undefined);
});

test('Control: tables without _auto_id (as in databases loaded with .open()) are read with where and rowid', async () => {
  const sqlite3 = await sqlite3InitModule();
  const source = new sqlite3.oo1.DB(':memory:');
  source.exec("CREATE TABLE people(name TEXT); INSERT INTO people VALUES ('ann'), ('bo')");
  const data = sqlite3.capi.sqlite3_js_db_export(source);
  source.close();

  const opened = await send({ open: { name: 'external.db', data } });
  assert.equal(opened.error, undefined);
  assert.equal(opened.open.name, 'external.db');
  await send({ table: 'people' });

  const byId = (await send({ get: { '*': 1 } })).get['*'];
  assert.match(String(byId.error), /no such column/);
  const removal = (await send({ del: { name: 1 } })).del.name;
  assert.match(String(removal.error), /no such column/);
  const byRowid = (await send({ get: { name: { where: { rowid: 2 } } } })).get.name;
  assert.deepEqual(plain(byRowid), [{ name: 'bo' }]);
});
