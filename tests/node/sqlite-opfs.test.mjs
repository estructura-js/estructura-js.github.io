// SQLite Frontend Worker: copy of a database to OPFS (writeToOpfs, used by .open()) with a simulated OPFS
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadOpfsWorker } from './_sqlite-opfs-mock.mjs';

const { send, writeToOpfs, sqlite, opfs } = await loadOpfsWorker();
const bytes = (...values) => new Uint8Array(values);
const reset = () => {
  opfs.log.length = 0;
  opfs.fail.clear();
};
const fileOf = (name) => opfs.files.get(name);

test('H-11.2: when a step of the copy fails, the handle is closed and the error is reported', async () => {
  const steps = [
    ['write', (error) => error.name === 'QuotaExceededError'],
    ['short-write', (error) => error.message === 'OPFS write incomplete (2/4 bytes).'],
    ['truncate', (error) => error.message === 'Truncate failed.'],
    ['flush', (error) => error.message === 'Flush failed.']
  ];
  for (const [step, expected] of steps) {
    reset();
    opfs.fail.add(step);
    await assert.rejects(writeToOpfs('/copy.db', bytes(1, 2, 3, 4)), expected, step);
    assert.ok(opfs.log.includes('close'), step + ': ' + opfs.log.join(', '));
    // The incomplete file is removed once its handle is closed
    assert.ok(opfs.log.indexOf('removeEntry') > opfs.log.indexOf('close'), step + ': ' + opfs.log.join(', '));
    assert.equal(fileOf('copy.db'), undefined, step);
  }
});

test('H-11.2: after a failed copy the file is not left locked, and a new copy works', async () => {
  reset();
  await writeToOpfs('old.db', bytes(9, 9, 9, 9, 9, 9));
  opfs.fail.add('write');
  await assert.rejects(writeToOpfs('old.db', bytes(1, 2, 3)), { name: 'QuotaExceededError' });

  opfs.fail.clear();
  await writeToOpfs('old.db', bytes(1, 2, 3));
  assert.deepEqual([...fileOf('old.db').data], [1, 2, 3]);
  assert.equal(fileOf('old.db').locked, false);
});

test('H-11.2: if the file cannot be removed, the error of the copy is the one reported', async () => {
  reset();
  opfs.fail.add('flush');
  opfs.fail.add('removeEntry');
  await assert.rejects(writeToOpfs('kept.db', bytes(1, 2, 3)), { message: 'Flush failed.' });
  // The file may stay incomplete, but not locked
  assert.equal(fileOf('kept.db').locked, false);
  assert.deepEqual(opfs.log.slice(-2), ['close', 'removeEntry']);
});

test('H-11.2: .open() reports a failed copy to OPFS, and does not leave a truncated database', async () => {
  // OPFS databases of the mock: they read the file that writeToOpfs() wrote
  const sqlite3 = sqlite();
  const original = sqlite3.oo1.OpfsDb;
  sqlite3.oo1.OpfsDb = class extends sqlite3.oo1.DB {
    constructor(name) {
      super(':memory:');
      const file = opfs.files.get(name);
      if (file && file.data.length) {
        const pointer = sqlite3.wasm.allocFromTypedArray(file.data);
        const flags = sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE;
        sqlite3.capi.sqlite3_deserialize(this.pointer, 'main', pointer, file.data.length, file.data.length, flags);
      }
    }
  };
  try {
    const source = new sqlite3.oo1.DB(':memory:');
    source.exec("CREATE TABLE people(name TEXT); INSERT INTO people VALUES ('ann'), ('bo')");
    const data = sqlite3.capi.sqlite3_js_db_export(source);
    source.close();
    const names = async () => (await send({ sql: 'SELECT name FROM people ORDER BY name' })).sql;

    for (const step of ['write', 'short-write']) {
      reset();
      opfs.fail.add(step);
      const failed = await send({ open: { name: 'people.db', data } });
      assert.equal(failed.opfs, true, step);
      assert.ok(failed.error, step);
      assert.equal(failed.open.error, failed.error, step);
      assert.equal(failed.open.name, undefined, step);
      assert.equal(fileOf('people.db'), undefined, step);
    }

    // A later .db() opens an empty database, not a truncated one
    reset();
    await send({ db: 'people.db' });
    assert.match(String((await names()).error), /no such table: people/);
    await send({ close: 'people.db' });

    const opened = await send({ open: { name: 'people.db', data } });
    assert.equal(opened.error, undefined);
    assert.equal(opened.open.name, 'people.db');
    assert.deepEqual((await names()).result.map((row) => row.name), ['ann', 'bo']);
  }
  finally {
    sqlite3.oo1.OpfsDb = original;
  }
});

