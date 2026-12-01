/*
Estructura / Handlers extension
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
  root._handlers = api;
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = api;
  }
  else if (typeof define === 'function' && define.amd) {
    define(function () { return api; });
  }
}(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : this, function (root) {
  'use strict';

  // The core and Events are read from the global object, which require(), AMD and ES modules do not see as a variable
  var _e = root._e;
  if (typeof _e !== 'function') {
    throw new Error('_handlers: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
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
  }

  function _noop() { };

  // Prototype-less copy of a map of names, so that inherited names ("constructor", "toString") never match.
  function _dict(object) {
    var dict = Object.create(null);
    for (var key in object) {
      if (Object.prototype.hasOwnProperty.call(object, key)) { dict[key] = object[key]; }
    }
    return dict;
  }

  var
    _error_fn = function (message, original_error) {
      original_error = original_error || new Error();
      original_error.name = '_handlers';
      original_error.message = message;
      throw original_error;
    },
    _error = _noop;

  var
    _events = root._events,
    _events_check = typeof _events;

  // Uses '_error_fn' directly: '_error' is still '_noop' until '_handlers.errors(true)' runs below.
  if (_events_check === 'undefined' || _events_check !== 'function') {
    _error_fn('"_events" extension required before "_handlers".');
  }

  function _console(type) {
    return function () {
      if (typeof console === 'undefined' || !console[type]) { return; }
      // With console as receiver: in IE10/11 and old WebKit a console method called without it throws
      Function.prototype.apply.call(console[type], console, arguments);
    }
  }

  var
    _handlers = _e.instance('handlers');

  _lock_options(_handlers, 'handlers', { args: 'array', handlers: 'hidden', collision: 'general' });

  _handlers.console = function (on) {
    if (on === false) {
      _console.log = _noop;
      _console.info = _noop;
      _console.warn = _noop;
      _console.error = _noop;
      return;
    }

    var args = arguments;
    if (on === true) {
      args = ['log', 'info', 'warn', 'error'];
    }

    for (var i = 0; i < args.length; i++) {
      switch (args[i]) {
        case 'log': _console.log = _console('log'); break;
        case 'info': _console.info = _console('info'); break;
        case 'warn': _console.warn = _console('warn'); break;
        case 'error': _console.error = _console('error'); break;
      }
    }
  };

  _handlers.errors = function (on) {
    _error = on === false ? _noop : _error_fn;
  };

  _handlers.console(true);
  _handlers.errors(true);

  var
    _e_cache,
    _e_ids_re = /\s+/g,
    _e_trim_re = /^\s+|\s+$/g,
    _e_handlers_re = /[\s\,]+/,
    _e_handlers_ids_re = /[\|\.]+/,
    _e_handler_str_int = 'data-e-handler',
    _e_handlers_str = '[' + _e_handler_str_int + ']',
    _e_handler_event_required = '"' + _e_handler_str_int + '-event" required.',
    _e_handler_id_required = '"' + _e_handler_str_int + '-id" required.',
    _e_handler_required = '"' + _e_handler_str_int + '" required.',
    _e_reserved = _dict({
      'liveElement': 1,
      'initialElement': 1,
      'connect': 1,
      'ready': 1,
      'mount': 1,
      'unmount': 1,
      'mounted': 1
    }),
    _e_non_bubbling = _dict({
      'load': 1,
      'unload': 1,
      'error': 1,
      'scroll': 1,
      'resize': 1,
      'abort': 1,
      'focus': 1,
      'blur': 1,
      'mouseenter': 1,
      'mouseleave': 1,
      'pointerenter': 1,
      'pointerleave': 1
    }),
    _e_public_handlers = Object.create(null),
    // Delegated registrations (one per .start() scope and bubbling event type) listed by the private name of each
    // instance event ("click._e_handler_id_<id>"); see _e_start and _e_release_delegated.
    _e_delegated = Object.create(null),
    _e_scope_last = 0;

  var
    _bubbling_cache,
    _e_cache_create = function () {
      var _cache = [];
      _cache.values = [];
      return _cache;
    },
    _e_cache_has = function (cache, key) {
      return cache.indexOf(key) !== -1;
    },
    _e_cache_get = function (cache, key) {
      var cached = cache.indexOf(key);
      return cached !== -1 ? cache.values[cached] : undefined;
    },
    _e_cache_register = function (cache, key, value) {
      cache.push(key);
      cache.values.push(value);
    },
    _e_cache_delete = function (cache, key) {
      var cached = cache.indexOf(key);
      if (cached === -1) { return; }
      cache.splice(cached, 1);
      cache.values.splice(cached, 1);
    };

  // The caches use WeakMap and Map only when both exist; otherwise (IE9, IE10) the arrays above
  var _e_maps = typeof WeakMap === 'function' && typeof Map === 'function';

  if (_e_maps) {
    _e_cache_create = function () {
      var _cache = Object.create(null);
      _cache.object = new WeakMap();
      _cache.string = new Map();
      _cache._ = new Map();
      return _cache;
    };
    _e_cache_has = function (cache, key) {
      return (cache[key ? typeof key : '_'] || cache._).has(key);
    };
    _e_cache_get = function (cache, key) {
      var cached = _e_cache_has(cache, key);
      return cached ? (cache[key ? typeof key : '_'] || cache._).get(key) : undefined;
    };
    _e_cache_register = function (cache, key, value) {
      (cache[key ? typeof key : '_'] || cache._).set(key, value);
    };
    _e_cache_delete = function (cache, key) {
      (cache[key ? typeof key : '_'] || cache._).delete(key);
    };
  }

  _e_cache = _e_cache_create();
  // Without WeakMap an array would keep every event: the record goes on the event itself (see _e_event_record)
  _bubbling_cache = _e_maps ? _e_cache_create() : null;

  // Record of an event shared by the delegated listeners of every scope (propagation already done). With WeakMap it
  // is kept apart from the event; without it, in a non-enumerable property of the event with a name of its own.
  var _e_event_mark = '_e_handlers_event_' + String(Math.random()).slice(2);
  function _e_event_record(event) {
    var record;
    if (_bubbling_cache) {
      record = _e_cache_get(_bubbling_cache, event);
      if (typeof record === 'undefined') {
        record = Object.create(null);
        _e_cache_register(_bubbling_cache, event, record);
      }
      return record;
    }

    record = event[_e_event_mark];
    if (!record) {
      record = Object.create(null);
      try { Object.defineProperty(event, _e_event_mark, { value: record, configurable: true }); }
      catch (e) { }
    }
    return record;
  }

  function _kebab_case(str) {
    /*
      return str
          .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
          .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
          .toLowerCase();
    */

    var result = '';
    var len = str.length;

    for (var i = 0; i < len; i++) {
      var code = str.charCodeAt(i);

      if (code >= 65 && code <= 90) { // A-Z
        var prevCode = i > 0 ? str.charCodeAt(i - 1) : 0;
        var nextCode = i + 1 < len ? str.charCodeAt(i + 1) : 0;

        var prevIsLowerOrDigit = (prevCode >= 97 && prevCode <= 122) || (prevCode >= 48 && prevCode <= 57);
        var prevIsUpper = prevCode >= 65 && prevCode <= 90;
        var nextIsLower = nextCode >= 97 && nextCode <= 122;

        if (i > 0 && (prevIsLowerOrDigit || (prevIsUpper && nextIsLower))) {
          result += '-';
        }
        result += String.fromCharCode(code + 32); // = .toLowerCase()
      } else {
        result += str.charAt(i);
      }
    }

    return result;
  }

  function _check_object(object) {
    if (!object || typeof object !== 'object') {
      _error('"' + _e.type(object).join(', ') + '" must be an Object.');
      return false;
    }
    return true;
  }

  // A state context created by the library (handler[id]), not another own property of the handler function
  function _is_context(ctx) {
    return !!ctx && typeof ctx === 'object' && typeof ctx.mount === 'function' && typeof ctx.unmount === 'function';
  }

  // The context of the instance "id": an own property of the handler function that the library created. Other
  // properties with that name (the function's "name" or "call", or one added by the user) are not contexts.
  function _e_context(fn, id) {
    return fn && Object.prototype.hasOwnProperty.call(fn, id) && _is_context(fn[id]) ? fn[id] : undefined;
  }

  // Handlers are called through Function.prototype.call, so an instance with the ID "call" does not hide it
  var _call = Function.prototype.call;

  // Creates the context of the instance "id" as an own property of the handler function. A property that the
  // function itself has and that can be replaced ("name", "length") is replaced while the instance exists and put
  // back by .end(). An ID that cannot be stored is an error that names it: a property that cannot be replaced
  // ("prototype" of a function defined with the function keyword), one added to the function by the user, or a
  // function that does not accept new properties.
  var _e_replaced_mark = '_e_handlers_replaced_' + String(Math.random()).slice(2);
  function _e_context_create(fn, name, id) {
    var own = Object.getOwnPropertyDescriptor(fn, id), reason;
    if (own && own.enumerable) { reason = 'the function already has its own property "' + id + '"'; }
    else if (own && !own.configurable) { reason = '"' + id + '" is a property of the function that cannot be replaced'; }
    else if (!own && !Object.isExtensible(fn)) { reason = 'the function does not accept new properties'; }

    if (reason) {
      _error('Instance ID "' + id + '" cannot be used with handler "' + name + '": ' + reason + '.');
      return false;
    }

    var ctx = Object.create(null);
    if (own) { Object.defineProperty(ctx, _e_replaced_mark, { value: own }); }
    Object.defineProperty(fn, id, { value: ctx, writable: true, enumerable: true, configurable: true });
    return true;
  }

  // Deletes the context of the instance "id" and puts back the property of the function that it replaced, if any
  function _e_context_delete(fn, id) {
    var replaced = fn[id][_e_replaced_mark];
    if (replaced) { Object.defineProperty(fn, id, replaced); }
    else { delete fn[id]; }
  }

  // isConnected, or in browsers without it (IE, Edge Legacy) a walk up to a document: contains() cannot replace it
  // there, because it fails with comment nodes such as the placeholder that unmount() leaves.
  function _is_connected(node) {
    if (node && typeof node.isConnected === 'boolean') { return node.isConnected; }
    while (node) {
      if (node.nodeType === 9) { return true; }
      node = node.parentNode;
    }
    return false;
  }

  function _clear_handler_str(str) {
    // Empty names (from leading or trailing separators) are dropped
    return (str || '').replace(_e_ids_re, ' ').replace(_e_trim_re, '').split(_e_handlers_re).filter(function (name) { return !!name; });
  }

  function _clear_handler_id(str) {
    return (str || '').replace(_e_ids_re, '');
  }

  // Native event names with uppercase letters, by lowercased name: the same list as in Events
  var _e_case_names = Object.create(null);
  (function (names) {
    for (var i = 0; i < names.length; i++) { _e_case_names[names[i].toLowerCase()] = names[i]; }
  }([
    'DOMContentLoaded', 'DOMMouseScroll', 'MozMousePixelScroll', 'DOMActivate', 'DOMFocusIn', 'DOMFocusOut',
    'webkitTransitionEnd', 'webkitAnimationStart', 'webkitAnimationIteration', 'webkitAnimationEnd',
    'MSPointerDown', 'MSPointerUp', 'MSPointerMove', 'MSPointerOver', 'MSPointerOut', 'MSPointerCancel', 'MSGestureEnd',
    'beginEvent', 'endEvent', 'repeatEvent'
  ]));

  // The event name as Events registers it on document.documentElement, which is also the "type" of the events the
  // delegated listener receives: lowercase (except the native names of _e_case_names) and without the "on" prefix
  // ("CLICK" and "onclick" are "click"), except for real event names that start with "on" ("online").
  function _event_type_name(name) {
    var root = document.documentElement;
    name = String(name).toLowerCase();
    if (name.length > 2 && name.indexOf('on') === 0 && name !== 'online' && !(root && ('on' + name) in root)) {
      name = name.slice(2);
    }
    return _e_case_names[name] || name;
  }

  function _split_event_types(id, events, events_bubbling, events_bubbling_private, events_nonBubbling, events_nonBubbling_private, element, data) {
    var
      bubbling = false,
      nonBubbling = false;

    events_nonBubbling_private.events = events_nonBubbling_private.events || Object.create(null);
    events_nonBubbling_private.ids = events_nonBubbling_private.ids || Object.create(null);

    events_bubbling_private.events = events_bubbling_private.events || Object.create(null);
    events_bubbling_private.ids = events_bubbling_private.ids || Object.create(null);

    for (var i = 0; i < events.length; i++) {
      var
        _event = events[i],
        name = _event_type_name(_event.split('.')[0]),
        _name = name + '._e_handler_id_' + id;

      // Only a namespace (".ns"): Events registers nothing without an event name
      if (!name) { continue; }

      if (_e_non_bubbling[name]) {
        events_nonBubbling[name] = true;
        events_nonBubbling_private.events[_name] = true;

        events_nonBubbling_private.ids[id] = events_nonBubbling_private.ids[id] || Object.create(null);
        events_nonBubbling_private.ids[id][_name] = true;
        nonBubbling = true;
        continue;
      }

      if (!events_bubbling[name]) {
        events_bubbling[name] = { elements: _e_cache_create() };
      }

      events_bubbling_private.events[_name] = true;

      events_bubbling_private.ids[id] = events_bubbling_private.ids[id] || Object.create(null);
      events_bubbling_private.ids[id][_name] = true;

      _e_cache_register(events_bubbling[name].elements, element, data);
      bubbling = true;

    }

    return { bubbling: bubbling, nonBubbling: nonBubbling };
  }

  function _extend(source, target, mode) {
    for (var key in target) {
      if (typeof key !== 'string') { continue; }
      if (!mode && typeof source[key] !== 'undefined') {
        _console.warn('Key "' + key + '" from target already exists in source, not overwritten.');
        continue;
      }
      source[key] = target[key];
    }

    return source;
  }

  function _resolve_shortcut(_source, name, visited) {
    visited = visited || Object.create(null);
    name = (name || '').trim();

    if (visited[name]) {
      _error('Circular shortcut reference detected: ' + name);
      return [];
    }

    var
      target = _source[name],
      type = typeof target;

    if (type === 'function' || type === 'undefined') {
      return [name];
    }

    visited[name] = true;

    var target_array = _e.type(target)['Array'] ? target : [target];
    var resolved = [];

    for (var i = 0; i < target_array.length; i++) {
      var item = target_array[i];
      if (typeof item === 'string') {
        var nested = _resolve_shortcut(_source, item, visited);
        for (var j = 0; j < nested.length; j++) {
          resolved.push(nested[j]);
        }
      }
    }

    delete visited[name];
    return resolved;
  }

  function _get_set(target, _var, _value, set_callback, get_callback) {
    if (typeof target[_var] === 'undefined') {
      Object.defineProperty(target, _var, {
        get: function () {
          try {
            if (typeof get_callback === 'function') { _value = get_callback.call(target, _value); }
            return _value;
          }
          catch (e) {
            _error('"' + _var + '" get error: ' + e.message, e);
          }
        },
        set: function (value) {
          try {
            if (typeof set_callback === 'function') { value = set_callback.call(target, value, _value); }
            _value = value;
          }
          catch (e) {
            _error('"' + _var + '" set error: ' + e.message, e);
          }
        },
        enumerable: true,
        configurable: false
      });
    }
  }

  function _const(target, _var, _value) {
    if (typeof target[_var] === 'undefined') {
      Object.defineProperty(target, _var, {
        value: _value,
        writable: false,
        enumerable: true,
        configurable: false
      });
    }
  }

  function _e_handlers_execute(_source, id, handler, event, middleware, _return) {
    handler = Array.prototype.slice.call(handler, 0);

    var
      _event_type = typeof event,
      _event_type_fn = _event_type === 'function',
      _middleware_type = typeof middleware,
      _direct_mode = _event_type === 'function';

    for (var i = 0; i < handler.length; i++) {
      handler[i] = handler[i].trim();
      handler[i] = _resolve_shortcut(_source, handler[i]);

      for (var j = 0; j < handler[i].length; j++) {
        if (typeof handler[i][j] !== 'string') { continue; }

        var _handlers_ids = handler[i][j].split(_e_handlers_ids_re);
        var _handler = _handlers_ids[0];

        _handlers_ids = (_handlers_ids.length ? _handlers_ids.slice(1) : []);

        if (typeof _source[_handler] !== 'function') {
          _error('Unknown handler: ' + _handler);
          continue;
        }

        if (_direct_mode) { // Direct mode
          try {
            event.call(_source[_handler], _handler, _handlers_ids);
          }
          catch (e) {
            _error('"' + _handler + '" sequential direct: ' + e.message, e);
          }
          continue;
        }

        if (middleware) { // If only _event_type_fn is used causes sequential mode executes first
          continue;
        }

        var k = 0;
        do {
          // Sequential mode

          try {
            var
              _id = _handlers_ids[k++],
              _id_present = id && _id && _e_context(_source[_handler], _id),
              _ctx = (id ? _e_context(_source[_handler], _id_present ? _id : id) : _source[_handler]);

            _call.call(_source[_handler], _ctx, event);
          }
          catch (e) {
            _error('"' + _handler + '" sequential: ' + e.message, e);
          }
        }
        while (!id ? false : k < _handlers_ids.length);
      }
    }

    if (middleware) {
      _direct_mode = _middleware_type === 'function';

      var _middleware = function (data) {
        //_console.info('_handlers: Middleware for:', handler);
        return data;
      };

      for (var i = handler.length - 1; i >= 0; i--) {
        for (var j = handler[i].length - 1; j >= 0; j--) {
          if (typeof handler[i][j] !== 'string') { continue; }

          var _handlers_ids = handler[i][j].split(_e_handlers_ids_re);
          var _handler = _handlers_ids[0];

          _handlers_ids = (_handlers_ids.length ? _handlers_ids.slice(1) : []);

          if (typeof _source[_handler] !== 'function') {
            _error('Unknown handler: ' + _handler);
            continue;
          }

          if (_direct_mode) { // Direct mode
            try {
              var _middleware_intent = middleware.call(_source[_handler], _handler, _handlers_ids, _middleware);
              if (typeof _middleware_intent !== 'function') { continue; }
              _middleware = _middleware_intent;
            }
            catch (e) {
              _error('"' + _handler + '" middleware direct: ' + e.message, e);
            }
            continue;
          }

          if (_event_type_fn) { continue; }

          var k = 0;
          do {
            // Middleware mode

            var
              _id = _handlers_ids[k++],
              _id_present = id && _id && _e_context(_source[_handler], _id),
              _ctx = (id ? _e_context(_source[_handler], _id_present ? _id : id) : _source[_handler]);

            _middleware = (function (ctx, _handler, _id, _event, _middleware) {
              return function (data) {
                try {
                  return _call.call(_source[_handler], ctx, _event, data, _middleware);
                }
                catch (e) {
                  _error('"' + _handler + '" middleware: ' + e.message, e);
                }
              };
            })(_ctx, _handler, id, event, _middleware);
          }
          while (!id ? false : k < _handlers_ids.length);
        }
      }

      _middleware(Object.create(null));
    }

    return _return || handler;
  };

  function _e_execute_fn(_source, state, handlers, id, middleware) {
    if (handlers && typeof handlers === 'object' && handlers.length) {
      if (!middleware) {
        return function (data) {
          _console.info('_handlers:', state, id);
          return _e_handlers_execute(_source, null, handlers, _e_handlers_ids(_source, null, function (handler, _id) {
            try {
              _call.call(handler, handler[_id], data);
            }
            catch (e) {
              _error('"' + _id + '" direct sequential execution: ' + e.message, e);
            }
          }), false/* Previously: data */);
        };
      }

      return function (data) {
        _console.info('_handlers:', state, id);
        return _e_handlers_execute(_source, null, handlers, null, function (_handler, _handler_ids, _middleware) {
          var _middlewares = _handler_ids.length ? _handler_ids : Object.keys(_source[_handler]);
          for (var i = _middlewares.length - 1; i >= 0; i--) {
            var _id = _middlewares[i];
            if (!_e_context(_source[_handler], _id)) { continue; }

            _middleware = (function (__id, __data, __middleware) {
              return function (data) {
                try {
                  return _call.call(_source[_handler], _source[_handler][__id], __data, data, __middleware);
                }
                catch (e) {
                  _error('"' + _handler + '.' + __id + '" direct middleware execution: ' + e.message, e);
                }
              };
            })(_id, data, _middleware);
          }

          return _middleware;
        }, data);
      }
    }
  }

  function _e_handlers_ids(_source, ids, callback) {
    ids = (typeof ids === 'string' ? [ids] : _e.type(ids)['Array'] ? ids : []);
    return function (_handler, _handler_ids) {
      var handler = _source[_handler];
      for (var __id in handler) {
        // Only the instance contexts: other own properties of the function and inherited ones are skipped
        if (!_e_context(handler, __id)) { continue; }
        if ((_handler_ids.length && _handler_ids.indexOf(__id) === -1) || (ids.length && ids.indexOf(__id) === -1)) { continue; }

        try {
          callback(handler, __id);
        }
        catch (e) {
          _error(e.message, e);
        }
      }
    }
  }

  function _e_handlers_register(_source, id, element, elementClone, component) {
    return function (_handler) {
      if (_e_context(this, id)) {
        return _console.info('_handlers: Handler "' + _handler + '.' + id + '" already used.');
      }

      if (!_e_context_create(this, _handler, id)) { return; }
      var _component = _extend(Object.create(null), component);

      _const(this[id], 'mount', function () { return _component.mountFn.call(_component); });
      _get_set(this[id], 'mounted', !_component.ignored, function () { _console.warn('_handlers: Trying to set "mounted" does nothing.'); }, function(){ return !_component.ignored; });
      _const(this[id], 'unmount', function () { return _component.unmountFn.call(_component); });

      if (_component.ignored) {
        return;
      }

      _const(this[id], 'liveElement', element);
      _const(this[id], 'initialElement', elementClone);

      _get_set(this[id], 'ready', true);

      _handler = 'data-e-' + _kebab_case(_handler);

      var _middleware = this[id].initialElement.hasAttribute(_handler + '-middleware');

      var _data_connect = _handler + '-connect';
      var data_connect = this[id].initialElement.getAttribute(_data_connect);

      if (data_connect) {
        _data_connect = _clear_handler_str(data_connect);
        _e_handlers_execute(_source, id, _data_connect, _e_handlers_register(_source, id, element, elementClone, _component), _middleware);

        _const(this[id], 'connect', function (state, data, ids) {
          var _state = typeof state === 'string';
          var _data = typeof data === 'undefined';
          // Only the assignment form (state, data) is limited; this.connect('ready') delivers 'ready' like any value.
          if (_state && !_data && _e_reserved[state]) {
            return _console.warn('_handlers:', _handler, id, 'Wrong target:', state);
          }

          _e_handlers_execute(_source, null, _data_connect, _e_handlers_ids(_source, ids, function (handler, _id) {
            if (_state && !_data) {
              handler[_id][state] = data;
              return;
            }

            if (_data) {
              return _call.call(handler, handler[_id], state);
            }

            _console.warn('_handlers: Wrong connect:', state, data, ids);
          }), _middleware);
        });
      }
      else {
        _const(this[id], 'connect', function () {
          _console.info('_handlers: Nothing to be connected, add "' + _data_connect + '".');
        });
      }

      var data_success = this[id].initialElement.getAttribute(_handler + '-success');
      var _data_success = _clear_handler_str(data_success);

      _e_handlers_execute(_source, id, _data_success, _e_handlers_register(_source, id, element, elementClone, _component), _middleware);
      _get_set(this[id], 'success', false, _e_execute_fn(_source, _handler + ' success', _data_success, id, _middleware));

      var data_error = this[id].initialElement.getAttribute(_handler + '-error');
      var _data_error = _clear_handler_str(data_error);

      _e_handlers_execute(_source, id, _data_error, _e_handlers_register(_source, id, element, elementClone, _component), _middleware);
      _get_set(this[id], 'error', false, _e_execute_fn(_source, _handler + ' error', _data_error, id, _middleware));
    }
  }

  function _e_end(handlers) {
    return _e_nodes(function (start_nodes, _start_node, _events_ref, _cache_key) {
      var
        ids = [],
        handlers_list = [],
        event_bubbling = Object.create(null),
        event_bubbling_private = Object.create(null),
        event_nonBubbling = [],
        event_nonBubbling_private = Object.create(null);

      if (_is_handler_root(_start_node)) {
        _e_nodes_iteration([_start_node], _e_collect_metadata(ids, handlers_list, event_bubbling, event_bubbling_private, event_nonBubbling, event_nonBubbling_private));
      }

      _e_nodes_iteration(start_nodes, _e_collect_metadata(ids, handlers_list, event_bubbling, event_bubbling_private, event_nonBubbling, event_nonBubbling_private));

      for (var i = 0; i < handlers_list.length; i++) {
        var _handler = _resolve_shortcut(handlers, handlers_list[i].split(_e_handlers_ids_re)[0]);

        for (var j = 0; j < _handler.length; j++) {
          var _handler_fn = handlers[String(_handler[j]).split(_e_handlers_ids_re)[0]];
          if (typeof _handler_fn !== 'function') { continue; }

          for (var k = 0; k < ids.length; k++) {
            // Only contexts are deleted: an own property of the function with the same name as an ID is kept
            var _context = _e_context(_handler_fn, ids[k]);
            if (!_context) { continue; }

            if (_context.liveElement) {
              if (event_bubbling_private.ids && event_bubbling_private.ids[ids[k]]) {
                _e_release_delegated(Object.keys(event_bubbling_private.ids[ids[k]]));
              }

              if (event_nonBubbling_private.ids && event_nonBubbling_private.ids[ids[k]]) {
                _events(_context.liveElement).off(Object.keys(event_nonBubbling_private.ids[ids[k]]).join(','));
              }
            }

            _e_context_delete(_handler_fn, ids[k]);
          }
        }
      }

      _e_cache_delete(_e_cache, _cache_key);
    });
  }

  function _e_collect_metadata(_ids, _handlers, event_bubbling, event_bubbling_private, event_nonBubbling, event_nonBubbling_private) {
    return function (element) {
      var id = _clear_handler_id(element.getAttribute('data-e-handler-id'));
      if (!id) { return; }

      var handler_list = _clear_handler_str(element.getAttribute('data-e-handler'));
      if (!handler_list[0]) { return; }

      _ids.push(id);
      for (var i = 0; i < handler_list.length; i++) { _handlers.push(handler_list[i]); }

      // The contexts that .start() created for the data-e-handler-start and data-e-handler-end-start handlers are
      // released too (an empty attribute runs the data-e-handler list, already included). The ones created for
      // the -connect, -success and -error lists of each handler are kept.
      var start_lists = ['data-e-handler-start', 'data-e-handler-end-start'];
      for (var j = 0; j < start_lists.length; j++) {
        var start_list = _clear_handler_str(element.getAttribute(start_lists[j]));
        for (var k = 0; k < start_list.length; k++) { _handlers.push(start_list[k]); }
      }

      var _handler_event = element.hasAttribute('data-e-handler-event');
      if (_handler_event) {
        var _handler_events = _clear_handler_str(element.getAttribute('data-e-handler-event'));
        if (!_handler_events[0]) { return; }

        _split_event_types(id, _handler_events, event_bubbling, event_bubbling_private, event_nonBubbling, event_nonBubbling_private);
      }
    }
  }

  // The start node is processed too, but only when it is itself a handler element;
  // a plain container used as scope is skipped instead of failing for missing attributes.
  function _is_handler_root(node) {
    return !!node && typeof node.hasAttribute === 'function' && node.hasAttribute('data-e-handler');
  }

  function _e_nodes(callback) {
    return function (args, start_node) {
      // A start node that is given but empty (null from a getElementById or querySelector that found nothing, '',
      // false) is an error: it would otherwise select the whole document.
      if (typeof start_node !== 'undefined' && !start_node) {
        _error('Start Node must be a Node or a CSS selector, not: ' + (start_node === '' ? 'an empty String' : _e.type(start_node).join(', ')) + '. Omit it to use the whole document.');
        return;
      }

      var cached = _e_cache_get(_e_cache, start_node);
      if (typeof cached !== 'undefined') {
        return callback.apply(null, cached);
      }

      try {
        var
          _start_node = start_node,
          _start_node_string_type = typeof start_node === 'string',
          _start_node_string_type_root,
          _start_node_string_str;

        if (start_node) {
          if (!_start_node_string_type && !_check_object(start_node)) {
            return;
          }

          try {
            if (_start_node_string_type) {
              _start_node_string_str = start_node;
              _start_node_string_type_root = _start_node_string_type ? document.querySelector(start_node) : null;
              _start_node = _start_node_string_type_root;
            }

            start_node = (!_start_node_string_type ? start_node : _start_node_string_type_root).querySelectorAll(_e_handlers_str);
          }
          catch (e) {
            _error('Start Node must not be: ' + _e.type(start_node).join(', ') + ', or: ' + e.message, e);
            // Nothing is cached, so the same selector works once it finds its node
            return;
          }
        }

        var start_nodes = (start_node ? start_node : document.querySelectorAll(_e_handlers_str));
        var _cache_key = _start_node_string_str || _start_node;
        var start_values = [start_nodes, _start_node, Object.create(null), _cache_key];

        // If start_node is a String, subsequent calls to .start(StringNodeStr) with the same CSS selector will use the cached elements. It is required to apply .end(StringNodeStr) and call .start() again to update the selected nodes.
        _e_cache_register(_e_cache, _cache_key, start_values);

        callback.apply(null, start_values);
      }
      catch (e) {
        _error('DOM iteration: ' + e.message, e);
      }
    }
  }

  // After .end() on part of a scope, the shared delegated listener can still list an element whose
  // contexts were removed: it is skipped instead of running its handlers without a context.
  function _e_handlers_alive(_source, data) {
    var id = data[0], list = data[1];
    for (var i = 0; i < list.length; i++) {
      var names = _resolve_shortcut(_source, String(list[i]).split(_e_handlers_ids_re)[0]);
      for (var j = 0; j < names.length; j++) {
        var fn = _source[String(names[j]).split(_e_handlers_ids_re)[0]];
        if (typeof fn === 'function' && _e_context(fn, id)) { return true; }
      }
    }
    return false;
  }

  // Releases the share of an instance in the delegated registrations that list it (one per scope that found it,
  // so .end() from any scope releases the instance in all of them) and removes the registrations left unused.
  function _e_release_delegated(private_names) {
    var released = [];
    for (var i = 0; i < private_names.length; i++) {
      var records = _e_delegated[private_names[i]];
      if (!records) { continue; }
      delete _e_delegated[private_names[i]];

      for (var j = 0; j < records.length; j++) {
        if (--records[j].count < 1) { released.push(records[j].name); }
      }
    }

    if (released.length) { _events(document.documentElement).off(released.join(',')); }
  }

  function _e_start(handlers) {
    return _e_nodes(function (start_nodes, _start_node, _events_ref) {
      var
        end_starts = Object.create(null),
        event_bubbling = Object.create(null),
        event_bubbling_private = Object.create(null),
        event_nonBubbling = [],
        event_nonBubbling_private = Object.create(null);

      if (_is_handler_root(_start_node)) {
        _e_iteration(handlers, [_start_node], end_starts, event_bubbling, event_bubbling_private, event_nonBubbling, event_nonBubbling_private);
      }

      _e_iteration(handlers, start_nodes, end_starts, event_bubbling, event_bubbling_private, event_nonBubbling, event_nonBubbling_private);

      // Set bubbling event listeners before 'end_starts'
      var _events_bubbling_ref = Object.keys(event_bubbling_private.events || {}).join(',');
      if (_events_bubbling_ref && !_events_ref[_events_bubbling_ref]) {
        _events_ref[_events_bubbling_ref] = true;

        // One delegated registration per event type for this scope, whatever the number of elements, so each
        // event walks the DOM once per scope. Each registration counts the instances that use it, and .end()
        // removes it when none is left (_e_release_delegated).
        var
          _scope_ns = '._e_handlers_scope_' + (++_e_scope_last),
          _scope_events = Object.keys(event_bubbling_private.events),
          _scope_records = Object.create(null),
          _scope_types = [];

        for (var n = 0; n < _scope_events.length; n++) {
          var _scope_type = _scope_events[n].split('.')[0];
          if (!_scope_records[_scope_type]) {
            _scope_records[_scope_type] = { name: _scope_type + _scope_ns, count: 0 };
            _scope_types.push(_scope_records[_scope_type].name);
          }
          _scope_records[_scope_type].count++;
          (_e_delegated[_scope_events[n]] = _e_delegated[_scope_events[n]] || []).push(_scope_records[_scope_type]);
        }

        _events(document.documentElement).on(_scope_types.join(','), function (event) {
          // Some logic to prevent duplicate execution triggered by the same DOM element, when the 'event' object is identical.

          var _event_found = _e_event_record(event);
          if (_event_found.no_propagation) { return; }

          var _event = event_bubbling[event.type];
          if (_event) {
            var _current = event.target;
            while (_current) {
              var _match = _e_cache_get(_event.elements, _current);

              if (typeof _match !== 'undefined' && _e_handlers_alive(handlers, _match)) {
                var _propagation_ref = _event_found.propagation;

                if (!(_propagation_ref && _e_cache_has(_propagation_ref, _current))) {
                  var
                    _data = _match,
                    _props = _data[_data.length - 1],
                    _propagation = _props.propagation;

                  _event_found.propagation = _event_found.propagation || _e_cache_create();
                  _e_cache_register(_event_found.propagation, _current, true);

                  // The event is passed, not stored in the element data (which would keep the last one)
                  _e_handlers_execute(handlers, _data[0], _data[1], event, _data[3], _props);

                  if (!_propagation && typeof _event_found.no_propagation === 'undefined') {
                    _event_found.no_propagation = true;
                    return;
                  }
                }
              }

              _current = _current.parentNode;
            }
          }
        }, { capture: true });
      }

      // Set non bubbling event listeners before 'end_starts'
      var _events_nonBubbling_ref = Object.keys(event_nonBubbling_private).join(',');
      if (_events_nonBubbling_ref && !_events_ref[_events_nonBubbling_ref]) {
        _events_ref[_events_nonBubbling_ref] = true;

        for (var i = 0; i < event_nonBubbling.length; i++) { event_nonBubbling[i](); }
      }

      // Execute 'end_starts' handler_list
      for (var key in end_starts) {
        if (end_starts[key].length < 1) { continue; }

        var callback = 0;
        while (callback < end_starts[key].length) {
          end_starts[key][callback].fn(end_starts[key][callback].handler);
          callback++;
        }
      }
    });
  }

  function _e_nodes_iteration(nodes, callback){
    for (var i = 0, parentIgnoredElement, previousElement; i < nodes.length; i++) {
      if (parentIgnoredElement) {
        if (parentIgnoredElement.contains(nodes[i])) { continue; }
        parentIgnoredElement = null;
      }

      parentIgnoredElement = callback(nodes[i], previousElement, nodes[i + 1]);
      previousElement = nodes[i];
    }
  }

  function _e_iteration(_handlers_source, start_nodes, end_starts, event_bubbling, event_bubbling_private, event_nonBubbling, event_nonBubbling_private){
    _e_nodes_iteration(start_nodes, function (element, previous, next) {
      var
        id = _clear_handler_id(element.getAttribute('data-e-handler-id'));
      if (!id) {
        _error(_e_handler_id_required);
        return;
      }

      var
        handler_list = _clear_handler_str(element.getAttribute('data-e-handler'));
      if (!handler_list[0]) {
        _error(_e_handler_required);
        return;
      }

      var
        _element = element.cloneNode(true),
        _handler_middleware = element.hasAttribute('data-e-handler-middleware');

      var
        component = {
        fragment: null,
        fragmentPlaceholder: null,

        ignored: element.hasAttribute('data-e-handler-ignore'),

        unmountFn: function () {
          try {
            if (element.parentNode && _is_connected(element)) {
              _console.log('_handlers unmount:', id);
              this.fragment = document.createDocumentFragment();
              this.fragmentPlaceholder = document.createComment(id);

              element.parentNode.replaceChild(this.fragmentPlaceholder, element);
              this.fragment.appendChild(element);

              this.ignored = true;
              return this.fragment;
            }
          }
          catch(e){
            _error('unmount: ' + e.message, e);
          }
          _console.warn('_handlers unmount: "' + id + '" Node or parent disconnected from DOM.');
        },

        mountFn: function () {
          try {
            if (this.fragment && this.fragmentPlaceholder && this.fragmentPlaceholder.parentNode && _is_connected(this.fragmentPlaceholder)) {
              _console.log('_handlers mount:', id);

              this.fragmentPlaceholder.parentNode.replaceChild(this.fragment, this.fragmentPlaceholder);

              this.fragment = null;
              this.fragmentPlaceholder = null;
              this.ignored = false;
              return element;
            }
          }
          catch(e){
            _error('mount: ' + e.message, e);
          }

          _console.warn('_handlers mount: "' + id + '" Node or parent disconnected from DOM.');
        }
      };

      if (component.ignored) {
        _console.info('_handlers ignored:', id, handler_list);
        // The attribute is removed only once the element is unmounted (it stays if the element is not in a document)
        if (component.unmountFn()) {
          element.removeAttribute('data-e-handler-ignore');
        }
      }

      _e_handlers_execute(
        _handlers_source, id, handler_list,
        _e_handlers_register(_handlers_source, id, element, _element, component),
        _handler_middleware
      );

      if (component.ignored) {
        return element;
      }

      var _handler_event = element.hasAttribute('data-e-handler-event');
      if (_handler_event) {
        var _handler_events = _clear_handler_str(element.getAttribute('data-e-handler-event'));
        if (!_handler_events[0]) {
          _error(_e_handler_event_required);
          _handler_event = false;
        }
      }

      if (_handler_event) {
        var
          _event_properties = Object.create(null);

        _event_properties.propagation = element.hasAttribute('data-e-handler-propagation');

        var
          _event_nonBubbling = Object.create(null),
          _event_nonBubbling_private = Object.create(null),
          _handler_event_types = _split_event_types(
            id, _handler_events, event_bubbling, event_bubbling_private, _event_nonBubbling, _event_nonBubbling_private, element,
            [id, handler_list, null, _handler_middleware, _event_properties]
          );

        if (_handler_event_types.nonBubbling) {
          _extend(event_nonBubbling_private, _event_nonBubbling_private.events);

          event_nonBubbling.push(function () {
            _events(element).on(Object.keys(_event_nonBubbling_private.events).join(','), function (event) {
              _e_handlers_execute(_handlers_source, id, handler_list, event, _handler_middleware);
            });
          });
        }
      }

      var _handler_start = element.hasAttribute('data-e-handler-start');
      var _handler_start_fn = function (_handlers, event) {
        try {
          _e_handlers_execute(_handlers_source, id, _handlers, event || Object.create(null), _handler_middleware);
        }
        catch (e) {
          _error('"' + id + '"."' + _handlers.toString() + '" error: ' + e.message, e);
        }
      };

      if (_handler_start) {
        var start_handlers = _clear_handler_str(element.getAttribute('data-e-handler-start'));
        if (!start_handlers[0]) { start_handlers = handler_list; }

        _e_handlers_execute(_handlers_source, id, start_handlers, _e_handlers_register(_handlers_source, id, element, _element, component), _handler_middleware)

        _handler_start_fn(start_handlers);
      }

      var _handler_end =  element.hasAttribute('data-e-handler-end-start');
      if (_handler_end) {
        var end_handlers = _clear_handler_str(element.getAttribute('data-e-handler-end-start'));
        if (!end_handlers[0]) { end_handlers = handler_list; }

        _e_handlers_execute(_handlers_source, id, end_handlers, _e_handlers_register(_handlers_source, id, element, _element, component), _handler_middleware)

        var _id = end_handlers.toString();
        if (!end_starts[_id]) { end_starts[_id] = []; }
        end_starts[_id].push({ handler: end_handlers, fn: _handler_start_fn });
      }
    });
  }

  _handlers.fn(function () {
    var handlers = Object.create(null);

    for (var handler = 0; handler < arguments.length; handler++) {
      var _handlers_arg = arguments[handler];

      if(typeof _handlers_arg === 'string' && _e_public_handlers[_handlers_arg]){
        _handlers_arg = _e_public_handlers[_handlers_arg];
      }

      // A group name that is not registered stays a String: it is skipped instead of copying its characters
      if (!_check_object(_handlers_arg)) { continue; }
      _extend(handlers, _handlers_arg);
    }

    return {
      public: function (args, name) {
        if (typeof name !== 'string') {
          _error('Handlers public name must be a String, not: ' + _e.type(name).join(', '));
          return;
        }

        if (name.length < 1 || name.length > 128) {
          _error('Handlers public name must be between 1 and 128 characters long.');
          return;
        }

        // A registered group is never replaced
        if (_e_public_handlers[name]) {
          _error('Handlers public name already used: ' + name);
          return;
        }

        _e_public_handlers[name] = handlers;

        _console.info('_handlers: Public "' + name + '" handlers registered.');
      },

      start: _e_start(handlers),
      end: _e_end(handlers)
    }
  });

  return _handlers;
}));
