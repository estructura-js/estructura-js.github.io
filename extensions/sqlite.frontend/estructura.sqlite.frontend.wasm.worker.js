/*!
Estructura / SQLite Frontend extension v1.24.2
Tested with the core (estructura.umd.js) of the same version.
Copyright (C) 2026 OKZGN

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please visit one of the following:
- https://okzgn.com/#contact
- https://okzgn.github.io/#contact
*/

import sqlite3InitModule from './_dependencies/_sqlite/index.mjs';

// Maps without prototype (also "tables" and "columns" below): names such as "constructor" or "__proto__"
// are valid and must not find inherited properties.
const dbs = Object.create(null);
const _supported_queries = ['SELECT', 'UPDATE', 'DELETE'];
const _auto_id_varName = '_auto_id';
const _auto_id_limit = Number.MAX_SAFE_INTEGER;
const _columns_separator = /\s*\,+\s*/;
const allColumnsSupportedQueries = ['SELECT'];
const columnsTransformSupportedQueries = ['UPDATE'];
const countSupportedQueries = ['SELECT'];
const limitSupportedQueries = ['SELECT'];
const whereSupportedQueries = ['SELECT', 'UPDATE', 'DELETE'];

let currentDb = cleanName('', 'db');
let currentTable = cleanName('', 'table');
let startError = '';
let sqlite;

// A .db(), an .open() or a .table() that failed: { id, error }. The requests that the page sent before it received
// that error (see sentBefore) were written for the database or the table that could not be selected: they fail as well,
// instead of running on the previous one, or of waiting again for a locked database (seconds each).
const failedDbs = Object.create(null); // by name: databases that could not be opened, or loaded with .open()
let failedOpen = null; // the last .open(), if it failed
let failedTable = null; // the last .table(), if it failed (also "name")

sqlite3InitModule()
.then(function (sqlite3) {
  sqlite = sqlite3;
  postMessage({ sqlite: true });
})
.catch(function (error) {
  startError = (error && error.message) || String(error);
  postMessage({ error: startError });
});

// Messages are processed one after another: an .open() that writes to OPFS (asynchronous)
// finishes before the next request runs, so later requests never see a half-opened database.
let messageQueue = Promise.resolve();

self.onmessage = function (e) {
  messageQueue = messageQueue
    .then(function () { return processMessage(e); })
    .catch(function (error) { console.error('SQLite worker:', error); });
};

