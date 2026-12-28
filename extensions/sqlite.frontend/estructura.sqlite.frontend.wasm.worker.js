/*!
Estructura / SQLite Frontend extension v1.24.3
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

const _auto_id = '_auto_id';
const _auto_id_limit = Number.MAX_SAFE_INTEGER;
const _default_names = { db: '_default_db', table: '_default_table', columnName: '_default_column', columnType: 'TEXT' };
const _logical_operators = ['AND', 'OR', 'NOT'];
const _operators = [
  '=', '==', '!=', '<>', '>', '<', '<=', '>=',
  'IS', 'IS NOT', 'IS DISTINCT FROM', 'IS NOT DISTINCT FROM',
  'BETWEEN', 'NOT BETWEEN', 'IN', 'NOT IN',
  'LIKE', 'NOT LIKE', 'GLOB', 'NOT GLOB',
  '&', '|', '<<', '>>', '||'
];
// They would put their value into the SQL as raw text, or cannot be written as "column operator value"
const _rejected_operators = [..._logical_operators, 'EXISTS', 'NOT EXISTS', '~'];

// Name -> { db, tables, undone }, with "tables" as name -> its known columns. The maps have no prototype: "constructor"
// and "__proto__" are valid names
const dbs = Object.create(null);

let currentDb = _default_names.db;
let currentTable = _default_names.table;
let startError = '';
let sqlite;

// A .db(), an .open() or a .table() that failed: { id, error }. The requests that the page sent before it received that
// error (see sentBefore) fail as well, instead of running on the previous database or table, or of waiting again for a
// locked database (seconds each)
const failedDbs = Object.create(null); // by name: the ones that could not be opened, or loaded with .open()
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

// One after another: an .open() that writes to OPFS (asynchronous) finishes before the next request runs
let messageQueue = Promise.resolve();

self.onmessage = function (e) {
  messageQueue = messageQueue
    .then(function () { return processMessage(e); })
    .catch(function (error) { console.error('SQLite worker:', error); });
};

function processMessage(e) {
  const data = e.data;
  const response = Object.create(null);
  response.id = data.id;

  if (startError || !sqlite) {
    response.error = startError || 'SQLite not initialized yet.';
    return postMessage(response);
  }

  const selectedTable = data.table ? cleanName(data.table, 'table') : '';
  let isTableSelected = false;
  let opening;

  try {
    opening = execute();
  }
  catch (e) {
    // A .table() that fails, for its name (reserved by SQLite) or for its database, does not replace the active one
    if (selectedTable && !isTableSelected) {
      failedTable = { id: data.id, name: selectedTable, error: e.message };
    }
    response.error = e.message;
  }
  return opening ? opening.then(finish) : finish();

  function finish() {
    response.done = Date.now();
    postMessage(response);
  }

  // Runs a part of the request. Its error is the one of that part of the response, and also the general one
  function run(name, fn) {
    const part = response[name] = Object.create(null);
    try {
      return fn(part);
    }
    catch (e) {
      part.error = e.message;
      throw e;
    }
  }

  // Returns a promise only for an .open() that writes to OPFS
  function execute() {
    if (data.db) {
      currentDb = cleanName(data.db, 'db');
      failedOpen = null;
    }

    // They do not open the active database: .close() would reopen one that was already closed
    if (data.close) {
      return run('close', part => closeDb(data.close, part));
    }
    if (data.open) {
      return loadDb(data, response);
    }

    const opened = run('db', function (part) {
      // .save() with the name of an open database does not need the active one, which could be locked
      const savedName = data.save ? cleanName(data.save, 'db', '') : '';
      const isSavedOpen = !!dbs[savedName];
      const name = isSavedOpen ? savedName : currentDb;

      const failure = [isSavedOpen ? null : failedOpen, failedDbs[name]].find(failed => sentBefore(data, failed));
      if (failure) {
        throw new Error(failure.error);
      }

      const found = dbs[name] || selectDb(name, data.id);
      response.opfs = !!sqlite.oo1.OpfsDb && found.db instanceof sqlite.oo1.OpfsDb;
      part.name = currentDb;
      return found;
    });

    if (data.sql) {
      run('sql', function (part) { part.result = runSql(data.sql, opened); });
      return;
    }

    // Before the active table is created below: exporting a database does not change it
    if (data.save) {
      run('save', function (part) {
        part.data = new Blob([sqlite.capi.sqlite3_js_db_export(opened.db)], { type: 'application/x-sqlite3' });
        part.name = cleanName(data.save, 'db', currentDb);
      });
      return;
    }

    if (!selectedTable && sentBefore(data, failedTable)) {
      // .db() alone: the database is selected, but the previous table is not created in it
      if (!['column', 'row', 'get', 'set', 'del'].some(method => data[method] !== undefined)) {
        return;
      }
      run('table', function () {
        throw new Error('Table "' + failedTable.name + '" could not be selected (' + failedTable.error + '); this request was sent before that error was received and was not executed.');
      });
    }

    const table = selectedTable || currentTable;
    run('table', function (part) {
      if (!opened.tables[table]) {
        opened.db.exec('CREATE TABLE IF NOT EXISTS "' + table + '" (' + _auto_id + ' INTEGER PRIMARY KEY AUTOINCREMENT)');
        opened.tables[table] = Object.create(null);
      }
      part.name = table;
    });

    if (selectedTable) {
      currentTable = selectedTable;
      failedTable = null;
      isTableSelected = true;
    }

    if (data.column !== undefined) {
      run('column', part => addColumn(asObject(data.column, { name: data.column }), table, opened, part));
    }

    const row = asObject(data.row, {});
    if (Object.keys(row).length) {
      run('row', function (part) { part.id = insertRow(row, table, opened); });
    }

    [['get', 'SELECT'], ['set', 'UPDATE'], ['del', 'DELETE']].forEach(function ([method, type]) {
      if (data[method] !== undefined) {
        run(method, part => runQueries(type, table, opened, asObject(data[method], {}), part));
      }
    });
  }
}

function asObject(value, other) {
  return value && typeof value === 'object' ? value : other;
}

function isPlainObject(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}

function closeDb(dbName, part) {
  part.db = dbName;
  if (typeof dbName !== 'string' || !dbName.trim()) {
    throw new Error('DB name not a string.');
  }

  // Without the default name: a name without valid characters ('---') must not close _default_db
  const name = cleanName(dbName, 'db', '');
  if (!name) {
    throw new Error('Invalid DB name.');
  }

  if (!dbs[name]) {
    return;
  }
  try {
    dbs[name].db.close();
    delete dbs[name];
    part.name = name;
  }
  catch (e) {
    part.close = e.message;
  }
}

// .open(): replaces a database with the one of the bytes received
function loadDb(data, response) {
  const part = response.open = Object.create(null);
  let name = '';

  function failed(e) {
    failedOpen = {
      id: data.id,
      error: 'The DB of .open() could not be loaded (' + e.message + '); this request was sent before that error was received and was not executed.'
    };
    if (name) {
      failedDbs[name] = failedOpen;
    }
    part.error = e.message;
  }

  function loaded() {
    dbs[name] = { db: openDb(name), tables: Object.create(null) };
    currentDb = name;
    failedOpen = null;
    delete failedDbs[name];
    part.name = name;
  }

  try {
    part.db = data.open.name;

    // The page could not send the data, and sent the error in their place (see _sqlite_send in its script)
    if (data.sendError) {
      throw new Error(data.sendError);
    }

    // Without the default name, which would replace _default_db. Nor a name that keeps nothing before its first dot:
    // '数据.db' and '文件.db' would both be '.db', and one would replace the other
    const cleanDbName = cleanName(part.db, 'db', '');
    const stem = cleanDbName ? part.db.split('.')[0] : '';
    if (!cleanDbName || (stem && !cleanName(stem, 'db', ''))) {
      throw new Error('Invalid DB name.');
    }
    name = cleanDbName;

    const bytes = data.open.data;
    if (!(bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes)) || !bytes.byteLength) {
      throw new Error('DB data not found.');
    }

    // Invalid data does not close an open database nor change the active one
    response.opfs = !!sqlite.oo1.OpfsDb;
    const dbContent = checkedDb(ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes));

    // Its file must be released before it is overwritten
    if (dbs[name]) {
      try {
        dbs[name].db.close();
        delete dbs[name];
      }
      catch (e) {
        part.close = e.message;
      }
    }

    if (response.opfs) {
      return writeToOpfs(name, dbContent).then(loaded).catch(function (e) {
        failed(e);
        response.error = e.message;
      });
    }

    // The file system in memory where .db() creates its databases when there is no OPFS
    sqlite.capi.sqlite3_js_posix_create_file(name, dbContent);
    loaded();
  }
  catch (e) {
    failed(e);
    throw e;
  }
}

// Opens a database. Nothing is registered when it fails: a request sent after that error tries to open it again
function selectDb(name, id) {
  try {
    dbs[name] = { db: openDb(name), tables: Object.create(null) };
  }
  catch (e) {
    failedDbs[name] = { id: id, error: e.message };
    throw e;
  }
  delete failedDbs[name];
  return dbs[name];
}

function runSql(sql, opened) {
  const db = opened.db;
  const inTransaction = () => !sqlite.capi.sqlite3_get_autocommit(db.pointer);

  // exec() adds each statement to "saveSql" before running it. The last one that finds no transaction open is the one
  // that opens the transaction of this SQL, if it is not of an earlier request
  let opener = '';
  const statements = [];
  statements.push = function (statement) {
    if (!inTransaction()) { opener = statement; }
    // A second SAVEPOINT with the same name: ROLLBACK TO it would not undo what the first one did (see withUndone)
    else if (statement === opener) { opener = 'BEGIN'; }
  };

  try {
    return db.exec({ sql: withUndone(sql, opened, inTransaction()), returnValue: 'resultRows', rowMode: 'object', saveSql: statements });
  }
  catch (e) {
    // SQL that opens a transaction and fails before closing it: left open, it would include all that comes next, and
    // lock the database for the other tabs. SQLite has already undone it in some errors (without space, "INSERT OR
    // ROLLBACK"), which are never SQLITE_ERROR: that one, without a transaction open, is of a statement after the
    // COMMIT that was not compiled
    const isSavepoint = firstKeyword(opener) === 'SAVEPOINT';
    if ((isSavepoint || firstKeyword(opener) === 'BEGIN') && (inTransaction() || (e.resultCode & 0xff) !== sqlite.capi.SQLITE_ERROR)) {
      try {
        if (inTransaction()) { db.exec('ROLLBACK'); }
        opened.undone = { changes: db.changes(true), opener: isSavepoint ? opener : 'BEGIN' };
      }
      catch (e2) {}
    }
    throw e;
  }
  finally {
    // It can have changed the schema, even when a later statement fails: .table() and .column() check it again
    opened.tables = Object.create(null);
  }
}

// The transaction of an SQL that failed is already undone (see runSql), but the page can undo it as well when it
// receives the error, with ROLLBACK or ROLLBACK TO. SQLite would reject it, because no transaction is open, and that
// error would hide the first one: the transaction is opened again before it, empty. Not if the page has opened another
// one or something was written in the meantime: it is stored, and the page has to know that it is not undone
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
// single regular expression would try every combination of the comments of a long header
function firstKeyword(sql) {
  let ignored;
  while ((ignored = /^(?:[\s;]+|--[^\n]*|\/\*[^]*?(?:\*\/|$))/.exec(sql))) {
    sql = sql.slice(ignored[0].length);
  }
  return /^\w*/.exec(sql)[0].toUpperCase();
}

