// SQLite Frontend, page and Worker: what the page sends, without waiting, after the selection of a database or a table
// that fails. It was written for that database or that table, so it must not run on another one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, outcome } from './_sqlite-page.mjs';

const rows = (response, key = '*') => response.get[key].result.map((row) => ({ ...row }));
const all = (promises) => Promise.all(promises.map(outcome));

// Creates "table" with the column "v" and these values in a database, which becomes the active one
async function fill(S, db, table, values) {
  await S(db).db();
  await S(table).table();
  await S({ name: 'v' }).column();
  for (const v of values) { await S({ v }).row(); }
}
const values = async (S, db, table) => {
  await S(db).db();
  await S(table).table();
  return rows(await S({ v: true }).get(), 'v').map((row) => row.v);
};

test('T-SQL-1: a .table() that fails because its database cannot be opened: nothing runs on the previous table', async () => {
  const { S, locked } = await loadPage();
  await fill(S, 'sales.db', 'clients', ['client 1']);
  await fill(S, 'archive.db', 'clients', ['client 1', 'client 2']);
  await S('sales.db').close();
  locked.add('sales.db');

  const results = await all([
    S('sales.db').db(), S('log').table(), S({ v: 'a' }).row(),
    S('archive.db').db(), S({ v: 'b' }).row(), S({ v: true }).del()
  ]);
  assert.match(results[0], /^DB "sales\.db" could not be opened/);
  assert.equal(results[1], results[0]);
  assert.equal(results[2], results[0]);
  assert.equal(results[3], '');
  for (const error of results.slice(4)) {
    assert.match(error, /^Table "log" could not be selected \(DB "sales\.db" could not be opened.*\); this request was sent before that error was received and was not executed\.$/);
  }

  // Once the page has received the errors, the active table is the previous one, with all its rows
  const response = await S({ v: true }).get();
  assert.equal(response.db.name, 'archive.db');
  assert.equal(response.table.name, 'clients');
  assert.deepEqual(rows(response, 'v').map((row) => row.v), ['client 1', 'client 2']);
});

test('T-SQL-5: an .open() that fails: nothing runs on the previous database', async () => {
  const { S, bytes, opfs } = await loadPage();
  const good = bytes('CREATE TABLE clients(v TEXT)');
  await fill(S, 'production.db', 'clients', ['ann', 'bob']);

  const copyFails = () => { opfs.fail.add('write'); return good; };
  for (const [data, text] of [
    [new Uint8Array(4096), /Invalid SQLite database/],
    [undefined, /DB data not found/],
    [() => {}, /could not be sent to the SQLite worker/],
    [copyFails, /quota/]
  ]) {
    const loaded = data === copyFails ? copyFails() : data;
    const results = await all([
      S({ name: 'loaded.db', data: loaded }).open(),
      S('clients').table(),
      S({ v: true }).del(),
      S('DELETE FROM clients').sql(),
      S({ v: 'x' }).set(),
      S('loaded.db').save(),
      S('production.db').save()
    ]);
    assert.match(results[0], text);
    for (const error of results.slice(1, 6)) {
      assert.match(error, /^The DB of \.open\(\) could not be loaded \(.*\); this request was sent before that error was received and was not executed\.$/);
    }
    // .save() with the name of an open database does not depend on the active one
    assert.equal(results[6], '');

    // Once the page has received the error, the previous database is still the active one, with all its rows
    const response = await S({ v: true }).get();
    assert.equal(response.db.name, 'production.db');
    assert.deepEqual(rows(response, 'v').map((row) => row.v), ['ann', 'bob']);
    opfs.fail.clear();
  }
});