function processMessage(e) {
  const data = e.data;
  const id = data.id;

  const response = Object.create(null);
  response.id = id;

  if (startError) {
    response.error = startError;
    return postMessage(response);
  }

  if (typeof sqlite === 'undefined') {
    response.error = 'SQLite not initialized yet.';
    return postMessage(response);
  }

  const selectedTable = data.table ? cleanName(data.table, 'table') : '';
  let tableSelected = false;
  let db;

  response_execution: {
    sqlite_execution: {
      try {
        if (data.db) {
          currentDb = cleanName(data.db, 'db');
          failedOpen = null;
        }

        data.db = currentDb;

        // .close() opens nothing: opening the active database here would reopen one that was already closed
        if (data.db && !data.open && !data.close) {
          response.db = Object.create(null);
          try {
            // .save() with the name of an open database does not need the active one, which could be locked
            const saveDbName = data.save ? cleanName(data.save, 'db', '') : '';
            const usedDbName = dbs[saveDbName] ? saveDbName : data.db;

            const failure = [dbs[saveDbName] ? null : failedOpen, failedDbs[usedDbName]].find(failed => sentBefore(data, failed));
            if (failure) {
              throw new Error(failure.error);
            }

            if (!dbs[usedDbName]) {
              // Nothing is registered when it fails, so a request sent after that error tries to open it again
              try {
                dbs[usedDbName] = { db: openDb(usedDbName), tables: Object.create(null) };
              }
              catch (e) {
                failedDbs[usedDbName] = { id: id, error: e.message };
                throw e;
              }
              delete failedDbs[usedDbName];
            }

            db = dbs[usedDbName].db;
            response.opfs = !!sqlite.oo1.OpfsDb && db instanceof sqlite.oo1.OpfsDb;
            response.db.name = data.db;
          }
          catch (e) {
            response.db.error = e.message;
            throw e;
          }
        }

        if (data.close) {
          response.close = Object.create(null);
          try {
            response.close.db = data.close;
            if (typeof data.close !== 'string' || !data.close.trim()) {
              throw new Error('DB name not a string.');
            }

            // Without the default name: a name with no valid characters ('---') must not close _default_db
            const closeDbName = cleanName(response.close.db, 'db', '');
            if (!closeDbName) {
              throw new Error('Invalid DB name.');
            }

            if (dbs[closeDbName]) {
              try {
                dbs[closeDbName].db.close();
                delete dbs[closeDbName];
                response.close.name = closeDbName;
              }
              catch (e) {
                response.close.close = e.message;
              }
            }
          }
          catch (e) {
            response.close.error = e.message;
            throw e;
          }
          break sqlite_execution;
        }

        if (data.open) {
          response.open = Object.create(null);
          let openDbName = '';

          const openFailed = function (e) {
            failedOpen = {
              id: id,
              error: 'The DB of .open() could not be loaded (' + e.message + '); this request was sent before that error was received and was not executed.'
            };
            if (openDbName) {
              failedDbs[openDbName] = failedOpen;
            }
            response.open.error = e.message;
          };

          try {
            response.open.db = data.open.name;

            // The page could not send the data, and sent the error in their place (see _sqlite_send in its script)
            if (data.sendError) {
              throw new Error(data.sendError);
            }

            // Without the default name: a missing name, or one with no valid characters, must not replace _default_db.
            // Neither a name that keeps none before its first dot: '数据.db' and '文件.db' would both be '.db', and
            // each .open() would replace the database of the other.
            const cleanDbName = cleanName(response.open.db, 'db', '');
            const openDbStem = cleanDbName ? response.open.db.split('.')[0] : '';
            if (!cleanDbName || (openDbStem && !cleanName(openDbStem, 'db', ''))) {
              throw new Error('Invalid DB name.');
            }
            openDbName = cleanDbName;

            // Validated first: invalid data must not close an open database nor change the active one
            let binaryData = data.open.data;
            if (!binaryData || typeof binaryData !== 'object' || typeof binaryData.byteLength !== 'number' || !binaryData.byteLength) {
              throw new Error('DB data not found.')
            }

            if (binaryData instanceof ArrayBuffer) {
              binaryData = new Uint8Array(binaryData);
            }
            else if (ArrayBuffer.isView(binaryData) && !(binaryData instanceof Uint8Array)) {
              binaryData = new Uint8Array(binaryData.buffer, binaryData.byteOffset, binaryData.byteLength);
            }

            response.opfs = !!sqlite.oo1.OpfsDb;
            const dbContent = checkedDb(binaryData);

            // An open database with the same name is closed only once the new data is ready to replace it,
            // so a failed .open() leaves it untouched. Its file must be released before it is overwritten.
            if (dbs[openDbName]) {
              try {
                dbs[openDbName].db.close();
                delete dbs[openDbName];
              }
              catch (e) {
                response.open.close = e.message;
              }
            }

            const openLoadedDb = function () {
              dbs[openDbName] = { db: openDb(openDbName), tables: Object.create(null) };
              currentDb = openDbName;
              failedOpen = null;
              delete failedDbs[openDbName];
              response.open.name = openDbName;
            };

            if (response.opfs) {
              return writeToOpfs(openDbName, dbContent, prepareReplacement)
              .then(openLoadedDb)
              .catch((e) => {
                openFailed(e);
                response.error = e.message;
              })
              .then(() => {
                response.done = Date.now();
                postMessage(response);
              });
            }

            // The file system in memory where .db() creates its databases when there is no OPFS
            sqlite.capi.sqlite3_js_posix_create_file(openDbName, dbContent);
            openLoadedDb();
          }
          catch (e) {
            openFailed(e);
            throw e;
          }
          break sqlite_execution;
        }

        if (data.sql) {
          response.sql = Object.create(null);
          const inTransaction = function () { return !sqlite.capi.sqlite3_get_autocommit(db.pointer); };
          // exec() adds each statement to "saveSql" before running it. The last one that finds no transaction open is the
          // one that opens the transaction of this SQL, if it is not of an earlier request.
          let opener = '';
          const statements = [];
          statements.push = function (statement) {
            if (!inTransaction()) { opener = statement; }
            // A second SAVEPOINT with the same name: ROLLBACK TO it would not undo what the first one did (see withUndone)
            else if (statement === opener) { opener = 'BEGIN'; }
          };
          try {
            const sql = withUndone(data.sql, dbs[data.db], inTransaction());
            response.sql.result = db.exec({ sql: sql, returnValue: 'resultRows', rowMode: 'object', saveSql: statements });
          }
          catch (e) {
            // SQL that opens a transaction (BEGIN) and fails before closing it: left open, it would include all that comes
            // next, which would be lost when the page is closed, and it would lock the database for the other tabs. SQLite
            // has already undone it in some errors (without space, "INSERT OR ROLLBACK"), which are never SQLITE_ERROR:
            // that one (with any extended code), without a transaction open, is of a statement after the COMMIT, which was
            // not compiled.
            const isSavepoint = firstKeyword(opener) === 'SAVEPOINT';
            if ((isSavepoint || firstKeyword(opener) === 'BEGIN') && (inTransaction() || (e.resultCode & 0xff) !== sqlite.capi.SQLITE_ERROR)) {
              try {
                if (inTransaction()) { db.exec('ROLLBACK'); }
                dbs[data.db].undone = { changes: db.changes(true), opener: isSavepoint ? opener : 'BEGIN' };
              }
              catch (e2) {}
            }
            response.sql.error = e.message;
            throw e;
          }
          finally {
            // Raw SQL can change the schema (DROP TABLE, ALTER TABLE...), even when a later statement fails:
            // the cache of tables and columns is discarded, so .table() and .column() check them again.
            dbs[data.db].tables = Object.create(null);
          }
          break sqlite_execution;
        }

        // Before the active table is created below: exporting a database does not change it
        if (data.save) {
          response.save = Object.create(null);
          try {
            // "db" is the database with that name or, if none is open, the active one
            response.save.data = sqlite.capi.sqlite3_js_db_export(db);
            response.save.data = new Blob([response.save.data], { type: 'application/x-sqlite3' })
            response.save.name = cleanName(data.save, 'db', data.db);
          }
          catch (e) {
            response.save.error = e.message;
            throw e;
          }
          break sqlite_execution;
        }

        if (!selectedTable && sentBefore(data, failedTable)) {
          if (usesTable(data)) {
            response.table = Object.create(null);
            response.table.error = 'Table "' + failedTable.name + '" could not be selected (' + failedTable.error + '); this request was sent before that error was received and was not executed.';
            throw new Error(response.table.error);
          }
          // .db() alone: the database is selected, but the previous table is not created in it
          break sqlite_execution;
        }

        data.table = selectedTable || currentTable;

        if (data.table) {
          response.table = Object.create(null);
          try {
            if (!dbs[data.db].tables[data.table]) {
              db.exec('CREATE TABLE IF NOT EXISTS "' + data.table + '" (' + _auto_id_varName + ' INTEGER PRIMARY KEY AUTOINCREMENT)');
              dbs[data.db].tables[data.table] = { columns: Object.create(null) };
            }
            response.table.name = data.table;
          }
          catch (e) {
            response.table.error = e.message;
            throw e;
          }
        }

        if (selectedTable) {
          currentTable = selectedTable;
          failedTable = null;
          tableSelected = true;
        }

        if (typeof data.column !== 'undefined') {
          data.column = data.column && typeof data.column === 'object' ? data.column : { name: data.column };
          data.column.name = cleanName(data.column.name, 'columnName');
          response.column = Object.create(null);
          try {
            // Inside the try: an unsupported type is reported in res.column.error
            data.column.type = cleanName(data.column.type, 'columnType');
            if (!dbs[data.db].tables[data.table].columns[data.column.name]) {
              try {
                db.exec('ALTER TABLE "' + data.table + '" ADD COLUMN "' + data.column.name + '" ' + data.column.type);
              }
              catch (e) {
                if (e.message.indexOf('duplicate column name') === -1) {
                  throw e;
                }
              }
              dbs[data.db].tables[data.table].columns[data.column.name] = { type: data.column.type };
            }
            response.column.name = data.column.name;
            response.column.type = data.column.type;
          }
          catch (e) {
            dbs[data.db].tables = Object.create(null); // see sqlQuery
            response.column.error = e.message;
            throw e;
          }
        }

        if (typeof data.row !== 'undefined') {
          data.row = data.row && typeof data.row === 'object' ? data.row : {};
          const keys = Object.keys(data.row);
          if (keys.length) {
            response.row = Object.create(null);
            try {
              // Without the default name: a key with no valid characters ('---') must not insert into _default_column
              const cleanKeys = keys.map(key => cleanName(key, 'columnName', ''));
              // SQLite accepts a repeated column in INSERT and keeps only one of its values, so two keys that end up
              // as the same column ('a-b' and 'ab', or 'ab' and 'AB': names are case-insensitive) are an error.
              const usedColumns = new Set();
              for (let i = 0; i < cleanKeys.length; i++) {
                if (!cleanKeys[i]) {
                  throw new Error('Invalid column name (' + keys[i] + ').');
                }
                if (usedColumns.has(cleanKeys[i].toLowerCase())) {
                  throw new Error('Duplicate column (' + cleanKeys[i] + ').');
                }
                usedColumns.add(cleanKeys[i].toLowerCase());
              }
              const values = keys.map(key => data.row[key]);
              const columns = cleanKeys.map(key => '"' + key + '"').join(', ');
              const placeholders = cleanKeys.map(() => '?').join(', ');
              const sql = 'INSERT INTO "' + data.table + '" (' + columns + ') VALUES (' + placeholders + ')';

              sqlQueryRun(dbs[data.db])(sql, values);

              response.row.id = db.selectValue('SELECT last_insert_rowid()');
            }
            catch (e) {
              response.row.error = e.message;
              throw e;
            }
          }
        }

        if (typeof data.get !== 'undefined') {
          data.get = data.get && typeof data.get === 'object' ? data.get : {};
          response.get = Object.create(null);

          sqlQueryBuilder(data.get, response.get, {
            query: function (columns) { return ['SELECT', columns, 'FROM', '"' + data.table + '"']; },
            byAutoId: sqlQueryRows(dbs[data.db]),
            byCount: sqlQueryValue(dbs[data.db]),
            byLimit: sqlQueryRows(dbs[data.db]),
            byTruthyEnding: sqlQueryRows(dbs[data.db])
          });
        }

        if (typeof data.set !== 'undefined') {
          data.set = data.set && typeof data.set === 'object' ? data.set : {};
          response.set = Object.create(null);

          sqlQueryBuilder(data.set, response.set, {
            query: function (columns) { return ['UPDATE', '"' + data.table + '"', 'SET', columns]; },
            columnTransform: function (column, columnValue, sqlValues) {
              sqlValues.push(columnValue);
              return column + ' = ?';
            },
            byAutoId: sqlQueryRun(dbs[data.db]),
            byLimit: sqlQueryRun(dbs[data.db]),
            byTruthyEnding: sqlQueryRun(dbs[data.db]),
            byGlobalUpdate: sqlQueryRun(dbs[data.db])
          });
        }

        if (typeof data.del !== 'undefined') {
          data.del = data.del && typeof data.del === 'object' ? data.del : {};
          response.del = Object.create(null);

          sqlQueryBuilder(data.del, response.del, {
            query: function (columns) { return ['DELETE', 'FROM', '"' + data.table + '"']; },
            byAutoId: sqlQueryRun(dbs[data.db]),
            byLimit: sqlQueryRun(dbs[data.db]),
            byTruthyEnding: sqlQueryRun(dbs[data.db]),
            byGlobalUpdate: sqlQueryRun(dbs[data.db])
          });
        }
      }
      catch (e)  {
        // A .table() that fails, for its name (reserved by SQLite) or for its database, does not replace the active one
        if (selectedTable && !tableSelected) {
          failedTable = { id: id, name: selectedTable, error: e.message };
        }
        response.error = e.message;
      }
    }

    response.done = Date.now();
    postMessage(response);
  }
};

