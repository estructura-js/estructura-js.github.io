// SQLite Frontend Worker: the content that .open() accepts, and how it replaces the database of a file
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWorker } from './_sqlite-worker.mjs';
import { loadOpfsWorker } from './_sqlite-opfs-mock.mjs';

const { send: sendInMemory } = await loadWorker(); // without OPFS
const { send, sqlite, opfs } = await loadOpfsWorker();
const sqlite3 = sqlite();

// The content of a new database
function bytes(sql) {
  const db = new sqlite3.oo1.DB(':memory:');
  try { db.exec(sql); return sqlite3.capi.sqlite3_js_db_export(db); }
  finally { db.close(); }
}
const people = (...names) => bytes('CREATE TABLE people(name TEXT);' + names.map((name) => "INSERT INTO people VALUES ('" + name + "')").join(';'));
const header = (data) => new DataView(data.buffer, data.byteOffset, 100);
const names = (response) => response.sql.result.map((row) => row.name);
const read = async (run) => names(await run({ sql: 'SELECT name FROM people ORDER BY rowid' }));

// Runs "callback" with databases of OPFS that keep in "written" what .open() wrote for each one
async function withOpfs(callback) {
  const original = sqlite3.oo1.OpfsDb;
  const written = [];
  sqlite3.oo1.OpfsDb = class extends sqlite3.oo1.DB {
    constructor(name) {
      super(':memory:');
      const file = opfs.files.get(name);
      if (file && file.data.length) {
        written.push({ name, data: file.data, files: [...opfs.files.keys()] });
        const pointer = sqlite3.wasm.allocFromTypedArray(file.data);
        const flags = sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE;
        sqlite3.capi.sqlite3_deserialize(this.pointer, 'main', pointer, file.data.length, file.data.length, flags);
      }
    }
    close() {
      opfs.log.push('close connection');
      super.close();
    }
  };
  opfs.files.clear();
  opfs.log.length = 0;
  try { await callback(written); }
  finally { sqlite3.oo1.OpfsDb = original; }
}

test('T-SQL-10: without OPFS, a database loaded with .open() keeps its data after .close(), as the ones of .db() do', async () => {
  await sendInMemory({ db: 'people.db' });
  await sendInMemory({ sql: "CREATE TABLE people(name TEXT); INSERT INTO people VALUES ('previous')" });
  assert.equal((await sendInMemory({ open: { name: 'people.db', data: people('ann', 'bo') } })).error, undefined);
  await sendInMemory({ sql: "INSERT INTO people VALUES ('cy')" });
  await sendInMemory({ close: 'people.db' });
  assert.deepEqual(await read(sendInMemory), ['ann', 'bo', 'cy']);
});

test('T-SQL-16, T-SQL-19: an empty or incomplete file does not replace a database', async () => {
  const data = people('ann', 'bo');
  const pageSize = header(data).getUint16(16);
  await withOpfs(async () => {
    for (const run of [sendInMemory, send]) {
      await run({ open: { name: 'kept.db', data } });
      for (const [wrong, text] of [
        [null, 'DB data not found.'],
        [new ArrayBuffer(0), 'DB data not found.'],
        [new Uint8Array(0), 'DB data not found.'],
        [data.slice(0, data.length - 1), 'Invalid SQLite database: incomplete file (' + (data.length - 1) + ' bytes).'],
        [data.slice(0, data.length - pageSize / 2), 'Invalid SQLite database: incomplete file (' + (data.length - pageSize / 2) + ' bytes).']
      ]) {
        const response = await run({ open: { name: 'kept.db', data: wrong } });
        assert.equal(response.error, text);
        assert.equal(response.open.error, text);
      }
      assert.deepEqual(await read(run), ['ann', 'bo']);
    }
  });
});

test('T-SQL-17: a database in WAL mode can be loaded, and the data of the page do not change', async () => {
  const data = people('ann');
  data[18] = data[19] = 2;
  await withOpfs(async (written) => {
    for (const run of [sendInMemory, send]) {
      const response = await run({ open: { name: 'wal.db', data } });
      assert.equal(response.error, undefined);
      assert.deepEqual(await read(run), ['ann']);
    }
    assert.deepEqual([...written[0].data.slice(18, 20)], [1, 1]);
  });
  assert.deepEqual([...data.slice(18, 20)], [2, 2]);
});

test('T-SQL-3: the journal of an interrupted transaction is removed when the file is replaced, once it is locked', async () => {
  await withOpfs(async (written) => {
    opfs.files.set('data.db', { data: people('old'), locked: false });
    opfs.files.set('data.db-journal', { data: new Uint8Array(600).fill(7), locked: false });
    opfs.files.set('other.db-journal', { data: new Uint8Array(1), locked: false });
    assert.equal((await send({ open: { name: 'data.db', data: people('new') } })).error, undefined);
    // SQLite would have restored the pages of that journal over the new content
    assert.deepEqual(written[0].files, ['data.db', 'other.db-journal']);
    assert.deepEqual(await read(send), ['new']);
    const step = (name) => opfs.log.indexOf(name);
    assert.ok(step('createSyncAccessHandle') < step('removeEntry') && step('removeEntry') < step('write'), opfs.log.join(', '));
  });
});

