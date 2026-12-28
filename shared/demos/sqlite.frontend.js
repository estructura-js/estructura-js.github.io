// Live demo of the page of SQLite Frontend, in both languages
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

  function log(name) {
    return function (result) { console.log('Result ' + name + ':', result); };
  }

  function testSQLite() {
    _sqlite_frontend('PRAGMA database_list;').sql(log('1'));
    _sqlite_frontend("SELECT name FROM sqlite_master WHERE type='table'").sql(log('2'));
    _sqlite_frontend({ name: column, type: 'INTEGER' }).column(log('3'));
    _sqlite_frontend(row(Date.now() + 1)).row(log('4a'));
    _sqlite_frontend(row(Date.now() + 2)).row(log('4b'));
    _sqlite_frontend(row(Date.now() + 3)).row(log('4c'));
    _sqlite_frontend({ '*': true }).get(log('5'));
    _sqlite_frontend(row({ set: Math.round(Math.random() * 9999), query: Math.round(Math.random() * 53) })).set(log('6'));
    _sqlite_frontend(row(Math.round(Math.random() * 53))).del(log('7'));

    _sqlite_frontend('test.db.sqlite').save(function (result) {
      log('8')(result);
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

  document.getElementById('test_run').addEventListener('click', testSQLite);

  document.getElementById('test').addEventListener('change', function (event) {
    var file = event.target.files[0];
    if (!file) {
      return alert(es ? 'Seleccione un archivo.' : 'Select a file.');
    }

    if (file.size < 1024 * 20) {
      return alert(es ? 'El archivo es demasiado pequeño (mínimo 20 KB).' : 'The file is too small (minimum 20 KB).');
    }

    file.arrayBuffer()
      .then(function (buffer) {
        _sqlite_frontend({ name: file.name, data: buffer }).open(function (result) {
          console.info('Open DB:', result);
          if (result.error) {
            // The operations would run on the database that was already active
            return alert((es ? 'No se pudo abrir el archivo: ' : 'The file could not be opened: ') + result.error);
          }

          testSQLite();
        });
      })
      .catch(function (e) { console.warn('Open DB arrayBuffer:', e); });
  });
}());