test('Control: a complete copy writes, truncates, flushes and closes, and keeps the file', async () => {
  reset();
  await writeToOpfs('/complete.db', bytes(5, 6, 7));
  assert.deepEqual(opfs.log, ['getDirectory', 'getFileHandle', 'createSyncAccessHandle', 'write', 'truncate', 'flush', 'close']);
  assert.deepEqual([...fileOf('complete.db').data], [5, 6, 7]);
  // A shorter copy over a longer file leaves no bytes of the previous one
  await writeToOpfs('complete.db', bytes(8));
  assert.deepEqual([...fileOf('complete.db').data], [8]);
});

test('Control: a file that is already open is reported and left untouched', async () => {
  reset();
  await writeToOpfs('busy.db', bytes(1, 2));
  fileOf('busy.db').locked = true;
  try {
    await assert.rejects(writeToOpfs('busy.db', bytes(3, 4)), { message: '"busy.db" already open.' });
    assert.equal(opfs.log.includes('removeEntry'), false);
    assert.deepEqual([...fileOf('busy.db').data], [1, 2]);
  }
  finally {
    fileOf('busy.db').locked = false;
  }
});

test('SQL-4, R-SQL-8: a database locked in OPFS is an error, and what was already sent does not wait for it again', async () => {
  const sqlite3 = sqlite();
  const original = sqlite3.oo1.OpfsDb;
  let locked = true, attempts = 0;
  sqlite3.oo1.OpfsDb = class extends sqlite3.oo1.DB {
    constructor(name) {
      if (name === 'locked.db') {
        attempts++;
        if (locked) { throw new Error('SQLITE_BUSY: database is locked'); }
      }
      super(':memory:');
    }
  };
  try {
    // As the page does: "id" grows with each request, and "seen" is the id of the last response it had received
    const failed = await send({ id: 30, seen: 29, db: 'locked.db' });
    assert.match(String(failed.error), /^DB "locked\.db" could not be opened in OPFS \(it may be locked by another tab\): SQLITE_BUSY/);
    assert.equal(failed.db.error, failed.error);
    assert.equal(failed.opfs, undefined, 'no database in memory takes its place');
    assert.equal(attempts, 1);

    // Sent before that error was received: the same error at once, without trying to open it again
    const sentBlind = [{ table: 'notes' }, { row: { v: 1 } }, { get: { '*': true } }];
    for (let i = 0; i < sentBlind.length; i++) {
      const blind = await send(Object.assign({ id: 31 + i, seen: 29 }, sentBlind[i]));
      assert.equal(blind.error, failed.error);
    }
    assert.equal(attempts, 1);

    // Sent after it: the opening is tried again, and fails again while the lock lasts
    assert.equal((await send({ id: 40, seen: 30, table: 'notes' })).error, failed.error);
    assert.equal(attempts, 2);
    assert.equal((await send({ id: 41, seen: 30, table: 'notes' })).error, failed.error, 'sent before the second error');
    assert.equal(attempts, 2);

    // Another database is not affected, and once the lock ends the database opens in OPFS
    const free = await send({ id: 42, seen: 30, db: 'free.db' });
    assert.equal(free.error, undefined);
    assert.equal(free.opfs, true);
    locked = false;
    const opened = await send({ id: 43, seen: 42, db: 'locked.db' });
    assert.equal(opened.error, undefined);
    assert.equal(opened.opfs, true);
    assert.equal(attempts, 3);
    await send({ close: 'locked.db' });
    await send({ close: 'free.db' });
  }
  finally {
    sqlite3.oo1.OpfsDb = original;
  }
});