test('T-SQL-5: after an .open() that fails, .db() with that name fails too, and with another name selects it', async () => {
  const { S, bytes } = await loadPage();
  await fill(S, 'data.db', 'clients', ['old']);
  await fill(S, 'other.db', 'clients', ['other']);

  const results = await all([
    S({ name: 'data.db', data: new Uint8Array(4096) }).open(),
    S('data.db').db(), S({ v: true }).del(),
    S('other.db').db(), S({ v: 'new' }).row()
  ]);
  assert.match(results[1], /^The DB of \.open\(\) could not be loaded/);
  assert.match(results[2], /^The DB of \.open\(\) could not be loaded/);
  assert.deepEqual(results.slice(3), ['', '']);
  assert.deepEqual(await values(S, 'other.db', 'clients'), ['other', 'new']);
  // Known the error, the name gives the database that already existed
  assert.deepEqual(await values(S, 'data.db', 'clients'), ['old']);

  // And an .open() that works clears the failure, also for what is sent right after it
  assert.deepEqual(await all([
    S({ name: 'data.db', data: new Uint8Array(4096) }).open(),
    S({ name: 'data.db', data: bytes("CREATE TABLE clients(v TEXT); INSERT INTO clients VALUES ('loaded')") }).open(),
    S({ v: 'added' }).row()
  ]).then((list) => list.slice(1)), ['', '']);
  assert.deepEqual(await values(S, 'data.db', 'clients'), ['loaded', 'added']);
});

test('T-SQL-11, T-SQL-12: .save() exports the open database with that name, although the active one is locked', async () => {
  const { S, locked, sqlite3 } = await loadPage();
  await fill(S, 'b.db', 'clients', ['b']);
  await fill(S, 'a.db', 'clients', ['a']);
  await S('a.db').close();
  locked.add('a.db');
  const saved = await S('b.db').save();
  assert.equal(saved.save.name, 'b.db');
  assert.ok(saved.save.data.size > 0);
  assert.match(await outcome(S('copy.sqlite').save()), /^DB "a\.db" could not be opened/);

  // A name with no valid characters: the active database, with its own name (it exported "_default_db")
  locked.clear();
  for (const name of ['数据', '---']) {
    assert.equal((await S(name).save()).save.name, 'a.db', name);
  }
  assert.equal((await S('copy.sqlite').save()).save.name, 'copy.sqlite');

  // Without memory for the copy, for example: it is not a correct response without data
  const { capi } = sqlite3, original = capi.sqlite3_js_db_export;
  capi.sqlite3_js_db_export = () => { throw new Error('Database serialization failed'); };
  try { assert.equal(await outcome(S('b.db').save()), 'Database serialization failed'); }
  finally { capi.sqlite3_js_db_export = original; }
});

test('T-SQL-18: a locked database is not tried again by what was already sent, also if another one is opened in between', async () => {
  const { S, locked, attempts } = await loadPage();
  locked.add('a.db');
  attempts.length = 0;
  const results = await all([S('a.db').db(), S('b.db').db(), S('a.db').db(), S({ v: 1 }).get()]);
  assert.equal(results[1], '');
  for (const i of [0, 2, 3]) { assert.match(results[i], /^DB "a\.db" could not be opened/); }
  assert.deepEqual(attempts, ['a.db', 'b.db']);
  // The next one, sent once the error is known, does try it
  locked.clear();
  assert.equal(await outcome(S('a.db').db()), '');
});

test('T-SQL-7: a time limit that ends before SQLite is ready does not lose the selection that the next requests need', async () => {
  const { S, start } = await loadPage(true);
  const late = [];
  S.unhandledResponse = (response) => { late.push(response.db.name + ' ' + (response.table ? response.table.name : '')); };
  const first = all([S('shop.db').db(null, 1), S('orders').table(null, 1), S({ name: 'lost' }).column(null, 1)]);
  const next = [S({ name: 'v' }).column(), S({ v: 'order 1' }).row()];
  assert.deepEqual(await first, Array(3).fill('SQLite request timeout.'));
  start();
  const [, row] = await Promise.all(next);
  assert.equal(row.db.name, 'shop.db');
  assert.equal(row.table.name, 'orders');
  assert.deepEqual(late, ['shop.db _default_table', 'shop.db orders']);
  // Any other request is not sent once its time has ended
  assert.deepEqual(Object.keys(rows(await S({ '*': true }).get())[0]), ['_auto_id', 'v']);
});

