// SQLite Frontend with its real Worker, the WebAssembly build of the browser and OPFS. run.js serves this page from the
// folder of the extension, isolated (COOP + COEP). It loads twice: the first time it stores data, and the second one it
// finds them. The queries themselves are tested in Node (tests/node/sqlite-*.test.mjs).
(async function () {
  'use strict';

  var sqlite = window._sqlite_frontend;

  // The message of the error of a promise, or null
  function failure(promise) {
    return promise.then(function () { return null; }, function (e) { return e.message; });
  }

  // A Worker that keeps the file of a database locked, as another tab that writes to it does
  function lock(name) {
    var source = 'var handle; onmessage = async function (e) {' +
      ' try {' +
      '  if (e.data === null) { handle.close(); postMessage("released"); return; }' +
      '  var root = await navigator.storage.getDirectory();' +
      '  handle = await (await root.getFileHandle(e.data)).createSyncAccessHandle(); postMessage("locked");' +
      ' } catch (error) { postMessage(String(error)); } };';
    var worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
    function ask(message) {
      return new Promise(function (resolve) {
        worker.onmessage = function (e) { resolve(e.data); };
        worker.postMessage(message);
      });
    }
    return ask(name).then(function (state) { return { state: state, release: function () { return ask(null); } }; });
  }

  // Another page that uses the same databases, with its own Worker
  function tab() {
    var frame = document.createElement('iframe');
    frame.srcdoc = '<script src="/estructura.umd.js"><\/script>' +
      '<script src="/extensions/sqlite.frontend/estructura.sqlite.frontend.js"><\/script>';
    return new Promise(function (resolve) {
      frame.onload = function () { resolve({ sqlite: frame.contentWindow._sqlite_frontend, close: function () { frame.remove(); } }); };
      document.body.appendChild(frame);
    });
  }

  // The content of a database whose active table, "items", has 3000 rows with a text that starts with "label".
  // It is made always with the same steps.
  async function backup(label) {
    await sqlite('backup_' + label + '.db').db();
    await sqlite({ name: 'v' }).column();
    await sqlite("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3000) INSERT INTO items(v) SELECT '" + label + " ' || printf('%04d', i) FROM n").sql();
    var data = await (await sqlite('backup_' + label + '.db').save()).save.data.arrayBuffer();
    await sqlite('backup_' + label + '.db').close();
    return data;
  }

  // The numbers of the header of a database that SQLite compares to know if another connection has changed the file
  function changeNumbers(data) {
    return [24, 28, 32, 36, 40].map(function (offset) { return new DataView(data).getUint32(offset); }).join();
  }

  // The rows of the active database for each label, and if it is whole
  async function contents(instance) {
    var labels = (await instance("SELECT substr(v, 1, instr(v, ' ') - 1) AS label, count(*) AS total FROM items GROUP BY label LIMIT 5").sql()).sql.result;
    var check = (await instance('PRAGMA integrity_check').sql()).sql.result[0].integrity_check;
    return labels.map(function (row) { return row.label + ' ' + row.total; }).concat(check).join();
  }

  async function secondPage() {
    // T-SQL-1: .table() fails because its database is locked. What was written for that table must not run on "products".
    await sqlite('shop.db').db();
    await sqlite('products').table();
    var other = await lock('copy.db');
    var results = await Promise.all([
      sqlite('copy.db').db(), sqlite('log').table(), sqlite({ price: 1 }).row(),
      sqlite('shop.db').db(), sqlite({ price: 1 }).row(), sqlite({ price: true }).del()
    ].map(failure));
    await other.release();
    var res = await sqlite({ price: true }).get();
    T.check('T-SQL-1: what was sent before a .table() of a locked database was known does not run on the previous table',
      other.state === 'locked' && results[3] === null && results.every(function (message, i) { return i === 3 || !!message; }) &&
      res.db.name === 'shop.db' && res.table.name === 'products' && res.get.price.result.length === 2, { results: results, rows: res });

    // T-SQL-8: a new database that has the same numbers as the one that another page keeps in memory
    await sqlite('items').table();
    var january = await backup('january'), december = await backup('december');
    await sqlite({ name: 'month.db', data: january }).open();
    var second = await tab();
    await second.sqlite('items').table();
    await second.sqlite('month.db').db();
    var before = await contents(second.sqlite);
    var message = await failure(sqlite({ name: 'month.db', data: december }).open());
    var after = await contents(second.sqlite);
    T.check('Control: SQLite would not see any difference between both files', changeNumbers(january) === changeNumbers(december), [changeNumbers(january), changeNumbers(december)]);
    T.check('T-SQL-8: a page that already had the database open reads the one that another page loads in its place',
      before === 'january 3000,ok' && message === null && after === 'december 3000,ok', { before: before, message: message, after: after });
    await second.sqlite({ v: 'added 1' }).row();
    second.close();
    after = await contents(sqlite);
    T.check('T-SQL-8: and what it writes does not damage it', after === 'added 1,december 3000,ok', after);

    // T-SQL-3: a page closed in the middle of a transaction that already wrote to the file leaves its journal there
    var third = await tab();
    await third.sqlite('broken.db').db();
    await third.sqlite('items').table();
    await third.sqlite({ name: 'v' }).column();
    await third.sqlite("PRAGMA cache_size = 5; WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 600) INSERT INTO items(v) SELECT 'old ' || hex(randomblob(300)) FROM n").sql();
    await third.sqlite("BEGIN; UPDATE items SET v = 'half ' || v").sql();
    third.close();
    await T.wait(300);
    var root = await navigator.storage.getDirectory();
    var journal = await (await (await root.getFileHandle('broken.db-journal')).getFile()).arrayBuffer();
    message = await failure(sqlite({ name: 'broken.db', data: december }).open());
    after = message || await contents(sqlite).catch(String);
    T.check('T-SQL-3: .open() replaces a database whose last transaction was interrupted, and the new one is whole',
      new Uint8Array(journal)[0] === 0xd9 && after === 'december 3000,ok', { journal: journal.byteLength, after: after });
    await sqlite({ name: 'broken.db', data: december }).open();

    // T-SQL-5: what was sent before a failed .open() was known does not run on the previous database
    results = await Promise.all([
      sqlite({ name: 'wrong.db', data: new Uint8Array(4096) }).open(), sqlite({ v: true }).del(), sqlite('DELETE FROM items').sql()
    ].map(failure));
    after = await contents(sqlite);
    T.check('T-SQL-5: what was sent before a failed .open() was known does not run on the previous database',
      results.every(Boolean) && after === 'december 3000,ok', { results: results, after: after });

    // T-SQL-6, T-SQL-13: numbers that SQLite would receive as a different one
    await sqlite('numbers').table();
    await sqlite({ name: 'n', type: 'REAL' }).column();
    await sqlite({ n: 5 }).row();
    await sqlite({ n: 1e19 }).row();
    message = await failure(sqlite({ n: NaN }).row());
    res = await sqlite({ n: { where: { n: { '>': 1e18 } } } }).get();
    T.check('T-SQL-6, T-SQL-13: a number from 2^63 on is stored as it is, and NaN is an error',
      /Unsupported value \(NaN\)/.test(message) && JSON.stringify(res.get.n.result) === '[{"n":10000000000000000000}]', { message: message, rows: res });
    await sqlite('products').table();
    await sqlite('shop.db').db();
  }

  async function firstLoad() {
    T.check('Control: the page is isolated', window.crossOriginIsolated === true, window.crossOriginIsolated);

    // Before the Worker is ready: the requests wait, and run in their order
    var early = sqlite('shop.db').db();
    var table = sqlite('products').table();
    var res = await early;
    T.check('REP-3: .db() opens the database in OPFS', res.opfs === true && res.db.name === 'shop.db', res);
    await table;

    res = await sqlite({ name: 'price', type: 'INTEGER' }).column();
    var name = await sqlite({ name: 'name', type: 'TEXT' }).column();
    T.check('REP-3: .column() adds the columns', res.column.name === 'price' && res.column.type === 'INTEGER' && name.column.name === 'name', [res, name]);

    var ids = [];
    for (var i = 1; i <= 3; i++) { ids.push((await sqlite({ price: i * 10, name: 'p' + i }).row()).row.id); }
    T.check('REP-3: .row() adds rows and returns their IDs', ids.join() === '1,2,3', ids);

    res = await sqlite({ price: { set: 25, query: 2 } }).set();
    T.check('REP-3: .set() changes one row', res.set.price.result === 1, res);
    res = await sqlite({ price: 3 }).del();
    T.check('REP-3: .del() removes one row', res.del.price.result === 1, res);
    res = await new Promise(function (resolve) { sqlite({ 'name, price': { where: { price: { '>': 5 } } } }).get(resolve); });
    T.check('REP-3: .get() returns the rows, also to a callback', JSON.stringify(res.get['name, price'].result) === '[{"name":"p1","price":10},{"name":"p2","price":25}]', res);

    var message = await failure(sqlite('SELECT * FROM missing').sql());
    T.check('REP-3: the promise of a request that fails is rejected', /no such table: missing/.test(message), message);

    // The time limit, and the response that arrives after it
    var late = new Promise(function (resolve) { sqlite.unhandledResponse = resolve; });
    message = await failure(sqlite('WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 400000) SELECT count(*) AS total FROM n').sql(null, 1));
    res = await late;
    sqlite.unhandledResponse = undefined;
    T.check('REP-3: a request that takes more than its time limit is rejected, and its response goes to unhandledResponse',
      message === 'SQLite request timeout.' && res.sql.result[0].total === 400000, { message: message, late: res });

    message = await failure(sqlite({ price: function () {} }).row());
    res = await sqlite({ '*': { count: true } }).get();
    T.check('SQL-3: a request that cannot be sent to the Worker fails on its own', /could not be sent/.test(message) && res.get['*'].result === 2, { message: message, next: res });

    // R-SQL-1: written one after another without waiting, as in the demo of the documentation. The table cannot be
    // selected (a reserved name), so the three that follow must not run on "products", the previous one.
    var settled = function (promise) { return promise.then(function () { return 'resolved'; }, function (error) { return 'rejected: ' + error.message; }); };
    var blind = await Promise.all([sqlite('sqlite_logs').table(), sqlite({ name: 'msg' }).column(), sqlite({ msg: 'x' }).row(), sqlite({ price: true }).del()].map(settled));
    res = await sqlite({ '*': true }).get();
    T.check('R-SQL-1: what was sent before a failed .table() was known does not run on the previous table',
      blind.every(function (state) { return /^rejected/.test(state); }) && /sent before that error was received/.test(blind[3]) &&
      res.table.name === 'products' && res.get['*'].result.length === 2 && !('msg' in res.get['*'].result[0]), { blind: blind, rows: res });

    // .save(), .open() and .close()
    var saved = (await sqlite('shop.db').save()).save;
    var copy = await sqlite({ name: 'copy.db', data: await saved.data.arrayBuffer() }).open();
    await sqlite('products').table();
    res = await sqlite({ price: true }).get();
    T.check('REP-3: .save() exports the database and .open() loads it with another name',
      saved.name === 'shop.db' && copy.open.name === 'copy.db' && copy.opfs === true && JSON.stringify(res.get.price.result) === '[{"price":10},{"price":25}]', { copy: copy, rows: res });
    message = await failure(sqlite({ name: 'copy.db', data: new Uint8Array(4096) }).open());
    T.check('REP-3: .open() rejects data that is not a database', !!message, message);
    res = await sqlite('copy.db').close();
    T.check('REP-3: .close() closes it', res.close.name === 'copy.db', res);

    // SQL-4: the file of a database that is not open is locked, as when another tab writes to it
    var other = await lock('copy.db');
    message = await failure(sqlite('copy.db').db());
    var released = await other.release();
    var reopened = await sqlite('copy.db').db();
    await sqlite('products').table();
    res = await sqlite({ price: true }).get();
    T.check('SQL-4: a database locked by another tab is an error, not an empty database in memory',
      other.state === 'locked' && /could not be opened in OPFS/.test(message), { lock: other.state, message: message });
    T.check('SQL-4: when the lock is released, the same call opens it with its data',
      released === 'released' && reopened.opfs === true && res.get.price.result.length === 2, { released: released, reopened: reopened, rows: res });
    await sqlite('copy.db').close();
    await sqlite('shop.db').db();
  }

  async function secondLoad() {
    var res = await sqlite('shop.db').db();
    await sqlite('products').table();
    var rows = await sqlite({ '*': true }).get();
    T.check('REP-3: after the page is loaded again, the data are still there',
      res.opfs === true && JSON.stringify(rows.get['*'].result.map(function (row) { return row.name + ' ' + row.price; })) === '["p1 10","p2 25"]', { db: res, rows: rows });
  }

  // The live demo of the documentation, in both languages
  async function demo(url) {
    var frame = document.createElement('iframe');
    await new Promise(function (resolve) { frame.onload = resolve; frame.src = url; document.body.appendChild(frame); });
    var win = frame.contentWindow, results = [];
    win.console.log = function (label, value) { if (/^Result/.test(label)) { results.push([label, value && value.error]); } };
    win.HTMLAnchorElement.prototype.click = function () { results.push(['download', this.download]); };
    frame.contentDocument.getElementById('test_run').click();
    // About one second; a busy computer has much longer
    for (var i = 0; i < 400 && !results.some(function (result) { return result[0] === 'download'; }); i++) { await T.wait(50); }
    T.check('Control: the demo of ' + url + ' runs its ten requests without errors, under the policy of the page',
      win.crossOriginIsolated && results.length === 11 && results.every(function (result) { return result[0] === 'download' || !result[1]; }), results);

    // T-SQL-5: a file that is not a database. The operations ran on the active one, and it was downloaded.
    var alerts = [], chosen = new win.DataTransfer(), input = frame.contentDocument.getElementById('test');
    results.length = 0;
    win.console.info = function () {};
    win.alert = function (text) { alerts.push(text); };
    chosen.items.add(new win.File([new Uint8Array(25 * 1024).fill(65)], 'notes.sqlite'));
    input.files = chosen.files;
    input.dispatchEvent(new win.Event('change'));
    for (i = 0; i < 400 && !alerts.length && !results.length; i++) { await T.wait(50); }
    await T.wait(200);
    T.check('T-SQL-5: the demo of ' + url + ' stops when the chosen file is not a database, and says why',
      alerts.length === 1 && /Invalid SQLite database/.test(alerts[0]) && !results.length, { alerts: alerts, results: results });
    frame.remove();
  }

  try {
    if (!sessionStorage.getItem('results')) {
      await firstLoad();
      await secondPage();
      sessionStorage.setItem('results', JSON.stringify(T.cases()));
      location.reload();
      return;
    }
    T.cases(JSON.parse(sessionStorage.getItem('results')));
    await secondLoad();
    await demo('/extensions/sqlite.frontend/');
    await demo('/es/extensions/sqlite.frontend/');
    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