function addColumn(column, table, opened, part) {
  const name = cleanName(column.name, 'columnName');
  try {
    const type = cleanName(column.type, 'columnType');
    if (!opened.tables[table][name]) {
      try {
        opened.db.exec('ALTER TABLE "' + table + '" ADD COLUMN "' + name + '" ' + type);
      }
      catch (e) {
        if (e.message.indexOf('duplicate column name') === -1) {
          throw e;
        }
      }
      opened.tables[table][name] = true;
    }
    part.name = name;
    part.type = type;
  }
  catch (e) {
    opened.tables = Object.create(null); // see sqlQuery
    throw e;
  }
}

// Returns the ID of the new row
function insertRow(row, table, opened) {
  const keys = Object.keys(row);
  const used = new Set();
  const columns = keys.map(function (key) {
    // Without the default name: a key without valid characters ('---') must not insert into _default_column
    const column = cleanName(key, 'columnName', '');
    if (!column) {
      throw new Error('Invalid column name (' + key + ').');
    }
    // SQLite would keep only one of the values of a repeated column ('a-b' and 'ab', or 'ab' and 'AB')
    if (used.has(column.toLowerCase())) {
      throw new Error('Duplicate column (' + column + ').');
    }
    used.add(column.toLowerCase());
    return '"' + column + '"';
  });

  const sql = 'INSERT INTO "' + table + '" (' + columns.join(', ') + ') VALUES (' + columns.map(() => '?').join(', ') + ')';
  sqlQuery(opened, sql, keys.map(key => row[key]), statement => statement.step());
  return opened.db.selectValue('SELECT last_insert_rowid()');
}

