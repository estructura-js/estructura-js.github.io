/*
Estructura / SQLite Frontend extension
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

sqlite3InitModule()
.then(function (sqlite3) {
  sqlite = sqlite3;
  postMessage({ sqlite: true });
})
.catch(function (error) {
  startError = error.message;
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

function processMessage(e){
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

  let db;

  response_execution: {
    sqlite_execution: {
      try {
        if (data.db) {
          currentDb = cleanName(data.db, 'db');
        }

        data.db = currentDb;

        // .close() opens nothing: opening the active database here would reopen one that was already closed
        if (data.db && !data.open && !data.close) {
          response.db = Object.create(null);
          try {
            if (!dbs[data.db]){
              try {
                db = new sqlite.oo1.OpfsDb(data.db);
                response.opfs = true;
              }
              catch (e) {
                db = new sqlite.oo1.DB(data.db);
                response.opfs = false;
              }

              dbs[data.db] = { db: db, tables: Object.create(null) };
            }
            else {
              db = dbs[data.db].db;
              try {
                response.opfs = db instanceof sqlite.oo1.OpfsDb;
              }
              catch (e) {
                response.opfs = false;
              }
            }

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
          try {
            response.open.db = data.open.name;

            const openDbName = cleanName(response.open.db, 'db');

            // Validated first: invalid data must not close an open database nor change the active one
            let binaryData = data.open.data;
            if (!binaryData || typeof binaryData !== 'object' || typeof binaryData.byteLength !== 'number') {
              throw new Error('DB data not found.')
            }

            // An open database with the same name is closed only once the new data is ready to replace it
            // (after deserializing it), so a failed .open() leaves it untouched.
            const closeExistingDb = function () {
              if (dbs[openDbName]) {
                try {
                  dbs[openDbName].db.close();
                  delete dbs[openDbName];
                }
                catch (e) {
                  response.open.close = e.message;
                }
              }
            };

            if (binaryData instanceof ArrayBuffer) {
              binaryData = new Uint8Array(binaryData);
            }
            else if (ArrayBuffer.isView(binaryData) && !(binaryData instanceof Uint8Array)) {
              binaryData = new Uint8Array(binaryData.buffer, binaryData.byteOffset, binaryData.byteLength);
            }

            try {
              if (!sqlite.oo1.OpfsDb) {
                throw new Error('OPFS not supported right now.');
              }

              db = new sqlite.oo1.DB();
              response.opfs = true;
            }
            catch (e) {
              db = new sqlite.oo1.DB(openDbName);
              response.opfs = false;
            }

            let dbData;
            try {
              dbData = sqlite.wasm.allocFromTypedArray(binaryData);
            }
            catch (e) {
              db.close();
              throw e;
            }

            const dbDeserialize = sqlite.capi.sqlite3_deserialize(
              db.pointer,
              'main',
              dbData,
              data.open.data.byteLength,
              data.open.data.byteLength,
              sqlite.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite.capi.SQLITE_DESERIALIZE_RESIZEABLE
            );

            if (dbDeserialize !== 0) {
              db.close();
              throw new Error('DB deserialize error.');
            }

            // sqlite3_deserialize() does not validate the bytes: read the schema to reject data that is not a database
            try {
              db.selectValue('SELECT count(*) FROM sqlite_master');
            }
            catch (e) {
              db.close();
              throw new Error('Invalid SQLite database: ' + e.message);
            }

            // OPFS: the existing file must be released before it is overwritten
            closeExistingDb();

            if (response.opfs) {
              try {
                const dbContent = sqlite.capi.sqlite3_js_db_export(db.pointer);
                db.close();

                return writeToOpfs(openDbName, dbContent)
                .then(() => {
                  db = new sqlite.oo1.OpfsDb(openDbName);

                  dbs[openDbName] = { db: db, tables: Object.create(null) };
                  currentDb = openDbName;
                  response.open.name = openDbName;
                  response.done = Date.now();
                  postMessage(response);
                })
                .catch((e) => {
                  response.open.error = e.message;
                  response.error = e.message;
                  response.done = Date.now();
                  postMessage(response);
                });
              }
              catch (e) {
                try { db.close(); }
                catch (e2) {}
                throw e;
              }
            }

            dbs[openDbName] = { db: db, tables: Object.create(null) };
            currentDb = openDbName;
            response.open.name = openDbName;
          }
          catch (e) {
            response.open.error = e.message;
            throw e;
          }
          break sqlite_execution;
        }

        if (data.sql) {
          response.sql = Object.create(null);
          try {
            response.sql.result = db.exec({ sql: data.sql, returnValue: 'resultRows', rowMode: 'object' });
          }
          catch (e) {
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

        if (data.table) {
          currentTable = cleanName(data.table, 'table');
        }

        data.table = currentTable;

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

        if (typeof data.column !== 'undefined') {
          data.column = data.column && typeof data.column === 'object' ? data.column : { name: data.column };
          data.column.name = cleanName(data.column.name, 'columnName');
          response.column = Object.create(null);
          try {
            // Inside the try: an unsupported type is reported in res.column.error
            data.column.type = cleanName(data.column.type, 'columnType');
            if (!dbs[data.db].tables[data.table].columns[data.column.name]){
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

              db.exec({
                sql: sql,
                bind: values
              });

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
            byAutoId: sqlQuerySelect(db, 'selectObjects'),
            byCount: sqlQuerySelect(db, 'selectValue'),
            byLimit: sqlQuerySelect(db, 'selectObjects'),
            byTruthyEnding: sqlQuerySelect(db, 'selectObjects')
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
            byAutoId: sqlQueryRun(db),
            byLimit: sqlQueryRun(db),
            byTruthyEnding: sqlQueryRun(db),
            byGlobalUpdate: sqlQueryRun(db)
          });
        }

        if (typeof data.del !== 'undefined') {
          data.del = data.del && typeof data.del === 'object' ? data.del : {};
          response.del = Object.create(null);

          sqlQueryBuilder(data.del, response.del, {
            query: function (columns) { return ['DELETE', 'FROM', '"' + data.table + '"']; },
            byAutoId: sqlQueryRun(db),
            byLimit: sqlQueryRun(db),
            byTruthyEnding: sqlQueryRun(db),
            byGlobalUpdate: sqlQueryRun(db)
          });
        }

        if (data.save) {
          response.save = Object.create(null);
          try {
            const saveDbName = cleanName(data.save, 'db');
            const targetDb = dbs[saveDbName] ? dbs[saveDbName].db : db;

            if (!targetDb) {
              throw new Error('DB "' + saveDbName + '" not found.');
            }

            response.save.data = sqlite.capi.sqlite3_js_db_export(targetDb);
            response.save.data = new Blob([response.save.data], { type: 'application/x-sqlite3' })
            response.save.name = saveDbName;
          }
          catch (e) {
            response.save.error = e.message;
            throw e;
          }
          break sqlite_execution;
        }
      }
      catch (e)  {
        response.error = e.message;
      }
    }

    response.done = Date.now();
    postMessage(response);
  }
};

function writeToOpfs(filename, dbContent) {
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
      return fileHandle.createSyncAccessHandle()
        .catch(function (e) {
          if (e.name === 'NoModificationAllowedError') {
            throw new Error('"' + cleanName + '" already open.');
          }
          throw e;
        });
    })
    .then(function (accessHandle) {
      writing = true;
      // The access handle locks the file: it is closed even if a step fails (e.g. QuotaExceededError),
      // or the file would stay locked ("already open") until the Worker ends.
      try {
        const written = accessHandle.write(dbContent, { at: 0 });
        if (written !== dbContent.byteLength) {
          throw new Error('OPFS write incomplete (' + written + '/' + dbContent.byteLength + ' bytes).');
        }
        accessHandle.truncate(dbContent.byteLength);
        accessHandle.flush();
      }
      finally {
        try { accessHandle.close(); }
        catch (e) {}
      }
    })
    .catch(function (e) {
      if (!writing) {
        throw e;
      }
      // A partly written file would later open (.db()) as a truncated database, so it is removed
      // (best effort, once its handle is closed). The error reported is still the one of the write.
      return Promise.resolve()
        .then(function () { return rootDir.removeEntry(cleanName); })
        .then(function () { throw e; }, function () { throw e; });
    });
}

function cleanName(str, type, _default){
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
      return str.toUpperCase().replace(/-(?=-)/g, '- ') || (typeof _default !== 'undefined' ? _default : 'TEXT');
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

// sqlite-wasm rejects an empty bind array for statements without parameters
// (e.g. COUNT without WHERE, or WHERE as a string), so no bind is passed in that case.
function bindValues (values) {
  return values && values.length ? values : undefined;
}

function sqlQuerySelect (db, method) {
  return function (query, values) {
    return db[method](query, bindValues(values));
  };
}

function sqlQueryRun (db) {
  return function (query, values) {
    db.exec({ sql: query, bind: bindValues(values) });
    return db.changes();
  };
}

function sqlQueryBuilder(data, response, callbacks){
  var keys = Object.keys(data);
  if (keys.length) {
    try {
      const _sqlMainQuery = callbacks.query('');
      const sqlMainQuery = _sqlMainQuery[0].trim();

      if (!Array.isArray(_sqlMainQuery) || typeof sqlMainQuery !== 'string' || _supported_queries.indexOf(sqlMainQuery) === -1) {
        throw new Error('Unsupported query (' + (sqlMainQuery || '[empty]') + ')');
      }

      for (var h = 0; h < keys.length; h++) {
        var columns = keys[h];
        if (!columns || typeof columns !== 'string') {
          continue;
        }

        var columnsValue = data[columns];
        response[columns] = Object.create(null);

        const sqlValues = [];
        const allColumns = '*';
        const allColumnsDetected = columns.trim() === allColumns;
        const allColumnsUnsupported = allColumnsDetected && allColumnsSupportedQueries.indexOf(sqlMainQuery) === -1;

        if (allColumnsUnsupported) {
          response[columns].error = 'Unsupported columns (' + allColumns + ') for ' + sqlMainQuery;
          continue;
        }

        var transformedColumns = '';
        var untransformedColumns = '';
        var cleanColumns = [allColumns];

        if (!allColumnsDetected){
          cleanColumns = columns.trim();
          cleanColumns = cleanColumns.split(_columns_separator);
          cleanColumns = cleanColumns
            .map(column => cleanName(column, 'columnName', false))
            .filter(Boolean)
            .map(column => '"' + column + '"');

          untransformedColumns = cleanColumns.join(', ');
          const columnsTransformDetected = columnsTransformSupportedQueries.indexOf(sqlMainQuery) !== -1;

          if (columnsTransformDetected) {
            // Only a plain object is the { set, query } form. Any other value (a Date, an array, a Uint8Array...) is the
            // value itself: read as that form it had no "set", and the UPDATE wrote NULL in every row.
            let specificColumnsValue = Object.prototype.toString.call(columnsValue) === '[object Object]';
            columnsValue = {
              set: specificColumnsValue ? columnsValue.set : columnsValue,
              query: specificColumnsValue ? columnsValue.query : undefined
            };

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

          if(!cleanColumns.length || !cleanColumns.join('').trim().length){
            response[columns].error = 'Columns (' + columns + ') results in an empty string.';
            continue;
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
              if (isNaN(columnsValue) || columnsValue < 1 || columnsValue > _auto_id_limit){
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
                  sqlQuery[1] = 'COUNT(' + (columnsValue.distinct === true ? 'DISTINCT ' : '') + sqlQuery[1] + ')';
                }

                let where = columnsValue.where;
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
                      if (!whereKeys.length){
                        where = false;
                      }
                      else {
                        const privateLogicalAgrupations = ['AND', 'OR', 'NOT'];

                        for (var i = 0, ic = 0; i < whereKeys.length; i++) {
                          let whereKey = cleanName(whereKeys[i], 'columnName', '').trim();
                          let whereKeyValue = where[whereKeys[i]];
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
                                    continue;
                                  }
                                  // Case-insensitive operators: 'in' works like 'IN'
                                  currentKey = currentKey.toUpperCase();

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
                                      if (typeof currentKeyValue === 'undefined' || currentKeyValue === null) {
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
                                      if (Array.isArray(currentKeyValue)){
                                        for (var k = 0; k < currentKeyValue.length; k++) {
                                          if (k) { sqlQuery.push(','); }
                                          sqlQuery.push('?');
                                          sqlValues.push(currentKeyValue[k]);
                                        }
                                      }
                                      else if(typeof currentKeyValue !== 'undefined' && currentKeyValue !== null) {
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

                if (countSupported) {
                  response[columns].result = callbacks.byCount(sqlQuery.join(' '), sqlValues);
                  break;
                }

                const limit = typeof columnsValue.limit !== 'undefined';
                const limitSupported = limit && limitSupportedQueries.indexOf(sqlMainQuery) !== -1;
                const limitUnsupported = limit && limitSupportedQueries.indexOf(sqlMainQuery) === -1;

                if (limitUnsupported) {
                  response[columns].error = 'LIMIT unsupported in this query.';
                  break;
                }

                if (limitSupported) {
                  const limitValue = cleanLimit(columnsValue.limit);
                  if (limitValue === null) {
                    response[columns].error = 'Wrong LIMIT (' + columnsValue.limit + ').';
                    break;
                  }
                  sqlQuery.push('LIMIT');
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