test('T-SQL-4: before SQLite is ready, each request keeps the data that it had when it was made', async () => {
  const { S, start, bytes } = await loadPage(true);
  const data = bytes("CREATE TABLE clients(v TEXT); INSERT INTO clients VALUES ('loaded')");
  const pending = [S({ name: 'data.db', data }).open(), S('clients').table()];
  data.fill(0);
  const row = {};
  for (const v of ['one', 'two', 'three']) { row.v = v; pending.push(S(row).row()); }
  start();
  await Promise.all(pending);
  assert.deepEqual(await values(S, 'data.db', 'clients'), ['loaded', 'one', 'two', 'three']);
});

test('T-SQL-14: a table deleted from another tab is created again by the next .table()', async () => {
  const { S, otherTab } = await loadPage();
  await fill(S, 'shared.db', 'items', ['a']);
  otherTab('shared.db', 'DROP TABLE items');
  await S('items').table();
  assert.match(await outcome(S({ v: 'b' }).row()), /no such table: items/);
  // It said that the table and the column existed, and every .row() failed until the page was loaded again
  await S('items').table();
  await S({ name: 'v' }).column();
  await S({ v: 'b' }).row();
  assert.deepEqual(otherTab('shared.db', 'SELECT v FROM items').map((row) => row.v), ['b']);

  // The same if the error is the one of a key
  otherTab('shared.db', 'DROP TABLE items');
  assert.match((await S({ '*': true }).get()).get['*'].error, /no such table: items/);
  assert.deepEqual(rows(await S({ '*': true }).get()), []);
});

test('T-SQL-2: SQL that opens a transaction and fails before closing it does not leave it open', async () => {
  const { S, otherTab } = await loadPage();
  await fill(S, 'script.db', 'items', ['before']);
  const stored = () => otherTab('script.db', 'SELECT v FROM items').map((row) => row.v);
  assert.match(await outcome(S("BEGIN; INSERT INTO items(v) VALUES ('one'); INSERT INTO items(missing) VALUES ('two'); COMMIT").sql()), /no column named missing/);
  // Part of that transaction, it would be lost when the page is closed
  await S({ v: 'after' }).row();
  assert.deepEqual(stored(), ['before', 'after']);

  // Control: a transaction opened in another call stays open, for the page to decide
  await S('BEGIN').sql();
  await S({ v: 'inside' }).row();
  assert.match(await outcome(S('INSERT INTO items(missing) VALUES (1)').sql()), /no column named missing/);
  assert.deepEqual(stored(), ['before', 'after']);
  await S('COMMIT').sql();
  assert.deepEqual(stored(), ['before', 'after', 'inside']);
  await S("BEGIN; INSERT INTO items(v) VALUES ('whole'); COMMIT").sql();
  assert.deepEqual(stored(), ['before', 'after', 'inside', 'whole']);
});