// Opens a database in OPFS, or in memory only when OPFS is not available. With OPFS, one that cannot be opened (locked
// by another tab) is an error: an empty one in memory would hide the stored data and lose what is written to it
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
function checkedDb(bytes) {
  const size = bytes.byteLength;
  const db = new sqlite.oo1.DB();
  try {
    const dbData = sqlite.wasm.allocFromTypedArray(bytes);

    // A database in WAL mode cannot be opened here nor in OPFS: its header is changed to the default mode, as
    // importDb() of sqlite-wasm does (in this copy: the data of the page could be in shared memory)
    if (bytes[18] === 2 && bytes[19] === 2) {
      sqlite.wasm.poke8(dbData + 18, 1);
      sqlite.wasm.poke8(dbData + 19, 1);
    }

    const flags = sqlite.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite.capi.SQLITE_DESERIALIZE_RESIZEABLE;
    if (sqlite.capi.sqlite3_deserialize(db.pointer, 'main', dbData, size, size, flags) !== 0) {
      throw new Error('DB deserialize error.');
    }

    // sqlite3_deserialize() does not validate the bytes: reading the schema does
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

// Before a database replaces the one of a file, already locked by its access handle:
// - The space that it needs is taken: if there is not enough, the file keeps the previous database.
// - The tabs that have it open compare its change counter (24) and its schema version (40) to know if what they keep in
//   memory is still valid: the new ones are greater than the previous ones. The counter is also in 92, when the header is
//   up to date.
// - The journal that a tab left when it was closed in the middle of a transaction is removed: SQLite would restore its
//   pages over the new content.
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

// Locks a file. If another tab is using it, tries again for some seconds, as SQLite does when it opens a database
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

// Writes a database to a file of OPFS
function writeToOpfs(name, dbContent) {
  let directory;
  let writing = false;

  return navigator.storage.getDirectory()
    .catch(function () {
      throw new Error('OPFS storage directory not available.');
    })
    .then(function (root) {
      directory = root;
      return directory.getFileHandle(name, { create: true });
    })
    .then(function (fileHandle) {
      return lockFile(fileHandle, 20)
        .catch(function (e) {
          throw e.name === 'NoModificationAllowedError' ? new Error('"' + name + '" already open.') : e;
        });
    })
    .then(function (accessHandle) {
      return Promise.resolve()
        .then(function () { return prepareReplacement(directory, name, accessHandle, dbContent); })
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
          // It locks the file until the Worker ends, also if a step fails
          try { accessHandle.close(); }
          catch (e) {}
        });
    })
    .catch(function (e) {
      // Firefox leaves the message of some errors empty (without space, for example), and the page would take it for no
      // error
      const error = e.message ? e : new Error(e.name || String(e));
      if (!writing) {
        throw error;
      }
      // A partly written file would later open as a truncated database
      return Promise.resolve()
        .then(function () { return directory.removeEntry(name); })
        .then(function () { throw error; }, function () { throw error; });
    });
}