// The transaction of an SQL that failed is already undone (see .sql() above, which sets "undone"), but the page can undo
// it as well when it receives the error, as with any other SQLite: with ROLLBACK or, if SAVEPOINT opened it, with
// ROLLBACK TO. SQLite would reject it, because no transaction is open, and that error would hide the first one: the
// transaction is opened again before it, empty. Not if the page has opened another one, or if something was written in the
// meantime: it is stored, and the page has to know that it is not undone.
function withUndone(sql, opened, inTransaction) {
  const undone = opened.undone;
  const isCurrent = !!undone && !inTransaction && undone.changes === opened.db.changes(true);
  const isUndo = isCurrent && firstKeyword(sql) === 'ROLLBACK';
  if (!isCurrent || isUndo) {
    opened.undone = null;
  }
  return isUndo ? undone.opener + ';\n' + sql : sql;
}

// The first word of an SQL, in upper case, after the spaces, the ";" and the comments. They are taken out one by one: a
// single regular expression for all of them would try every combination of the comments of a long header.
function firstKeyword(sql) {
  let ignored;
  while ((ignored = /^(?:[\s;]+|--[^\n]*|\/\*[^]*?(?:\*\/|$))/.exec(sql))) {
    sql = sql.slice(ignored[0].length);
  }
  return /^\w*/.exec(sql)[0].toUpperCase();
}