test('U-SQL-3: the ROLLBACK of the page after an SQL that failed does not hide its error', async () => {
  const { S, otherTab } = await loadPage();
  await fill(S, 'undo.db', 'items', ['before']);
  const stored = () => otherTab('undo.db', 'SELECT v FROM items').map((row) => row.v);
  const failed = (start) => outcome(S(start + "; INSERT INTO items(v) VALUES ('one'); INSERT INTO items(missing) VALUES ('two'); COMMIT").sql());
  const NOTHING = /cannot rollback - no transaction is active/;

  for (const undo of ['ROLLBACK', ' rollback transaction ; ', 'Rollback;', '-- undo\nROLLBACK -- it', '/* undo; */ ; ROLLBACK /* it */']) {
    assert.match(await failed('BEGIN'), /no column named missing/);
    assert.deepEqual((await S(undo).sql()).sql.result, [], undo);
    // Only once, for that error
    assert.match(await outcome(S('ROLLBACK').sql()), NOTHING, undo);
  }
  await failed('BEGIN IMMEDIATE');
  assert.deepEqual((await S("ROLLBACK; SELECT 'next' AS v").sql()).sql.result.map((row) => row.v), ['next']);

  // With SAVEPOINT, in one call or in two
  await failed('SAVEPOINT s');
  assert.equal(await outcome(S('ROLLBACK TO s; RELEASE s').sql()), '');
  await failed('SAVEPOINT s');
  assert.equal(await outcome(S('ROLLBACK TRANSACTION TO SAVEPOINT "s"').sql()), '');
  assert.equal(await outcome(S('RELEASE SAVEPOINT "s"').sql()), '');
  // What it had done is not kept, as RELEASE or COMMIT alone would do
  await failed('SAVEPOINT s');
  assert.match(await outcome(S('RELEASE s').sql()), /no such savepoint: s/);
  await failed('BEGIN');
  assert.match(await outcome(S('COMMIT').sql()), /cannot commit - no transaction is active/);

  // ROLLBACK TO another savepoint would keep what was done before it, which is not there: the page has to know
  for (const start of ['SAVEPOINT s', 'BEGIN']) {
    await failed(start + "; INSERT INTO items(v) VALUES ('kept'); SAVEPOINT inner");
    assert.match(await outcome(S('ROLLBACK TO inner').sql()), /no such savepoint: inner/, start);
    assert.equal(await outcome(S('ROLLBACK').sql()), '', start);
  }
  await failed("SAVEPOINT s; INSERT INTO items(v) VALUES ('kept'); SAVEPOINT s");
  assert.match(await outcome(S('ROLLBACK TO s; COMMIT').sql()), /no such savepoint: s/);

  // What other code of the page reads in the meantime does not matter
  await failed('BEGIN');
  await S({ v: true }).get();
  await S('SELECT * FROM items').sql();
  assert.equal(await outcome(S('ROLLBACK').sql()), '');

  // What it writes does: it is stored, and that ROLLBACK does not undo it
  await failed('BEGIN');
  await S({ v: 'rollback; release' }).row();
  assert.match(await outcome(S('ROLLBACK').sql()), NOTHING);

  // Control: the ones of other transactions run as usual, with something written in them or not
  for (const start of ['BEGIN', "BEGIN; INSERT INTO items(v) VALUES ('undone')"]) {
    await failed('BEGIN');
    await S(start).sql();
    await S('ROLLBACK').sql();
    assert.match(await outcome(S('ROLLBACK').sql()), NOTHING, start);
  }
  assert.deepEqual(stored(), ['before', 'rollback; release']);

  // Another try after ROLLBACK TO runs in the transaction of that savepoint
  await failed('SAVEPOINT s');
  await S("ROLLBACK TO s; INSERT INTO items(v) VALUES ('again')").sql();
  assert.deepEqual(stored(), ['before', 'rollback; release']);
  await S('RELEASE s').sql();
  assert.deepEqual(stored(), ['before', 'rollback; release', 'again']);
});

test('V-SQL-1: the ROLLBACK of the page is not an error either if SQLite had already undone the transaction', async () => {
  const { S, sqlite3, otherTab } = await loadPage();
  const OpfsDb = sqlite3.oo1.OpfsDb;
  let db;
  sqlite3.oo1.OpfsDb = class extends OpfsDb { constructor(name) { super(name); db = this; } };
  await S('full.db').db();
  await S("CREATE TABLE items(v UNIQUE); INSERT INTO items VALUES ('before')").sql();
  const NOTHING = /cannot rollback - no transaction is active/;

  assert.match(await outcome(S("BEGIN; INSERT INTO items VALUES ('one'); INSERT OR ROLLBACK INTO items VALUES ('before'); COMMIT").sql()), /UNIQUE constraint failed/);
  assert.equal(await outcome(S('ROLLBACK').sql()), '');

  // COMMIT itself fails and undoes it, as without space on the disk
  sqlite3.capi.sqlite3_commit_hook(db.pointer, () => 1, 0);
  for (const [start, end, undo] of [['BEGIN', 'COMMIT', 'ROLLBACK'], ['SAVEPOINT s', 'RELEASE s', 'ROLLBACK TO s; RELEASE s']]) {
    assert.match(await outcome(S(start + "; INSERT INTO items VALUES ('one'); " + end).sql()), /constraint failed/, start);
    assert.equal(await outcome(S(undo).sql()), '', start);
  }
  sqlite3.capi.sqlite3_commit_hook(db.pointer, 0, 0);

  // Control: a COMMIT that finished, before an SQL with an error
  assert.match(await outcome(S("BEGIN; INSERT INTO items VALUES ('stored'); COMMIT; SELEC 1").sql()), /syntax error/);
  assert.match(await outcome(S('ROLLBACK').sql()), NOTHING);
  assert.deepEqual(otherTab('full.db', 'SELECT v FROM items').map((row) => row.v), ['before', 'stored']);
});

