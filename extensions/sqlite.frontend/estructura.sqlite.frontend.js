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

(function (root, factory) {
  'use strict';
  // The global is created everywhere; CommonJS and AMD also get the API
  var api = factory(root);
  root._sqlite_frontend = api;
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = api;
  }
  else if (typeof define === 'function' && define.amd) {
    define(function () { return api; });
  }
}(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : this, function (root) {
  "use strict";

  // require(), AMD and ES modules do not see the global core as a variable
  var _e = root._e;
  if (typeof _e !== 'function') {
    throw new Error('_sqlite_frontend: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
  }

  // A second load (a repeated <script>, two bundles) would lose what is already registered: the first one stays
  if (_e.instance('sqlite_frontend').config.locked) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_sqlite_frontend: this extension was already loaded. The second load was ignored.');
    }
    return _e.instance('sqlite_frontend');
  }

  // Any script can reach this instance with _e.instance(name): the options that the extension needs are restored, and
  // .config() ignores any change to them, with a warning
  function _lock_options(instance, name, fixed) {
    var has_own = Object.prototype.hasOwnProperty, core_config = instance.config, restored;

    // As 'name: "fixed value"'
    function differences(options) {
      var list = [];
      for (var option in fixed) {
        if (has_own.call(fixed, option) && has_own.call(options, option) && options[option] !== fixed[option]) {
          list.push(option + ': "' + fixed[option] + '"');
        }
      }
      return list.join(', ');
    }

    function warn(text) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('_' + name + ': ' + text);
      }
    }

    restored = differences(core_config());
    if (restored) {
      warn('the instance "' + name + '" already existed with other options; restored what the extension needs (' + restored + ').');
      core_config(fixed);
    }

    instance.config = function (options) {
      var ignored, rest, option;
      if (arguments.length === 0) {
        return core_config();
      }
      // The core reports anything that is not a plain object
      if (Object.prototype.toString.call(options) === '[object Object]') {
        ignored = differences(options);
        rest = {};
        for (option in options) {
          if (has_own.call(options, option) && !has_own.call(fixed, option)) {
            rest[option] = options[option];
          }
        }
        if (ignored) {
          warn('.config() cannot change what the extension needs (' + ignored + '); those options were ignored.');
        }
        options = rest;
      }
      core_config(options);
      return instance;
    };
    instance.config.locked = true;
  }

  var
    _sqlite_frontend = _e.instance('sqlite_frontend'),
    _sqlite_frontend_start = false,
    _sqlite_frontend_worker,
    // Id of a request -> { callback }, or { resolve, reject } of its promise, and its "timer"
    _sqlite_frontend_queue = new Map(),
    // Requests made before SQLite is ready, in order
    _sqlite_frontend_unsent = [],
    _sqlite_frontend_start_error = '',
    _sqlite_run_id = 0,
    // The id of the last response. Each request carries it ("seen"): the Worker knows which ones were sent before the
    // page learned that a .db(), a .table() or an .open() had failed
    _sqlite_seen_id = -1;

  // Before the options are locked: if it throws (without Worker support, or with a policy that blocks it), the
  // extension can be loaded again from the beginning
  _sqlite_frontend_worker = new Worker('./estructura.sqlite.frontend.wasm.worker.js', { type: 'module' });

  _lock_options(_sqlite_frontend, 'sqlite_frontend', { args: 'array', handlers: 'hidden', collision: 'general' });

  // Delivers a response, once its entry is out of the queue: a callback can throw. A rejected promise has the whole
  // response in error.response
  function _sqlite_deliver(entry, data) {
    clearTimeout(entry.timer);
    if (entry.callback) { entry.callback(data); }
    else if (data.error) {
      var error = new Error(data.error);
      error.response = data;
      entry.reject(error);
    }
    else { entry.resolve(data); }
  }

  // An error known without the Worker. Like a real response, it comes once the current code has finished: a callback
  // never runs before the method returns
  function _sqlite_deliver_later(entry, data) {
    Promise.resolve().then(function () {
      try { _sqlite_deliver(entry, data); }
      catch (e) { console.error('_sqlite_frontend: callback error:', e); }
    });
  }

  // The Worker or SQLite could not start: every pending and future request receives the error
  function _sqlite_start_failed(message) {
    _sqlite_frontend_start_error = message;
    var pending = [];
    _sqlite_frontend_queue.forEach(function (entry, id) { pending.push([id, entry]); });
    _sqlite_frontend_queue.clear();
    _sqlite_frontend_unsent = [];
    pending.forEach(function (item) {
      try { _sqlite_deliver(item[1], { id: item[0], error: message }); }
      catch (e) { console.error('_sqlite_frontend: callback error:', e); }
    });
  }

  // Sends a request to the Worker, or keeps a copy of it until SQLite is ready, as postMessage() does: the page can
  // change its objects afterwards. With data that cannot be copied (a function, a DOM node, a Proxy) only that request
  // fails
  function _sqlite_send(object) {
    try {
      if (_sqlite_frontend_start) { _sqlite_frontend_worker.postMessage(object); }
      else { _sqlite_frontend_unsent.push(typeof structuredClone === 'function' ? structuredClone(object) : object); }
    }
    catch (e) {
      var
        id = object.id,
        entry = _sqlite_frontend_queue.get(id),
        message = 'The request could not be sent to the SQLite worker: ' + e.message;

      if (object.open && !object.sendError) {
        // The Worker answers with this error: it has to know that the database was not loaded, because what the page
        // sends next was written for it
        _sqlite_send({ id: id, seen: object.seen, open: {}, sendError: message });
      }
      else if (entry) {
        _sqlite_frontend_queue.delete(id);
        _sqlite_deliver_later(entry, { id: id, error: message });
      }
    }
  }

  // Returns a promise, or undefined if "data" is a callback
  function _sqlite_run(object, data, timeout) {
    var id = _sqlite_run_id++, entry = {}, promise;
    object.id = id;
    object.seen = _sqlite_seen_id;

    if (typeof data === 'function') { entry.callback = data; }
    else {
      promise = new Promise(function (resolve, reject) {
        entry.resolve = resolve;
        entry.reject = reject;
      });
    }

    if (_sqlite_frontend_start_error) {
      _sqlite_deliver_later(entry, { id: id, error: _sqlite_frontend_start_error });
      return promise;
    }

    _sqlite_frontend_queue.set(id, entry);

    if (typeof timeout === 'number' && timeout > 0) {
      entry.timer = setTimeout(function () {
        _sqlite_frontend_queue.delete(id);
        // If it was not sent yet, it is no longer sent, unless it selects the database or the table: the ones that
        // follow were written for them
        if (!object.db && !object.table && !object.open) {
          _sqlite_frontend_unsent = _sqlite_frontend_unsent.filter(function (unsent) { return unsent.id !== id; });
        }
        if (entry.reject) { entry.reject(new Error('SQLite request timeout.')); }
      }, Math.min(timeout, 2147483647)); // setTimeout() would run at once a longer time, or Infinity
    }

    _sqlite_send(object);
    return promise;
  }

  _sqlite_frontend_worker.onmessage = function (event) {
    var data = event.data, entry, unsent;
    if (!data || typeof data !== 'object') { return; }

    if (data.sqlite === true) {
      _sqlite_frontend_start = true;
      // One of before the Worker was ready no longer applies
      _sqlite_frontend_start_error = '';

      unsent = _sqlite_frontend_unsent;
      _sqlite_frontend_unsent = [];
      unsent.forEach(_sqlite_send);
    }
    else if (typeof data.id === 'number') {
      _sqlite_seen_id = Math.max(_sqlite_seen_id, data.id);

      entry = _sqlite_frontend_queue.get(data.id);
      if (entry) {
        _sqlite_frontend_queue.delete(data.id);
        _sqlite_deliver(entry, data);
      }
      else if (typeof _sqlite_frontend.unhandledResponse === 'function') {
        _sqlite_frontend.unhandledResponse(data);
      }
    }
    else if (data.error) { _sqlite_start_failed(data.error); }
  };

  _sqlite_frontend_worker.onerror = function (event) {
    var message = event && event.message ? event.message : '';
    // Before it is ready, the Worker (or its modules) could not be loaded
    if (!_sqlite_frontend_start) {
      _sqlite_start_failed('SQLite worker could not be loaded' + (message ? ': ' + message : '.'));
    }
    else {
      console.error('_sqlite_frontend: worker error:', message || event);
    }
  };

  function _sqlite_command(name) {
    return function (args, data, timeout) {
      // An empty text does nothing
      if (!args[0]) { return; }
      var object = {};
      object[name] = args[0];
      return _sqlite_run(object, data, timeout);
    };
  }

  _sqlite_frontend.fn({
    String: {
      sql: _sqlite_command('sql'),
      db: _sqlite_command('db'),
      table: _sqlite_command('table'),
      save: _sqlite_command('save'),
      close: _sqlite_command('close')
    },
    Object: {
      column: _sqlite_command('column'),
      row: _sqlite_command('row'),
      get: _sqlite_command('get'),
      set: _sqlite_command('set'),
      del: _sqlite_command('del'),
      open: _sqlite_command('open')
    }
  });

  return _sqlite_frontend;
}));
