// Live demo of the documentation page of SQLite Frontend, in both languages (see extensions/sqlite.frontend/index.html).
// The page loads it with "defer", so its content is already there.
(function () {
  'use strict';

  var es = /^es\b/i.test(document.documentElement.lang);
  var column = es ? 'fecha' : 'date';

  // An object with a value for the column of the demo
  function row(value) {
    var object = {};
    object[column] = value;
    return object;
  }

  function testSQLite() {
    _sqlite_frontend('PRAGMA database_list;')
    .sql(function (result) {
      console.log('Result 1:', result);
    });

    _sqlite_frontend('SELECT name FROM sqlite_master WHERE type=' + "'table'")
    .sql(function (result) {
      console.log('Result 2:', result);
    });

    _sqlite_frontend({ name: column, type: 'INTEGER' })
    .column(function (result) {
      console.log('Result 3:', result);
    });

    _sqlite_frontend(row(Date.now() + 1))
    .row(function (result) {
      console.log('Result 4a:', result);
    });

    _sqlite_frontend(row(Date.now() + 2))
    .row(function (result) {
      console.log('Result 4b:', result);
    });

    _sqlite_frontend(row(Date.now() + 3))
    .row(function (result) {
      console.log('Result 4c:', result);
    });

    _sqlite_frontend({ '*': true })
    .get(function (result) {
      console.log('Result 5:', result);
    });

    _sqlite_frontend(row({ set: Math.round(Math.random() * 9999), query: Math.round(Math.random() * 53) }))
    .set(function (result) {
      console.log('Result 6:', result);
    });

    _sqlite_frontend(row(Math.round(Math.random() * 53)))
    .del(function (result) {
      console.log('Result 7:', result);
    });

    _sqlite_frontend('test.db.sqlite')
    .save(function (result) {
      console.log('Result 8:', result);
      if (result.error) { return; }

      var
        blob = URL.createObjectURL(result.save.data),
        a = document.createElement('a');

      a.href = blob;
      a.download = result.save.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(blob); }, 1000);
    });
  }

  console.log('Estructura SQLite Frontend ready.');

  document.getElementById('test_run').addEventListener('click', function () {
    testSQLite();
  });

  var file = document.getElementById('test');
  file.addEventListener('change', function (event) {
    var stdFile = event.target.files[0];
    if (!stdFile) {
      return alert(es ? 'Seleccione un archivo.' : 'Select a file.');
    }

    if (stdFile.size < (1024 * 20)) {
      return alert(es ? 'El archivo es demasiado pequeño (mínimo 20 KB).' : 'The file is too small (minimum 20 KB).');
    }

    stdFile.arrayBuffer()
    .then((buffer) => {
      _sqlite_frontend({
        name: stdFile.name,
        data: buffer
      })
      .open(function (result) {
        console.info('Open DB:', result);
        if (result.error) {
          // The operations would run on the database that was already active
          return alert((es ? 'No se pudo abrir el archivo: ' : 'The file could not be opened: ') + result.error);
        }

        testSQLite();
      });
    })
    .catch((e) => {
      console.warn('Open DB arrayBuffer:', e);
    });
  });
}());