test('W-SQL-1: the ROLLBACK of the page is an error if the SQL failed after its COMMIT, whatever stopped that statement', async () => {
  const { S, otherTab } = await loadPage();
  await fill(S, 'stored.db', 'items', ['before']);
  const stored = ['before'];

  for (const [sql, error] of [
    ['SELEC 1', /syntax error/],
    ['SELECT missing FROM items', /no such column/],
    ['SELECT * FROM missing', /no such table/],
    ['SELECT missing()', /no such function/],
    // SQLite gives it an extended code
    ['SELECT v FROM items ORDER BY v COLLATE spanish', /no such collation sequence: spanish/],
    // This one is compiled, and fails while it runs
    ["SELECT json('{')", /malformed JSON/]
  ]) {
    for (const [start, end, undo, nothing] of [
      ['BEGIN', 'COMMIT', 'ROLLBACK', /cannot rollback - no transaction is active/],
      ['SAVEPOINT s', 'RELEASE s', 'ROLLBACK TO s', /no such savepoint: s/]
    ]) {
      assert.match(await outcome(S(start + "; INSERT INTO items(v) VALUES ('stored'); " + end + '; ' + sql).sql()), error);
      stored.push('stored');
      assert.match(await outcome(S(undo).sql()), nothing, start + ': ' + sql);
    }
  }
  assert.deepEqual(otherTab('stored.db', 'SELECT v FROM items').map((row) => row.v), stored);
});

test('V-SQL-1: the comments before a statement that fails do not take more time than the ones before any other', async () => {
  const { S } = await loadPage();
  await S('dump.db').db();
  await S('CREATE TABLE items(v)').sql();
  // The header of an exported database
  const header = '/*!40101 SET NAMES utf8 */;\n'.repeat(500) + '-- /* '.repeat(500) + '\n' + '/* -- */ '.repeat(500);

  assert.match(await outcome(S(header + 'CREATE TABLE items(v)').sql()), /already exists/);
  assert.match(await outcome(S(header + "BEGIN; INSERT INTO items VALUES ('undone'); SELEC 1").sql()), /syntax error/);
  assert.equal(await outcome(S(header + 'ROLLBACK').sql()), '');
  assert.deepEqual((await S('SELECT * FROM items').sql()).sql.result, []);
});

test('U-SQL-4: a transaction that the failed SQL opens after closing the previous one is undone too', async () => {
  const { S, otherTab } = await loadPage();
  await fill(S, 'chain.db', 'items', ['before']);
  const stored = () => otherTab('chain.db', 'SELECT v FROM items').map((row) => row.v);
  const FAILS = 'INSERT INTO items(missing) VALUES (1)';

  await S("BEGIN; INSERT INTO items(v) VALUES ('first')").sql();
  assert.match(await outcome(S("COMMIT; BEGIN; INSERT INTO items(v) VALUES ('second'); " + FAILS).sql()), /no column named missing/);
  await S({ v: 'after' }).row();
  assert.deepEqual(stored(), ['before', 'first', 'after']);

  // Control: these fail inside the transaction of the earlier call, which stays open with what it had written
  await S('CREATE TABLE a(id PRIMARY KEY); CREATE TABLE b(id REFERENCES a DEFERRABLE INITIALLY DEFERRED); PRAGMA foreign_keys = ON').sql();
  const kept = ['before', 'first', 'after'];
  for (const [sql, error] of [[FAILS, /no column named missing/], ['BEGIN', /cannot start a transaction/], ['INSERT INTO b VALUES (7); COMMIT', /FOREIGN KEY/]]) {
    await S('BEGIN').sql();
    await S({ v: sql }).row();
    assert.match(await outcome(S(sql).sql()), error);
    assert.deepEqual(stored(), kept);
    await S('DELETE FROM b; COMMIT').sql();
    kept.push(sql);
    assert.deepEqual(stored(), kept);
  }
});
