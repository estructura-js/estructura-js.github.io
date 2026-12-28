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

(function (root, factory) {
  'use strict';
  // The global is created in every environment; require() and AMD also get it.
  // "root" is looked up by name first (see the call below): "this" is undefined in an ES module or a strict function.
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

  // The core is read from the global object, which require(), AMD and ES modules do not see as a variable
  var _e = root._e;
  if (typeof _e !== 'function') {
    throw new Error('_sqlite_frontend: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
  }

  // Loaded again with the same core (a repeated <script>, two bundles that share it): the first load stays as it is.
  // This one would give the same instance another internal state, without what is already registered in the first.
  if (_e.instance('sqlite_frontend').config.locked) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_sqlite_frontend: this extension was already loaded. The second load was ignored.');
    }
    return _e.instance('sqlite_frontend');
  }

  // _e.instance(name) returns this same instance to any script. The options the extension relies on are set again
  // (an instance created earlier with other values is corrected, with a warning), and .config() is wrapped so that
  // it cannot change them: those are ignored with a warning and the rest go to the core, which validates them.
  // Without arguments it still returns a copy of the options.
  function _lock_options(instance, name, fixed) {
    var has_own = Object.prototype.hasOwnProperty, core_config = instance.config, restored;

    // The fixed options that "options" sets to another value, as 'name: "fixed value"'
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
      // Anything other than a plain object goes to the core, which reports it and changes nothing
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
    _sqlite_frontend_queue = new Map(),
    // Requests made before SQLite is ready, to be sent in the same order
    _sqlite_frontend_unsent = [],
    _sqlite_frontend_start_error = '',
    _sqlite_run_id = 0,
    // The id of the last response received. Each request carries it ("seen"), so the Worker knows which requests
    // were sent before the page learned that a .db(), a .table() or an .open() had failed.
    _sqlite_seen_id = -1;

  // Created before the options are locked: if it throws (no Worker support, or a policy that blocks it), this load
  // is not recorded as done, and loading the extension again starts from the beginning.
  _sqlite_frontend_worker = new Worker('./estructura.sqlite.frontend.wasm.worker.js', { type: 'module' });

  _lock_options(_sqlite_frontend, 'sqlite_frontend', { args: 'array', handlers: 'hidden', collision: 'general' });

  // Delivers a response to its callback or promise. The entry is removed first, so a callback that throws
  // does not leave it in the queue; a rejected promise keeps the whole response in error.response.
  function _sqlite_deliver(entry, data) {
    var
      callback = entry[0],
      resolve = entry[1],
      reject = entry[2];

    if (entry[3]) { clearTimeout(entry[3]); }

    if (typeof callback === 'function') {
      callback(data);
    }
    else if (resolve) {
      if (data.error) {
        var error = new Error(data.error);
        error.response = data;
        reject(error);
      }
      else {
        resolve(data);
      }
    }
  }

  // An error known without the Worker (the request could not be sent, or SQLite did not start) is delivered once the
  // current code has finished, like a real response: a callback never runs before the method returns, and what it
  // sends does not get ahead of the requests that were already waiting to be sent.
  function _sqlite_deliver_later(entry, data) {
    Promise.resolve().then(function () {
      try { _sqlite_deliver(entry, data); }
      catch (e) { console.error('_sqlite_frontend: callback error:', e); }
    });
  }

  // The Worker or SQLite could not start: every pending and future request receives the error
  function _sqlite_start_failed(message) {
    _sqlite_frontend_start_error = message || 'SQLite could not be started.';
    var pending = [];
    _sqlite_frontend_queue.forEach(function (entry, id) { pending.push([id, entry]); });
    _sqlite_frontend_queue.clear();
    _sqlite_frontend_unsent = [];
    for (var i = 0; i < pending.length; i++) {
      try { _sqlite_deliver(pending[i][1], { id: pending[i][0], error: _sqlite_frontend_start_error }); }
      catch (e) { console.error('_sqlite_frontend: callback error:', e); }
    }
  }

  // Sends a request to the Worker, or keeps a copy of it until SQLite is ready: postMessage() copies the data when it is
  // called, so what the page changes afterwards in its objects does not change the requests that it already made.
  // Data that cannot be copied (a function, a DOM node, a Proxy...) makes only that request fail, with a general error.
  function _sqlite_send(object) {
    try {
      if (_sqlite_frontend_start) {
        _sqlite_frontend_worker.postMessage(object);
      }
      else {
        _sqlite_frontend_unsent.push(typeof structuredClone === 'function' ? structuredClone(object) : object);
      }
    }
    catch (e) {
      var
        id = object.id,
        entry = _sqlite_frontend_queue.get(id),
        message = 'The request could not be sent to the SQLite worker: ' + e.message;

      if (object.open && !object.sendError) {
        // The Worker answers with this error: what the page sends next was written for this database, and the Worker
        // has to know that it could not be loaded (otherwise, it would run on the previous one)
        _sqlite_send({ id: id, seen: object.seen, open: {}, sendError: message });
      }
      else if (entry) {
        _sqlite_frontend_queue.delete(id);
        _sqlite_deliver_later(entry, { id: id, error: message });
      }
    }
  }

  function _sqlite_run(object, data, timeout) {
    var
      queue = _sqlite_frontend_queue,
      id = _sqlite_run_id++,
      entry;

    object.id = id;
    object.seen = _sqlite_seen_id;

    var isCallback = typeof data === 'function';
    var resolvePromise, rejectPromise;
    var promise;

    if (!isCallback) {
      promise = new Promise(function (resolve, reject) {
        resolvePromise = resolve;
        rejectPromise = reject;
      });
    }

    // [callback, resolve, reject, timeout timer]
    entry = [isCallback ? data : null, resolvePromise, rejectPromise, null];

    if (_sqlite_frontend_start_error) {
      _sqlite_deliver_later(entry, { id: id, error: _sqlite_frontend_start_error });
      return isCallback ? void(0) : promise;
    }

    queue.set(id, entry);

    if (typeof timeout === 'number' && timeout > 0) {
      // setTimeout() runs at once what is asked for more than 2^31 - 1 ms (24.8 days) or for Infinity
      timeout = Math.min(timeout, 2147483647);
      entry[3] = setTimeout(function() {
        queue.delete(id);
        // A request that was not sent yet is not sent any more, unless it selects the database or the table: those that
        // follow were written for them, and would run on the previous ones
        if (!object.db && !object.table && !object.open) {
          _sqlite_frontend_unsent = _sqlite_frontend_unsent.filter(function (unsent) { return unsent.id !== id; });
        }
        if (rejectPromise) {
          rejectPromise(new Error('SQLite request timeout.'));
        }
      }, timeout);
    }

    _sqlite_send(object);

    return isCallback ? void(0) : promise;
  }

  _sqlite_frontend_worker.onmessage = function (e) {
    var data = e.data;
    if (data && typeof data === 'object') {
      if (data.sqlite === true) {
        _sqlite_frontend_start = true;
        // A transient error reported before the Worker became ready no longer applies
        _sqlite_frontend_start_error = '';

        // Executes queued SQL queries prior to initialization
        var unsent = _sqlite_frontend_unsent;
        _sqlite_frontend_unsent = [];
        unsent.forEach(_sqlite_send);
      }
      else if (typeof data.id === 'number') {
        if (data.id > _sqlite_seen_id) { _sqlite_seen_id = data.id; }

        var entry = _sqlite_frontend_queue.get(data.id);

        if (entry) {
          _sqlite_frontend_queue.delete(data.id);
          _sqlite_deliver(entry, data);
        }
        else if (typeof _sqlite_frontend.unhandledResponse === 'function') {
          _sqlite_frontend.unhandledResponse(data);
        }
      }
      else if (data.error) {
        // Initialization error (a message without "id")
        _sqlite_start_failed(data.error);
      }
    }
  };
  _sqlite_frontend_worker.onerror = function (event) {
    var message = event && event.message ? event.message : '';
    // Before the "ready" message, an error means the Worker (or its modules) could not be loaded
    if (!_sqlite_frontend_start) {
      _sqlite_start_failed('SQLite worker could not be loaded' + (message ? ': ' + message : '.'));
    }
    else {
      console.error('_sqlite_frontend: worker error:', message || event);
    }
  };

  function _sqlite_str_command(cmd) {
    return function (args, data, timeout) {
      if (args[0]) {
        var command_object = Object.create(null);
        command_object[cmd] = args[0];
        return _sqlite_run(command_object, data, timeout);
      }
    }
  }

  function _sqlite_obj_command(cmd) {
    return function (args, data, timeout) {
      var command_object = Object.create(null);
      command_object[cmd] = args[0];
      return _sqlite_run(command_object, data, timeout);
    }
  }

  _sqlite_frontend.fn({
    String: {
      sql: _sqlite_str_command('sql'),
      db: _sqlite_str_command('db'),
      table: _sqlite_str_command('table'),
      save: _sqlite_str_command('save'),
      close: _sqlite_str_command('close')
    },
    Object: {
      column: _sqlite_obj_command('column'),
      row: _sqlite_obj_command('row'),
      get: _sqlite_obj_command('get'),
      set: _sqlite_obj_command('set'),
      del: _sqlite_obj_command('del'),
      open: _sqlite_obj_command('open')
    }
  });

  return _sqlite_frontend;
}));