// Opens a database in OPFS, or in memory only when OPFS is not available. With OPFS, a database that cannot be opened
// (e.g. locked by another tab) is an error: an empty one in memory with its name would hide the stored data and lose
// what is written to it.
function openDb(name) {
  if (!sqlite.oo1.OpfsDb) {
    const db = new sqlite.oo1.DB(name);
    // Its journal would be another file in memory, created and deleted in every write
    db.exec('PRAGMA journal_mode = MEMORY');
    return db;
  }
  try {
    return new sqlite.oo1.OpfsDb(name);
  }
  catch (e) {
    throw new Error('DB "' + name + '" could not be opened in OPFS (it may be locked by another tab): ' + e.message);
  }
}

// Checks the bytes of a database by opening them in memory, and returns its content, ready to be written to a file
function checkedDb(binaryData) {
  const size = binaryData.byteLength;
  const db = new sqlite.oo1.DB();
  try {
    const dbData = sqlite.wasm.allocFromTypedArray(binaryData);

    // A database in WAL mode cannot be opened here nor in OPFS: its header is changed to the default mode, as
    // importDb() of sqlite-wasm does (in this copy: the data of the page could be in shared memory)
    if (binaryData[18] === 2 && binaryData[19] === 2) {
      sqlite.wasm.poke8(dbData + 18, 1);
      sqlite.wasm.poke8(dbData + 19, 1);
    }

    const dbDeserialize = sqlite.capi.sqlite3_deserialize(
      db.pointer,
      'main',
      dbData,
      size,
      size,
      sqlite.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite.capi.SQLITE_DESERIALIZE_RESIZEABLE
    );

    if (dbDeserialize !== 0) {
      throw new Error('DB deserialize error.');
    }

    // sqlite3_deserialize() does not validate the bytes: read the schema to reject data that is not a database
    let pageSize;
    try {
      db.selectValue('SELECT count(*) FROM sqlite_master');
      pageSize = db.selectValue('PRAGMA page_size');
    }
    catch (e) {
      throw new Error('Invalid SQLite database: ' + e.message);
    }

    // SQLite does not notice that a part of the last page is missing
    if (size % pageSize) {
      throw new Error('Invalid SQLite database: incomplete file (' + size + ' bytes).');
    }

    return sqlite.capi.sqlite3_js_db_export(db.pointer);
  }
  finally {
    db.close();
  }
}

// For writeToOpfs(): a database is going to replace the one of a file, already locked by its access handle.
// - The space that it needs is taken first: if there is not enough, the file keeps the previous database.
// - The tabs that have it open compare its change counter (24) and its schema version (40) to know if what they keep in
//   memory is still valid: the new content gets greater numbers than the previous one, as SQLite does in each change.
//   Its counter is also in 92, when the header is up to date.
// - A tab that was closed in the middle of a transaction leaves its journal. SQLite would restore those pages over the
//   new content when it opens it, so it is removed.
function prepareReplacement(directory, fileName, accessHandle, dbContent) {
  const previousSize = accessHandle.getSize();
  if (previousSize && previousSize < dbContent.byteLength) {
    accessHandle.truncate(dbContent.byteLength);
  }

  const previous = new DataView(new ArrayBuffer(100));
  if (accessHandle.read(previous, { at: 0 }) === previous.byteLength) {
    const header = new DataView(dbContent.buffer, dbContent.byteOffset, previous.byteLength);
    const upToDate = header.getUint32(24) === header.getUint32(92);
    [24, 40].forEach(offset => header.setUint32(offset, Math.max(header.getUint32(offset), previous.getUint32(offset)) + 1));
    if (upToDate) {
      header.setUint32(92, header.getUint32(24));
    }
  }
  return directory.removeEntry(fileName + '-journal').catch(function () {});
}

// Locks a file. If another tab is using it, tries again during some seconds, as SQLite does when it opens a database.
function lockFile(fileHandle, attempts) {
  return fileHandle.createSyncAccessHandle()
    .catch(function (e) {
      if (e.name !== 'NoModificationAllowedError' || attempts <= 1) {
        throw e;
      }
      return new Promise(function (resolve) { setTimeout(resolve, 250); })
        .then(function () { return lockFile(fileHandle, attempts - 1); });
    });
}