test('U-SQL-1: without space for the new content, the file keeps the previous database', async () => {
  const old = people('ann', 'bo'), big = bytes("CREATE TABLE people(name TEXT); INSERT INTO people VALUES (hex(zeroblob(20000)))");
  assert.ok(big.length > old.length);
  for (const [step, text] of [['space', 'No space available for this operation.'], ['space-firefox', 'NS_ERROR_FILE_NO_DEVICE_SPACE']]) {
    await withOpfs(async () => {
      const journal = { data: new Uint8Array(600).fill(7), locked: false };
      opfs.files.set('full.db', { data: old.slice(), locked: false });
      opfs.files.set('full.db-journal', journal);
      await send({ db: 'full.db' });
      opfs.fail.add(step);
      try {
        let response = await send({ open: { name: 'full.db', data: big } });
        assert.equal(response.error, text, step);
        assert.equal(response.open.error, text, step);
        assert.deepEqual(opfs.files.get('full.db').data, old, step);
        assert.equal(opfs.files.get('full.db').locked, false, step);
        // Without its journal, a transaction that was interrupted could not be undone
        assert.equal(opfs.files.get('full.db-journal'), journal, step);
        await send({ db: 'full.db' });
        assert.deepEqual(await read(send), ['ann', 'bo'], step);
        await send({ close: 'full.db' });

        // There is nothing to keep in a new file
        response = await send({ open: { name: 'new.db', data: big } });
        assert.ok(response.error, step);
        assert.equal(opfs.files.has('new.db'), false, step);

        // Control: a smaller content does not need more space
        opfs.files.set('large.db', { data: big.slice(), locked: false });
        response = await send({ open: { name: 'large.db', data: old } });
        assert.equal(response.error, undefined, step);
        assert.equal(opfs.files.get('large.db').data.length, old.length, step);
        assert.deepEqual(await read(send), ['ann', 'bo'], step);
        await send({ close: 'large.db' });
      }
      finally { opfs.fail.clear(); }
    });
  }
});

test('U-SQL-5: without OPFS, the journal of a transaction is not another file in memory', async () => {
  await sendInMemory({ open: { name: 'journal.db', data: people('ann') } });
  const mode = async () => (await sendInMemory({ sql: 'PRAGMA journal_mode' })).sql.result[0].journal_mode;
  assert.equal(await mode(), 'memory');
  await sendInMemory({ sql: "BEGIN; DELETE FROM people" });
  await sendInMemory({ sql: 'ROLLBACK' });
  assert.deepEqual(await read(sendInMemory), ['ann']);
  await sendInMemory({ db: 'other_journal.db' });
  assert.equal(await mode(), 'memory');
});

test('T-SQL-8: the tabs that have a database open can tell that .open() has replaced it', async () => {
  // Two databases made with the same steps: the numbers that SQLite compares in the file are the same in both
  const [january, march] = [people('january'), people('march')];
  const numbers = (data) => [24, 40, 92].map((offset) => header(data).getUint32(offset));
  assert.deepEqual(numbers(january), numbers(march));
  await withOpfs(async (written) => {
    opfs.files.set('month.db', { data: january, locked: false });
    await send({ open: { name: 'month.db', data: march } });
    const [changes, schema, validFor] = numbers(written[0].data);
    assert.ok(changes > header(january).getUint32(24));
    assert.ok(schema > header(january).getUint32(40));
    assert.equal(validFor, changes);
    assert.deepEqual(names(await send({ sql: 'SELECT integrity_check AS name FROM pragma_integrity_check' })), ['ok']);

    // Nothing else changes, and nothing at all when there was no database in that file
    const same = written[0].data.slice();
    for (const offset of [24, 40, 92]) { header(same).setUint32(offset, header(march).getUint32(offset)); }
    assert.deepEqual(same, march);
    await send({ open: { name: 'new.db', data: march } });
    assert.deepEqual(written[1].data, march);
  });
});

test('Control: .open() closes the connection to the database that it replaces, before writing its file', async () => {
  await withOpfs(async () => {
    for (const name of ['ann', 'bo']) { await send({ open: { name: 'again.db', data: people(name) } }); }
    const steps = opfs.log.filter((step) => step === 'close connection' || step === 'write');
    assert.deepEqual(steps, ['write', 'close connection', 'write']);
    // Without a correct file it stays open
    assert.ok((await send({ open: { name: 'again.db', data: new Uint8Array(4096) } })).error);
    assert.equal(opfs.log.filter((step) => step === 'close connection').length, 1);
    assert.deepEqual(await read(send), ['bo']);
  });
});

test('T-SQL-19: .open() waits for a file that another tab is using, as .db() does', async () => {
  await withOpfs(async () => {
    opfs.files.set('busy.db', { data: people('old'), locked: true });
    setTimeout(() => { opfs.files.get('busy.db').locked = false; }, 400);
    assert.equal((await send({ open: { name: 'busy.db', data: people('new') } })).error, undefined);
    assert.deepEqual(await read(send), ['new']);
  });
});