// Whether the page sent this request before it received the response of the failed one: "seen" is the id of the last
// response that it had received by then. Without those numbers (another client of this Worker), the request runs as
// usual
function sentBefore(data, failure) {
  return !!failure && typeof data.seen === 'number' && typeof failure.id === 'number' && data.seen < failure.id;
}

// "_default" takes the place of a text without valid characters
function cleanName(str, type, _default = _default_names[type]) {
  str = typeof str === 'string' ? str : '';
  if (type !== 'columnType') {
    return str.replace(type === 'db' ? /[^a-zA-Z0-9_.]/g : /[^a-zA-Z0-9_]/g, '') || _default;
  }

  // Removing the other characters would change the definition without notice ('DEFAULT -1' would be 'DEFAULT 1')
  if (/[^a-zA-Z0-9\s(),+\-._]/.test(str)) {
    throw new Error('Unsupported characters in column type (' + str + ').');
  }
  // In capital letters, except the word after DEFAULT, which is a text ("DEFAULT pending"). "--" would start a comment
  return str
    .replace(/(\bdefault\s+)([a-z_]\w*)|[a-z]+/gi, (match, keyword, word) => word ? keyword.toUpperCase() + word : match.toUpperCase())
    .replace(/-(?=-)/g, '- ') || _default;
}