// "prepare" is called when the file is locked, before writing to it
function writeToOpfs(filename, dbContent, prepare) {
  const cleanName = filename.replace(/^\//, '');
  let rootDir;
  let writing = false;

  return navigator.storage.getDirectory()
    .catch(function (e) {
      throw new Error('OPFS storage directory not available.');
    })
    .then(function (directory) {
      rootDir = directory;
      return rootDir.getFileHandle(cleanName, { create: true });
    })
    .then(function (fileHandle) {
      return lockFile(fileHandle, 20)
        .catch(function (e) {
          if (e.name === 'NoModificationAllowedError') {
            throw new Error('"' + cleanName + '" already open.');
          }
          throw e;
        });
    })
    .then(function (accessHandle) {
      return Promise.resolve()
        .then(function () {
          return prepare ? prepare(rootDir, cleanName, accessHandle, dbContent) : undefined;
        })
        .then(function () {
          writing = true;
          const written = accessHandle.write(dbContent, { at: 0 });
          if (written !== dbContent.byteLength) {
            throw new Error('OPFS write incomplete (' + written + '/' + dbContent.byteLength + ' bytes).');
          }
          accessHandle.truncate(dbContent.byteLength);
          accessHandle.flush();
        })
        .finally(function () {
          // The access handle locks the file: it is closed even if a step fails (e.g. QuotaExceededError),
          // or the file would stay locked ("already open") until the Worker ends.
          try { accessHandle.close(); }
          catch (e) {}
        });
    })
    .catch(function (e) {
      // Firefox leaves the message of some errors empty (when there is no space, for example), and the page would take
      // a response with an empty error for a correct one
      const error = e.message ? e : new Error(e.name || String(e));
      if (!writing) {
        throw error;
      }
      // A partly written file would later open (.db()) as a truncated database, so it is removed
      // (best effort, once its handle is closed). The error reported is still the one of the write.
      return Promise.resolve()
        .then(function () { return rootDir.removeEntry(cleanName); })
        .then(function () { throw error; }, function () { throw error; });
    });
}

// True if the page sent this request before it received the response of the failed one ("failure", if any). "seen" is
// the id of the last response that the page had received when it sent the request (ids grow with each request). Without
// those numbers (another client of this Worker) nothing is known, and the request runs as usual.
function sentBefore(data, failure) {
  return !!failure && typeof data.seen === 'number' && typeof failure.id === 'number' && data.seen < failure.id;
}

// The requests that operate on the active table
function usesTable(data) {
  return ['column', 'row', 'get', 'set', 'del'].some(method => typeof data[method] !== 'undefined');
}

function cleanName(str, type, _default) {
  str = typeof str === 'string' ? str : '';
  switch (type) {
    case 'db': return str.replace(/[^a-zA-Z0-9_\.]/g, '') || (typeof _default !== 'undefined' ? _default : '_default_db');
    case 'table': return str.replace(/[^a-zA-Z0-9_]/g, '') || (typeof _default !== 'undefined' ? _default : '_default_table');
    case 'columnName': return str.replace(/[^a-zA-Z0-9_]/g, '') || (typeof _default !== 'undefined' ? _default : '_default_column');
    case 'columnType':
      // Removing other characters would change the definition without notice ('DEFAULT -1' would become 'DEFAULT 1'),
      // so they are an error. Quotes and ";" are not allowed, and "--" is split so it cannot start an SQL comment.
      if (/[^a-zA-Z0-9\s(),+\-._]/.test(str)) {
        throw new Error('Unsupported characters in column type (' + str + ').');
      }
      // All in capital letters but the word after DEFAULT: it is a text ("DEFAULT pending"), which cannot have quotes.
      return str.replace(/(\bdefault\s+)([a-z_]\w*)|[a-z]+/gi, (match, keyword, word) => word ? keyword.toUpperCase() + word : match.toUpperCase()).replace(/-(?=-)/g, '- ') || (typeof _default !== 'undefined' ? _default : 'TEXT');
  }
  return str.replace(/[^a-zA-Z0-9]/g, '');
}

// LIMIT: an integer from 0 to Number.MAX_SAFE_INTEGER, as a number or a numeric string; null for any other value.
// Without this check, -1 removed the limit, null meant 0 and 'abc' became "LIMIT NaN".
function cleanLimit (value) {
  if (typeof value === 'string' && value.trim()) {
    value = Number(value);
  }
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

// Runs a query with its values as parameters: "read" receives the statement and returns the result. "opened" is the
// entry of the database in "dbs".
function sqlQuery (opened, query, values, read) {
  let statement;
  try {
    statement = opened.db.prepare(query);
    // sqlite-wasm rejects an empty array for statements without parameters (e.g. COUNT without WHERE, or WHERE as a string)
    if (values.length) {
      // SQLite would store it as NULL: a wrong conversion, such as Number('12,5'), would empty the column without notice
      if (values.some(Number.isNaN)) {
        throw new Error('Unsupported value (NaN); use null for NULL.');
      }
      statement.bind(values);
      // sqlite-wasm passes any number without decimals as a 64-bit integer: from 2^63 on (1e19, Number.MAX_VALUE...),
      // SQLite would receive a different one. Those are passed as REAL, which is what they are.
      values.forEach(function (value, index) {
        if (typeof value === 'number' && (value >= 0x8000000000000000 || value < -0x8000000000000000)) {
          sqlite.capi.sqlite3_bind_double(statement.pointer, index + 1, value);
        }
      });
    }
    return read(statement);
  }
  catch (e) {
    // Another tab may have deleted the table or the column: the next request checks again if they exist
    opened.tables = Object.create(null);
    throw e;
  }
  finally {
    if (statement) { statement.finalize(); }
  }
}

function sqlQueryRows (opened) {
  return function (query, values) {
    return sqlQuery(opened, query, values, function (statement) {
      const rows = [];
      let columns;
      while (statement.step()) {
        columns = columns || statement.getColumnNames();
        const row = Object.create(null);
        columns.forEach(function (column, index) { row[column] = statement.get(index); });
        rows.push(row);
      }
      return rows;
    });
  };
}

function sqlQueryValue (opened) {
  return function (query, values) {
    return sqlQuery(opened, query, values, statement => statement.step() ? statement.get(0) : undefined);
  };
}

function sqlQueryRun (opened) {
  return function (query, values) {
    return sqlQuery(opened, query, values, function (statement) {
      statement.step();
      return opened.db.changes();
    });
  };
}

// Error of a { set, query } object in .set(), or '' if it is valid. A misplaced or misspelled key ("where" outside
// "query", "qurey"...) would leave the UPDATE without its filter, and without "set" it would write NULL: both would
// change every row of the table.
function setFormError (value) {
  const unknown = Object.keys(value).filter(key => key !== 'set' && key !== 'query');
  if (unknown.length) {
    return 'Unknown key (' + unknown.join(', ') + ') in the { set, query } object; UPDATE was not executed.';
  }
  return typeof value.set === 'undefined' ? 'Missing "set" in the { set, query } object; UPDATE was not executed.' : '';
}

function sqlQueryBuilder(data, response, callbacks) {
  var keys = Object.keys(data);
  if (keys.length) {
    try {
      const _sqlMainQuery = callbacks.query('');
      const sqlMainQuery = Array.isArray(_sqlMainQuery) ? String(_sqlMainQuery[0]).trim() : '';

      if (_supported_queries.indexOf(sqlMainQuery) === -1) {
        throw new Error('Unsupported query (' + (sqlMainQuery || '[empty]') + ')');
      }

      for (var h = 0; h < keys.length; h++) {
        var columns = keys[h];
        var columnsValue = data[columns];
        response[columns] = Object.create(null);

        const sqlValues = [];
        const allColumns = '*';
        const columnNames = columns.trim().split(_columns_separator);
        const allColumnsDetected = columnNames.indexOf(allColumns) !== -1;
        const allColumnsUnsupported = allColumnsDetected && allColumnsSupportedQueries.indexOf(sqlMainQuery) === -1;

        if (allColumnsUnsupported) {
          response[columns].error = 'Unsupported columns (' + allColumns + ') for ' + sqlMainQuery;
          continue;
        }

        var transformedColumns = '';
        var untransformedColumns = '';
        var cleanColumns = [allColumns];

        if (!allColumnsDetected || columnNames.length > 1) {
          cleanColumns = columnNames
            .map(column => column === allColumns ? column : cleanName(column, 'columnName', false))
            .filter(Boolean)
            .map(column => column === allColumns ? column : '"' + column + '"');

          if (!cleanColumns.length) {
            response[columns].error = 'Columns (' + columns + ') results in an empty string.';
            continue;
          }

          untransformedColumns = cleanColumns.join(', ');
          const columnsTransformDetected = columnsTransformSupportedQueries.indexOf(sqlMainQuery) !== -1;

          if (columnsTransformDetected) {
            // One of the columns would not be written, without notice
            if (cleanColumns.length < columnNames.filter(Boolean).length) {
              response[columns].error = 'Invalid column name in (' + columns + '); UPDATE was not executed.';
              continue;
            }

            // Only a plain object is the { set, query } form. Any other value (a Date, an array, a Uint8Array...) is the
            // value itself: read as that form it had no "set", and the UPDATE wrote NULL in every row.
            let specificColumnsValue = Object.prototype.toString.call(columnsValue) === '[object Object]';
            const formError = specificColumnsValue ? setFormError(columnsValue) : '';
            if (formError) {
              response[columns].error = formError;
              continue;
            }

            columnsValue = {
              set: specificColumnsValue ? columnsValue.set : columnsValue,
              query: specificColumnsValue ? columnsValue.query : undefined
            };

            // SQLite would store it as NULL: a variable that was never assigned would empty the column in every row
            if (typeof columnsValue.set === 'undefined') {
              response[columns].error = 'Undefined value (' + untransformedColumns + '); use null to write NULL. UPDATE was not executed.';
              continue;
            }

            cleanColumns = cleanColumns.map(function (column) {
              let transformValue = callbacks.columnTransform(column, columnsValue.set, sqlValues);
              return typeof transformValue === 'string' ? transformValue : '';
            });

            if (typeof columnsValue.query === 'undefined') {
              transformedColumns = cleanColumns.join(', ');
              response[columns].columns = untransformedColumns;
              response[columns].result = callbacks.byGlobalUpdate(callbacks.query(transformedColumns).join(' '), sqlValues);
              continue;
            }
            else {
              // To reuse WHERE next: the query (an ID or a criteria object such as { where }) is processed as the column value.
              // Keeping the { query } wrapper would hide "where" and run the UPDATE over every row.
              columnsValue = columnsValue.query;
            }
          }
        }

        transformedColumns = transformedColumns || cleanColumns.join(', ');
        response[columns].columns = untransformedColumns || transformedColumns;

        try {
          let sqlQuery = callbacks.query(transformedColumns);
          // A criteria object sets it to run its query in "default" (declared here because "default" reads it too)
          let byTruthyEnding = false;

          if (!columnsValue) {
            columnsValue = false;
          }

          switch (typeof columnsValue) {
            case 'bigint':
              // postMessage keeps a BigInt, which is an ID like the same number (0n, falsy like 0, selects no row).
              // Its range is checked before converting it: Number() rounds values above Number.MAX_SAFE_INTEGER.
              if (columnsValue < 1 || columnsValue > _auto_id_limit) {
                response[columns].error = 'Wrong ID (' + columnsValue + ').';
                continue;
              }
              // Intentional fallthrough

            case 'string':
              columnsValue = Number(columnsValue);
              // Intentional fallthrough

            case 'number':
              if (isNaN(columnsValue) || columnsValue < 1 || columnsValue > _auto_id_limit) {
                response[columns].error = 'Wrong ID (' + columnsValue + ').';
                continue;
              }
              sqlValues.push(columnsValue);
              sqlQuery = sqlQuery.concat(['WHERE', '"' + _auto_id_varName + '"', '=', '?']);
              response[columns].result = callbacks.byAutoId(sqlQuery.join(' '), sqlValues);
            break;

            case 'object':
              // Only a plain object is a criteria object. Other objects that postMessage can send (an array, a typed
              // array, a Date, a Map...) select no rows: an array with elements used to read every row in .get().
              if (Object.prototype.toString.call(columnsValue) !== '[object Object]') {
                response[columns].error = 'Wrong ID (' + columnsValue + ').';
                break;
              }

              const criteriaKeys = Object.keys(columnsValue);
              if (criteriaKeys.length) {
                const count = columnsValue.count === true;
                const countSupported = count && countSupportedQueries.indexOf(sqlMainQuery) !== -1;
                const countUnsupported = count && countSupportedQueries.indexOf(sqlMainQuery) === -1;

                if (countUnsupported) {
                  response[columns].error = 'COUNT unsupported in this query.';
                  break;
                }

                if (countSupported) {
                  const distinct = columnsValue.distinct === true;
                  if (cleanColumns.length > 1) {
                    response[columns].error = 'COUNT accepts only one column or "*" (' + columns + ').';
                    break;
                  }
                  if (distinct && allColumnsDetected) {
                    response[columns].error = 'COUNT with "distinct" requires a column instead of "*".';
                    break;
                  }
                  sqlQuery[1] = 'COUNT(' + (distinct ? 'DISTINCT ' : '') + sqlQuery[1] + ')';
                }

                let where = columnsValue.where;
                let whereIgnored = '';
                const whereSupported = where && whereSupportedQueries.indexOf(sqlMainQuery) !== -1;
                const whereUnsupported = where && whereSupportedQueries.indexOf(sqlMainQuery) === -1;

                if (whereUnsupported) {
                  response[columns].error = 'WHERE unsupported in this query.';
                  break;
                }

                if (whereSupported) {
                  switch (typeof where) {
                    case 'string':
                      where = where.trim();
                      if (where) {
                        sqlQuery.push('WHERE');
                        sqlQuery.push(where);
                      }
                      else {
                        where = false;
                      }
                    break;
                    case 'object':
                      const whereKeys = Object.keys(where);
                      if (!whereKeys.length) {
                        where = false;
                      }
                      else {
                        const privateLogicalAgrupations = ['AND', 'OR', 'NOT'];

                        for (var i = 0, ic = 0; i < whereKeys.length; i++) {
                          let whereKey = cleanName(whereKeys[i], 'columnName', '').trim();
                          let whereKeyValue = where[whereKeys[i]];
                          const whereConditions = ic;
                          if (whereKey && privateLogicalAgrupations.indexOf(whereKey.toUpperCase()) === -1) {
                            switch (typeof whereKeyValue) {
                              case 'number':
                              case 'boolean':
                              case 'string':
                              // postMessage keeps a BigInt: a simple value too, bound as a 64-bit integer
                              case 'bigint':
                                sqlQuery.push(ic ? 'AND' : 'WHERE');
                                sqlQuery.push('"' + whereKey + '"');
                                ic++;

                                sqlQuery.push('=');
                                sqlQuery.push('?');
                                sqlValues.push(whereKeyValue);
                              break;
                              case 'undefined':
                                // Read as NULL, a variable that was never assigned would select (or delete) other rows
                                throw new Error('Undefined value (' + whereKey + ') in a "where" object; use null for "IS NULL".');
                              case 'object':
                                if (!whereKeyValue) {
                                  sqlQuery.push(ic ? 'AND' : 'WHERE');
                                  sqlQuery.push('"' + whereKey + '"');
                                  ic++;

                                  sqlQuery.push('IS NULL');
                                  break;
                                }

                                const privateComparingExpressions = [
                                  '=', '==', '!=', '<>', '>', '<', '<=', '>=',
                                  'IS', 'IS NOT', 'IS DISTINCT FROM', 'IS NOT DISTINCT FROM',
                                  'BETWEEN', 'NOT BETWEEN', 'IN', 'NOT IN',
                                  'LIKE', 'NOT LIKE', 'GLOB', 'NOT GLOB',
                                  '&', '|', '<<', '>>', '||'
                                ];
                                // Operators that would put their value into the SQL as raw text, or that cannot be
                                // written as "column operator value". Raw SQL stays available with "where" as a string.
                                const privateRejectedExpressions = ['AND', 'OR', 'NOT', 'EXISTS', 'NOT EXISTS', '~'];

                                const currentKeys = Object.keys(whereKeyValue);
                                if (!currentKeys.length) { break; }

                                for (var j = 0, jc = 0; j < currentKeys.length; j++) {
                                  let currentKey = currentKeys[j].trim();
                                  let currentKeyValue = whereKeyValue[currentKeys[j]];
                                  if (currentKey && privateRejectedExpressions.indexOf(currentKey.toUpperCase()) !== -1) {
                                    throw new Error('Unsupported operator (' + currentKey.toUpperCase() + ') in a "where" object; write that condition with "where" as a string.');
                                  }
                                  if (!currentKey || privateComparingExpressions.indexOf(currentKey.toUpperCase()) === -1) {
                                    whereIgnored = whereIgnored || whereKeys[i] + ' ' + currentKeys[j];
                                    continue;
                                  }
                                  // Case-insensitive operators: 'in' works like 'IN'
                                  currentKey = currentKey.toUpperCase();
                                  // Also inside the list of IN or the limits of BETWEEN
                                  if (typeof currentKeyValue === 'undefined' || (Array.isArray(currentKeyValue) && currentKeyValue.includes(undefined))) {
                                    throw new Error('Undefined value (' + whereKey + ' ' + currentKey + ') in a "where" object; use null for NULL.');
                                  }

                                  if (!jc) {
                                    sqlQuery.push(ic ? 'AND' : 'WHERE');
                                  }
                                  else {
                                    sqlQuery.push('AND');
                                  }

                                  sqlQuery.push('"' + whereKey + '"');
                                  jc++;
                                  ic++;

                                  switch (currentKey) {
                                    case 'IS':
                                    case 'IS NOT':
                                      sqlQuery.push(currentKey);
                                      if (currentKeyValue === null) {
                                        sqlQuery.push('NULL');
                                      }
                                      else {
                                        sqlQuery.push('?');
                                        sqlValues.push(currentKeyValue);
                                      }
                                    break;
                                    case 'IN':
                                    case 'NOT IN':
                                      sqlQuery.push(currentKey);
                                      sqlQuery.push('(');
                                      if (Array.isArray(currentKeyValue)) {
                                        for (var k = 0; k < currentKeyValue.length; k++) {
                                          if (k) { sqlQuery.push(','); }
                                          sqlQuery.push('?');
                                          sqlValues.push(currentKeyValue[k]);
                                        }
                                      }
                                      else {
                                        // A single value, also null: as in SQL, "IN (NULL)" and "NOT IN (NULL)" select
                                        // no row. Read as an empty list, 'NOT IN': null selected (or deleted) every row.
                                        sqlQuery.push('?');
                                        sqlValues.push(currentKeyValue);
                                      }
                                      sqlQuery.push(')');
                                    break;
                                    case 'BETWEEN':
                                    case 'NOT BETWEEN':
                                      // [min, max]: "column BETWEEN ? AND ?"
                                      if (!Array.isArray(currentKeyValue) || currentKeyValue.length !== 2) {
                                        throw new Error(currentKey + ' requires an array of two values.');
                                      }
                                      sqlQuery.push(currentKey);
                                      sqlQuery.push('?');
                                      sqlQuery.push('AND');
                                      sqlQuery.push('?');
                                      sqlValues.push(currentKeyValue[0]);
                                      sqlValues.push(currentKeyValue[1]);
                                    break;
                                    default:
                                      sqlQuery.push(currentKey);
                                      sqlQuery.push('?');
                                      sqlValues.push(currentKeyValue);
                                  }
                                }
                              break;
                            }
                          }
                          if (ic === whereConditions) {
                            whereIgnored = whereIgnored || whereKeys[i] || "''";
                          }
                        }
                      }
                    break;
                    default:
                      where = false;
                  }
                }

                // A criteria object for UPDATE/DELETE that produced no condition (no "where", empty object,
                // invalid operators...) must not silently affect every row of the table. Affecting every row
                // stays explicit: "true" in DELETE, or no "query" in UPDATE.
                const whereDestructiveQuery = sqlMainQuery === 'UPDATE' || sqlMainQuery === 'DELETE';
                if (whereDestructiveQuery && sqlQuery.indexOf('WHERE') === -1) {
                  response[columns].error = 'WHERE produced no conditions; ' + sqlMainQuery + ' was not executed to protect the whole table.';
                  break;
                }

                // Without one of its conditions, the query would affect more rows than the ones requested
                if (whereDestructiveQuery && whereIgnored) {
                  response[columns].error = 'Condition ignored in "where" (' + whereIgnored + '); ' + sqlMainQuery + ' was not executed.';
                  break;
                }

                const limit = typeof columnsValue.limit !== 'undefined';
                const limitSupported = limit && limitSupportedQueries.indexOf(sqlMainQuery) !== -1;
                const limitUnsupported = limit && limitSupportedQueries.indexOf(sqlMainQuery) === -1;

                if (limitUnsupported) {
                  response[columns].error = 'LIMIT unsupported in this query.';
                  break;
                }

                const limitValue = limitSupported ? cleanLimit(columnsValue.limit) : 0;
                if (limitValue === null) {
                  response[columns].error = 'Wrong LIMIT (' + columnsValue.limit + ').';
                  break;
                }

                if (countSupported) {
                  response[columns].result = callbacks.byCount(sqlQuery.join(' '), sqlValues);
                  break;
                }

                if (limitSupported) {
                  // In its own line: "where" as a string can end with a comment (--)
                  sqlQuery.push('\nLIMIT');
                  sqlQuery.push('?');
                  sqlValues.push(limitValue);

                  response[columns].result = callbacks.byLimit(sqlQuery.join(' '), sqlValues);
                  break;
                }

                byTruthyEnding = true;
              }
              else {
                response[columns].error = 'Empty criteria object; nothing was executed.';
              }

            if (!byTruthyEnding) {
              break;
            }

            default:
              // Only true selects every row; a criteria object arrives here with its WHERE (if any) already built.
              // Any other truthy value is not a selector, so a value of an unexpected type never runs over every row.
              if (columnsValue === true || byTruthyEnding) {
                response[columns].result = callbacks.byTruthyEnding(sqlQuery.join(' '), sqlValues);
                break;
              }

              if (columnsValue) {
                response[columns].error = 'Wrong ID (' + String(columnsValue) + ').';
                break;
              }

              response[columns].result = [];
            break;
          }
        }
        catch (e) {
          response[columns].error = e.message;
        }
      }
    }
    catch (e) {
      response.error = e.message;
      throw e;
    }
  }
}
