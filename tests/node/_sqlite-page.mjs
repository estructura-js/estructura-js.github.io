// The page script of SQLite Frontend (estructura.sqlite.frontend.js) joined to its real Worker, with the simulated OPFS
// of _sqlite-opfs-mock.mjs: each request is copied and answered in its order, as postMessage() does in a browser.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadOpfsWorker } from './_sqlite-opfs-mock.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXT_ROOT = process.env.EXT_ROOT ? path.resolve(process.env.EXT_ROOT) : ROOT;

// Returns { S, opfs, sqlite3, locked, start, bytes, otherTab }:
//   S          _sqlite_frontend of the page
//   locked     names of the databases that cannot be opened, as when another tab keeps them locked
//   start      SQLite is ready (called here, unless "wait" is true)
//   bytes      function (sql): the content of a new database, for .open()
//   otherTab   function (name, sql): runs the SQL in another connection to a stored database
export async function loadPage(wait) {
  const { send, sqlite, opfs } = await loadOpfsWorker();
  const sqlite3 = sqlite();
  const locked = new Set();
  const stored = (name) => '/opfs-' + name;

  // Databases of the simulated OPFS: files of the in-memory file system of SQLite, so they are kept after .close().
  // What writeToOpfs() wrote in the simulated OPFS is moved there.
  const attempts = [];
  sqlite3.oo1.OpfsDb = class extends sqlite3.oo1.DB {
    constructor(name) {
      attempts.push(name);
      if (locked.has(name)) { throw new Error('SQLITE_BUSY: database is locked'); }
      const file = opfs.files.get(name);
      if (file && file.data.length) {
        sqlite3.capi.sqlite3_js_posix_create_file(stored(name), file.data);
        opfs.files.delete(name);
      }
      super(stored(name));
    }
  };

  let worker, queue = Promise.resolve();
  function Worker() { worker = this; }
  Worker.prototype.postMessage = function (message) {
    const data = structuredClone(message);
    queue = queue.then(() => send(data)).then((response) => new Promise((resolve) => {
      setImmediate(() => { worker.onmessage({ data: structuredClone(response) }); resolve(); });
    }));
  };

  const context = vm.createContext({ Worker, setTimeout, clearTimeout, structuredClone, console });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'estructura.umd.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(EXT_ROOT, 'extensions/sqlite.frontend/estructura.sqlite.frontend.js'), 'utf8'), context);
  const start = () => worker.onmessage({ data: { sqlite: true } });
  if (!wait) { start(); }

  return {
    S: vm.runInContext('_sqlite_frontend', context), opfs, sqlite3, locked, attempts, start,
    bytes(sql) {
      const db = new sqlite3.oo1.DB(':memory:');
      try { db.exec(sql); return sqlite3.capi.sqlite3_js_db_export(db); }
      finally { db.close(); }
    },
    otherTab(name, sql) {
      const db = new sqlite3.oo1.DB(stored(name));
      try { return db.exec({ sql, returnValue: 'resultRows', rowMode: 'object' }); }
      finally { db.close(); }
    }
  };
}

// The error of a promise, or '' if it is resolved
export const outcome = (promise) => promise.then(() => '', (error) => error.message);