// LIMIT: an integer from 0 to Number.MAX_SAFE_INTEGER, as a number or a numeric string; null for any other value
function cleanLimit(value) {
  const limit = typeof value === 'string' && value.trim() ? Number(value) : value;
  return Number.isSafeInteger(limit) && limit >= 0 ? limit : null;
}

// Runs a query with its values as parameters: "read" receives the statement and returns the result
function sqlQuery(opened, query, values, read) {
  let statement;
  try {
    statement = opened.db.prepare(query);
    // sqlite-wasm rejects an empty array for a statement without parameters
    if (values.length) {
      // SQLite would store it as NULL: a wrong conversion, such as Number('12,5'), would empty the column without
      // notice
      if (values.some(Number.isNaN)) {
        throw new Error('Unsupported value (NaN); use null for NULL.');
      }
      statement.bind(values);
      // sqlite-wasm passes any number without decimals as a 64-bit integer: from 2^63 on, SQLite would receive another
      // one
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

function readRows(statement) {
  const rows = [];
  let columns;
  while (statement.step()) {
    columns = columns || statement.getColumnNames();
    const row = Object.create(null);
    columns.forEach(function (column, index) { row[column] = statement.get(index); });
    rows.push(row);
  }
  return rows;
}

function readValue(statement) {
  return statement.step() ? statement.get(0) : undefined;
}

// The queries of .get(), .set() and .del(): one for each key of "data", which is a column or several separated by
// commas
function runQueries(type, table, opened, data, response) {
  function readChanges(statement) {
    statement.step();
    return opened.db.changes();
  }

  Object.keys(data).forEach(function (columns) {
    const part = response[columns] = Object.create(null);
    let query = null;
    try {
      query = buildQuery(type, table, columns, data[columns], part);
      part.result = query.sql ? sqlQuery(opened, query.sql, query.values, type !== 'SELECT' ? readChanges : query.isCount ? readValue : readRows) : [];
    }
    catch (e) {
      // An UPDATE of every row that fails stops the request
      if (query && query.isGlobal) {
        throw e;
      }
      part.error = e.message;
    }
  });
}

// Returns { sql, values, isCount, isGlobal }, without "sql" if the value selects no row. Every row is only selected
// with true or, in an UPDATE, without "query" ("isGlobal"): a value of an unexpected type is an error
function buildQuery(type, table, columns, value, part) {
  const names = columns.trim().split(/\s*,+\s*/);
  const isAllColumns = names.includes('*');
  if (isAllColumns && type !== 'SELECT') {
    throw new Error('Unsupported columns (*) for ' + type);
  }

  const cleanNames = names.map(name => name === '*' ? name : cleanName(name, 'columnName', '')).filter(Boolean).map(name => name === '*' ? name : '"' + name + '"');
  const columnList = cleanNames.join(', ');
  if (!columnList) {
    throw new Error('Columns (' + columns + ') results in an empty string.');
  }

  const values = [];
  let isGlobal = false;
  if (type === 'UPDATE') {
    // One of the columns would not be written, without notice
    if (cleanNames.length < names.filter(Boolean).length) {
      throw new Error('Invalid column name in (' + columns + '); UPDATE was not executed.');
    }
    // SQLite would store it as NULL: a variable that was never assigned would empty the column in every row
    if (value === undefined) {
      throw new Error('Undefined value (' + columnList + '); use null to write NULL. UPDATE was not executed.');
    }

    // Only a plain object is the { set, query } form: a Date, an array or a Uint8Array are the value itself. A key
    // misplaced or misspelled there ("where", "qurey") would leave the UPDATE without its filter
    const form = isPlainObject(value) ? value : { set: value };
    const unknown = Object.keys(form).filter(key => key !== 'set' && key !== 'query');
    if (unknown.length) {
      throw new Error('Unknown key (' + unknown.join(', ') + ') in the { set, query } object; UPDATE was not executed.');
    }
    if (form.set === undefined) {
      throw new Error('Missing "set" in the { set, query } object; UPDATE was not executed.');
    }

    cleanNames.forEach(function () { values.push(form.set); });
    isGlobal = form.query === undefined;
    value = isGlobal || form.query;
  }
  part.columns = columnList;

  if (!value) {
    return {};
  }

  let selected = columnList;
  let filter = '';
  let isCount = false;

  if (typeof value === 'object') {
    // An array, a Date or a Map select no rows
    if (!isPlainObject(value)) {
      throw new Error('Wrong ID (' + value + ').');
    }
    if (!Object.keys(value).length) {
      throw new Error('Empty criteria object; nothing was executed.');
    }

    isCount = value.count === true;
    if (isCount) {
      if (type !== 'SELECT') {
        throw new Error('COUNT unsupported in this query.');
      }
      if (cleanNames.length > 1) {
        throw new Error('COUNT accepts only one column or "*" (' + columns + ').');
      }
      if (value.distinct === true && isAllColumns) {
        throw new Error('COUNT with "distinct" requires a column instead of "*".');
      }
      selected = 'COUNT(' + (value.distinct === true ? 'DISTINCT ' : '') + columnList + ')';
    }

    const where = whereConditions(value.where, values);
    if (type !== 'SELECT') {
      if (!where.sql) {
        throw new Error('WHERE produced no conditions; ' + type + ' was not executed to protect the whole table.');
      }
      // Without one of its conditions, it would change more rows than the ones requested
      if (where.ignored) {
        throw new Error('Condition ignored in "where" (' + where.ignored + '); ' + type + ' was not executed.');
      }
    }
    filter = where.sql && ' WHERE ' + where.sql;

    if (value.limit !== undefined) {
      if (type !== 'SELECT') {
        throw new Error('LIMIT unsupported in this query.');
      }
      const limit = cleanLimit(value.limit);
      if (limit === null) {
        throw new Error('Wrong LIMIT (' + value.limit + ').');
      }
      if (!isCount) {
        // In its own line: "where" as a string can end with a comment (--)
        filter += '\nLIMIT ?';
        values.push(limit);
      }
    }
  }
  else if (value !== true) {
    // postMessage() keeps a BigInt, which is an ID like the same number: Number() would round one out of range
    const id = typeof value === 'bigint' && (value < 1 || value > _auto_id_limit) ? value : Number(value);
    if (!(id >= 1 && id <= _auto_id_limit)) {
      throw new Error('Wrong ID (' + id + ').');
    }
    filter = ' WHERE "' + _auto_id + '" = ?';
    values.push(id);
  }

  const target = '"' + table + '"';
  const query = {
    SELECT: 'SELECT ' + selected + ' FROM ' + target,
    UPDATE: 'UPDATE ' + target + ' SET ' + cleanNames.map(name => name + ' = ?').join(', '),
    DELETE: 'DELETE FROM ' + target
  }[type];
  return { sql: query + filter, values: values, isCount: isCount, isGlobal: isGlobal };
}

// The conditions of "where", a text or an object: { sql, ignored }, with the first one of the object that is not valid.
// The values of the object are added to "values"
function whereConditions(where, values) {
  if (typeof where === 'string') {
    return { sql: where.trim(), ignored: '' };
  }

  const conditions = [];
  let ignored = '';
  const source = asObject(where, {});
  Object.keys(source).forEach(function (key) {
    const column = cleanName(key, 'columnName', '');
    const value = source[key];
    const count = conditions.length;

    if (column && !_logical_operators.includes(column.toUpperCase())) {
      // Read as NULL, a variable that was never assigned would select (or delete) other rows
      if (value === undefined) {
        throw new Error('Undefined value (' + column + ') in a "where" object; use null for "IS NULL".');
      }
      if (value === null) {
        conditions.push('"' + column + '" IS NULL');
      }
      else if (typeof value === 'object') {
        Object.keys(value).forEach(function (text) {
          const operator = text.trim().toUpperCase();
          if (_rejected_operators.includes(operator)) {
            throw new Error('Unsupported operator (' + operator + ') in a "where" object; write that condition with "where" as a string.');
          }
          if (_operators.includes(operator)) {
            conditions.push('"' + column + '" ' + operator + ' ' + operand(column, operator, value[text], values));
          }
          else {
            ignored = ignored || key + ' ' + text;
          }
        });
      }
      else {
        conditions.push('"' + column + '" = ?');
        values.push(value);
      }
    }
    if (conditions.length === count) {
      ignored = ignored || key || "''";
    }
  });
  return { sql: conditions.join(' AND '), ignored: ignored };
}

// What goes after an operator. Its values are added to "values"
function operand(column, operator, value, values) {
  if (value === undefined || (Array.isArray(value) && value.includes(undefined))) {
    throw new Error('Undefined value (' + column + ' ' + operator + ') in a "where" object; use null for NULL.');
  }

  switch (operator) {
    case 'IS':
    case 'IS NOT':
      if (value === null) {
        return 'NULL';
      }
      break;
    case 'IN':
    case 'NOT IN': {
      // A single value too, also null: as in SQL, "NOT IN (NULL)" selects no row, and an empty list would select all
      const list = Array.isArray(value) ? value : [value];
      list.forEach(function (item) { values.push(item); });
      return '(' + list.map(() => '?').join(', ') + ')';
    }
    case 'BETWEEN':
    case 'NOT BETWEEN':
      if (!Array.isArray(value) || value.length !== 2) {
        throw new Error(operator + ' requires an array of two values.');
      }
      values.push(value[0], value[1]);
      return '? AND ?';
  }
  values.push(value);
  return '?';
}
