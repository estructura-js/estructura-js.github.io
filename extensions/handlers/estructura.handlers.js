/*!
Estructura / Handlers extension v1.24.3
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
  root._handlers = api;
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = api;
  }
  else if (typeof define === 'function' && define.amd) {
    define(function () { return api; });
  }
}(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : this, function (root) {
  'use strict';

  // require(), AMD and ES modules do not see the global core and Events as variables
  var _e = root._e;
  if (typeof _e !== 'function') {
    throw new Error('_handlers: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
  }

  // A second load (a repeated <script>, two bundles) would lose what is already registered: the first one stays
  if (_e.instance('handlers').config.locked) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_handlers: this extension was already loaded. The second load was ignored.');
    }
    return _e.instance('handlers');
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

  function _noop() { }

  // A copy without prototype: "constructor" or "toString" are not in it
  function _dict(object) {
    var dict = Object.create(null);
    for (var key in object) {
      if (Object.prototype.hasOwnProperty.call(object, key)) { dict[key] = object[key]; }
    }
    return dict;
  }

  var
    // What a handler throws is never modified (a DOMException or a String do not allow it): it is the "cause" of a new
    // error
    _error_fn = function (message, original_error) {
      var error = new Error(message);
      error.name = '_handlers';
      if (arguments.length > 1) {
        var is_own = original_error && original_error.name === '_handlers' && Object.prototype.hasOwnProperty.call(original_error, 'cause');
        Object.defineProperty(error, 'cause', { value: is_own ? original_error.cause : original_error, writable: true, configurable: true });
      }
      throw error;
    },
    _error = _noop;

  // "context: original message"
  function _error_from(context, original_error) {
    var text;
    try {
      text = original_error && typeof original_error === 'object' && typeof original_error.message === 'string' ? original_error.message : String(original_error);
    }
    catch (e) { text = 'unknown error'; }
    _error(context + ': ' + text, original_error);
  }

  var _events = root._events;

  // _error() does nothing until errors(true) runs below
  if (typeof _events !== 'function') {
    _error_fn('"_events" extension required before "_handlers".');
  }

  function _console(type) {
    return function () {
      if (typeof console === 'undefined' || !console[type]) { return; }
      // In IE10/11, a console method called without its console throws
      Function.prototype.apply.call(console[type], console, arguments);
    }
  }

  var
    _handlers = _e.instance('handlers');

  _lock_options(_handlers, 'handlers', { args: 'array', handlers: 'hidden', collision: 'general' });

  _handlers.console = function (on) {
    var names = ['log', 'info', 'warn', 'error'], args = typeof on === 'boolean' ? names : arguments;
    for (var i = 0; i < args.length; i++) {
      if (names.indexOf(args[i]) !== -1) { _console[args[i]] = on === false ? _noop : _console(args[i]); }
    }
  };

  _handlers.errors = function (on) {
    _error = on === false ? _noop : _error_fn;
  };

  // Every message is shown by default: a page in production silences them with _handlers.console(false)
  _handlers.console(true);
  _handlers.errors(true);

  var
    _e_ids_re = /\s+/g,
    _e_handlers_re = /[\s,]+/,
    _e_handlers_ids_re = /[|.]+/,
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
    // Instances started and not ended, by their uid
    _e_instances = Object.create(null),
    _e_instance_last = 0,
    // Of the listeners registered with Events. Random: two copies of the library do not share it
    _e_namespace = '._e_handlers_' + String(Math.random()).slice(2);

  var
    _e_cache_create = function () {
      var _cache = [];
      _cache.values = [];
      return _cache;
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

  // The arrays above are for the browsers without WeakMap or Map (IE9, IE10)
  if (typeof WeakMap === 'function' && typeof Map === 'function') {
    _e_cache_create = function () {
      var _cache = Object.create(null);
      _cache.object = new WeakMap();
      _cache.string = new Map();
      _cache._ = new Map();
      return _cache;
    };
    _e_cache_get = function (cache, key) {
      return (cache[key ? typeof key : '_'] || cache._).get(key);
    };
    _e_cache_register = function (cache, key, value) {
      (cache[key ? typeof key : '_'] || cache._).set(key, value);
    };
    _e_cache_delete = function (cache, key) {
      (cache[key ? typeof key : '_'] || cache._).delete(key);
    };
  }

  var
    _e_scopes = _e_cache_create(),      // start node -> scope of .start() and .end()
    _e_elements = _e_cache_create(),    // element -> its instance: an element is started once, by one group
    _e_roots = _e_cache_create(),       // node with delegated listeners -> its event types: see _e_listeners
    _e_windows = _e_cache_create(),     // document that had a window when something was started in it: see _is_connected
    _e_listener_last = 0,
    _e_last_start = 0;                  // Number of the last .start()

  // Events ignores .off() while it is paused, and does not say whether it is. A manual trigger tells: it does not run
  // its callback then. If the callback has never run, the probe may not work with this Events, and the pause is not
  // touched
  var _e_probe = { addEventListener: _noop, removeEventListener: _noop }, _e_probe_ran = false, _e_probe_works = false;

  function _e_events_paused() {
    if (!_e_probe) { return false; }
    _e_probe_ran = false;
    _events(_e_probe).on('probe' + _e_namespace);
    return !_e_probe_ran && _e_probe_works;
  }

  try {
    _events(_e_probe).on('probe' + _e_namespace, function () { _e_probe_ran = _e_probe_works = true; });
    _e_events_paused();
  }
  catch (e) { _e_probe = null; }

  // Calls callback() with the pause of Events lifted, if there is one
  function _e_unpaused(callback) {
    var paused = _e_events_paused();
    if (paused) { _events.resume(); }
    try { callback(); }
    finally {
      if (paused) { _events.pause(); }
    }
  }

  function _kebab_case(str) {
    return str.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2').replace(/[A-Z]/g, function (letter) { return letter.toLowerCase(); });
  }

  function _check_object(object) {
    if (!object || typeof object !== 'object') {
      _error('"' + _handlers.type(object).join(', ') + '" must be an Object.');
      return false;
    }
    return true;
  }

  // In a <form>, a field hides the property that has its name: with <input name="parentNode">, form.parentNode is the
  // field. The properties and methods of a form are taken from its prototypes
  function _native(node, name) {
    var prototype, own;
    if (Object.prototype.toString.call(node) === '[object HTMLFormElement]') {
      for (prototype = Object.getPrototypeOf(node); prototype; prototype = Object.getPrototypeOf(prototype)) {
        own = Object.getOwnPropertyDescriptor(prototype, name);
        if (own) { return own.get ? own.get.call(node) : own.value; }
      }
    }
    return node[name];
  }

  function _parent(node) { return _native(node, 'parentNode'); }

  function _has_attribute(element, name) { return _native(element, 'hasAttribute').call(element, name); }

  function _get_attribute(element, name) { return _native(element, 'getAttribute').call(element, name); }

  function _find_all(node, selector) { return _native(node, 'querySelectorAll').call(node, selector); }

  // The context of the instance "id" is an own property of the handler function. The state of each context, which also
  // tells it from any other property of the function, is in a non-enumerable property of it
  var _e_state_mark = '_e_handlers_state_' + String(Math.random()).slice(2);
  function _e_context(fn, id) {
    if (!fn || !Object.prototype.hasOwnProperty.call(fn, id)) { return undefined; }
    var ctx = fn[id];
    return ctx && typeof ctx === 'object' && ctx[_e_state_mark] ? ctx : undefined;
  }

  // The context of an instance that has not ended. The one that .end() leaves (see _e_context_end) has no instance
  // until the next .start()
  function _e_live(fn, id) {
    var ctx = _e_context(fn, id), instance = ctx && ctx[_e_state_mark].instance;
    return instance && !instance.ended ? ctx : undefined;
  }

  // An instance with the ID "call" would hide the "call" of the function
  var _call = Function.prototype.call;

  // What a context gives of its element is read from its state. With data-e-handler-ignore ("ignored"), it only has
  // mount(), unmount() and "mounted". "previous" is a context whose values it takes. No instance is used here: the
  // context that .end() leaves would keep the element in memory
  function _e_context_new(replaced, ignored, previous) {
    var ctx = Object.create(null), state = { replaced: replaced };
    Object.defineProperty(ctx, _e_state_mark, { value: state });

    _const(ctx, 'mount', function () { return state.component ? state.component.mountFn() : undefined; });
    _read_only(ctx, 'mounted', function () { return !!state.component && !state.component.ignored; }, function () { _console.warn('_handlers: Trying to set "mounted" does nothing.'); });
    _const(ctx, 'unmount', function () { return state.component ? state.component.unmountFn() : undefined; });
    if (ignored) { return ctx; }

    _read_only(ctx, 'liveElement', function () { return state.element; });
    _read_only(ctx, 'initialElement', function () { return state.initialElement; });
    // Data of the handler (see _e_context_link)
    state.ready = previous ? previous.ready : true;
    function is_shared() { return !!state.line && state.line.ctx !== ctx; }
    _read_only(ctx, 'ready', function () { return is_shared() ? state.line.ctx.ready : state.ready; }, function (value) {
      if (is_shared()) { state.line.ctx.ready = value; }
      else { state.ready = value; }
    });
    _const(ctx, 'connect', function (name, data, ids) { if (state.connect) { state.connect(name, data, ids); } });
    _get_set(ctx, 'success', previous ? previous.success : false, function (value) { if (state.success) { state.success(value); } });
    _get_set(ctx, 'error', previous ? previous.error : false, function (value) { if (state.error) { state.error(value); } });
    return ctx;
  }

  // Stores the context in the handler function. The "name" and "length" of the function can be replaced, and .end()
  // puts them back; an ID that cannot be stored is an error
  function _e_context_create(fn, name, id, ignored) {
    var own = Object.getOwnPropertyDescriptor(fn, id), reason;
    if (own && own.enumerable) { reason = 'the function already has its own property "' + id + '"'; }
    else if (own && !own.configurable) { reason = '"' + id + '" is a property of the function that cannot be replaced'; }
    else if (!own && !Object.isExtensible(fn)) { reason = 'the function does not accept new properties'; }

    if (reason) {
      _error('Instance ID "' + id + '" cannot be used with handler "' + name + '": ' + reason + '.');
      return;
    }

    var ctx = _e_context_new(own, ignored);
    Object.defineProperty(fn, id, { value: ctx, writable: true, enumerable: true, configurable: true });
    return ctx;
  }

  // Takes the context of an ended instance off its handler function. What the handler has in progress (a request, a
  // timer) goes on with it. The handlers of the -connect, -success and -error lists ("keep") that stored something get
  // another context, without the element and with that data, for the next .start() with the same ID
  function _e_context_end(fn, id, ctx) {
    var state = ctx[_e_state_mark], rest = state.keep ? _e_context_rest(ctx) : null, data, ended;
    if (rest) {
      data = _e_context_data(ctx);
      // An empty one is of no use, and a page with thousands of IDs would keep one for each
      if (!_own_names(data).length && ctx.ready === true && ctx.success === false && ctx.error === false && !rest[_e_state_mark].component) { rest = null; }
      if (_e_ended_contexts) {
        ended = _e_ended_contexts.get(state.element) || [];
        ended.push({ ctx: ctx, rest: rest, fn: fn, id: id, data: data, ready: ctx.ready });
        _e_ended_contexts.set(state.element, ended);
      }
    }

    if (rest) { fn[id] = rest; }
    else if (state.replaced) { Object.defineProperty(fn, id, state.replaced); }
    else { delete fn[id]; }
  }

  // Element -> the contexts that .end() took off it: { ctx, rest, fn, id, data, ready }. Not without WeakMap, because a
  // Map would keep the elements in memory, nor without Proxy, which _e_context_link needs
  var _e_ended_contexts = typeof WeakMap === 'function' && typeof Proxy === 'function' ? new WeakMap() : null;

  function _own_names(object) {
    return Object.getOwnPropertyNames(object).concat(Object.getOwnPropertySymbols ? Object.getOwnPropertySymbols(object) : []);
  }

  // What a handler has stored in its context: name -> descriptor
  var _e_context_blank = _e_context_new();
  function _e_context_data(ctx) {
    var data = Object.create(null);
    _own_names(ctx).forEach(function (name) {
      if (!(name in _e_context_blank)) { data[name] = Object.getOwnPropertyDescriptor(ctx, name); }
    });
    return data;
  }

  function _e_context_rest(ctx) {
    var state = ctx[_e_state_mark], rest = _e_context_new(state.replaced, false, ctx);
    Object.defineProperties(rest, _e_context_data(ctx));

    // An unmounted element can still be mounted from it: nothing else has it
    if (state.component.fragment && _e_located(state.component.fragmentPlaceholder)) { rest[_e_state_mark].component = state.component; }
    return rest;
  }

  // An element is started again with "rest", the context that .end() left, or with a new one ("is_new"). A handler can
  // still be using the previous one (it has called .end() and .start(), or waits for a request): what it stores there
  // from now on goes to the one in use. Only the data is shared, not the element nor the lists. "line", common to all
  // the contexts that the element has had, only has the one in use: the ones in between are not kept in memory
  function _e_context_link(element, rest, fn, id, is_new) {
    var
      ended = _e_ended_contexts && _e_ended_contexts.get(element) || [],
      found = ended.filter(function (item) { return is_new ? !item.rest && item.fn === fn && item.id === id : item.rest === rest; }).pop();
    if (!found) { return; }

    ended.splice(ended.indexOf(found), 1);
    if (!Object.isExtensible(found.ctx) || !Object.isExtensible(rest)) { return; }

    var state = found.ctx[_e_state_mark], stored = _e_context_data(found.ctx), current = _e_context_data(rest);

    // What it has stored or deleted since .end(), unless the page has changed it meanwhile
    _own_names(stored).concat(_own_names(found.data)).forEach(function (name) {
      if (_same_property(stored[name], found.data[name]) || !_same_property(current[name], found.data[name])) { return; }
      if (stored[name]) { Object.defineProperty(rest, name, stored[name]); }
      else { delete rest[name]; }
    });
    if (state.ready !== found.ready && rest.ready === found.ready) { rest.ready = state.ready; }

    state.line = state.line || {};
    state.line.ctx = rest;
    rest[_e_state_mark].line = state.line;
    _e_context_forward(found.ctx, state.line, stored);
  }

  // The data of an ended context is the one of the context in use: an accessor for each name that it has, and a
  // prototype for the others. A name that it deletes is no longer shared until it assigns it again
  function _e_context_forward(previous, line, stored) {
    var names = Object.create(null);

    // An object that inherits from the context gets its own properties, like any other
    function put(receiver, name, value) {
      return receiver === previous ? Reflect.set(line.ctx, name, value) : Reflect.defineProperty(receiver, name, { value: value, writable: true, enumerable: true, configurable: true });
    }

    function share(name, descriptor) {
      names[name] = true;
      Object.defineProperty(previous, name, {
        get: function () { return line.ctx[name]; },
        set: descriptor.set || descriptor.writable ? function (value) { put(this, name, value); } : undefined,
        enumerable: descriptor.enumerable,
        configurable: true
      });
    }

    _own_names(stored).forEach(function (name) { if (stored[name].configurable) { share(name, stored[name]); } });
    Object.setPrototypeOf(previous, new Proxy(Object.create(null), {
      has: function (target, name) { return !names[name] && name in line.ctx; },
      get: function (target, name) { return names[name] ? undefined : line.ctx[name]; },
      set: function (target, name, value, receiver) {
        if (!put(receiver, name, value)) { return false; }
        if (receiver === previous && Object.isExtensible(previous)) { share(name, { writable: true, enumerable: true }); }
        return true;
      }
    }));
  }

  // Whether two descriptors (or none) have the same value
  function _same_property(a, b) {
    if (!a || !b) { return a === b; }
    return a.get === b.get && a.set === b.set && (a.value === b.value || (a.value !== a.value && b.value !== b.value));
  }

  // contains() cannot replace isConnected (IE, Edge Legacy): it fails with comments, such as the one that unmount()
  // leaves. A document that has lost its window (a reloaded <iframe>, a closed window) keeps its nodes, but they are in
  // no page: its "location" is null, although Firefox can give it the window of the next one
  function _is_connected(node) {
    var node_document = node && (node.nodeType === 9 ? node : _native(node, 'ownerDocument'));
    if (node_document && !(node_document.defaultView && node_document.location) && _e_cache_get(_e_windows, node_document)) { return false; }
    if (node && typeof node.isConnected === 'boolean') { return node.isConnected; }
    while (node) {
      if (node.nodeType === 9) { return true; }
      node = _parent(node);
    }
    return false;
  }

  function _clear_handler_str(str) {
    return (str || '').split(_e_handlers_re).filter(Boolean);
  }

  function _clear_handler_id(str) {
    return (str || '').replace(_e_ids_re, '');
  }

  // Native event names with uppercase letters, as in Events
  var _e_case_names = Object.create(null);
  (function (names) {
    for (var i = 0; i < names.length; i++) { _e_case_names[names[i].toLowerCase()] = names[i]; }
  }([
    'DOMContentLoaded', 'DOMMouseScroll', 'MozMousePixelScroll', 'DOMActivate', 'DOMFocusIn', 'DOMFocusOut',
    'webkitTransitionEnd', 'webkitAnimationStart', 'webkitAnimationIteration', 'webkitAnimationEnd',
    'MSPointerDown', 'MSPointerUp', 'MSPointerMove', 'MSPointerOver', 'MSPointerOut', 'MSPointerCancel', 'MSGestureEnd',
    'beginEvent', 'endEvent', 'repeatEvent'
  ]));

  // The name that Events registers: in lower case (except _e_case_names) and without "on" ("CLICK" and "onclick" are
  // "click"), unless the event has it ("online")
  function _event_type_name(name) {
    var root = document.documentElement;
    name = String(name).toLowerCase();
    if (name.length > 2 && name.indexOf('on') === 0 && name !== 'online' && !(root && ('on' + name) in root)) {
      name = name.slice(2);
    }
    return _e_case_names[name] || name;
  }

  // "delegated" has the types as keys, and "local" is a list of the ones that do not bubble, registered on the element
  function _split_event_types(names) {
    var events = { delegated: Object.create(null), local: [] };
    for (var i = 0; i < names.length; i++) {
      var name = _event_type_name(names[i].split('.')[0]);
      // Only a namespace (".ns")
      if (!name) { continue; }

      if (!_e_non_bubbling[name]) { events.delegated[name] = true; }
      else if (events.local.indexOf(name) === -1) { events.local.push(name); }
    }
    return events;
  }

  // Adds to "source" the properties of "target" that it does not have
  function _extend(source, target) {
    for (var key in target) {
      if (typeof source[key] !== 'undefined') {
        _console.warn('Key "' + key + '" from target already exists in source, not overwritten.');
        continue;
      }
      source[key] = target[key];
    }

    return source;
  }

  // A value that is neither a function nor a shortcut is skipped, with a warning: it can be there on purpose
  // ({ admin: is_admin && show }). "undefined" is an unknown handler (see _e_each_handler)
  function _check_handlers(group) {
    for (var name in group) {
      var value = group[name];
      if (typeof value === 'function' || typeof value === 'undefined') { continue; }

      var wrong = (Array.isArray(value) ? value : [value]).filter(function (item) { return typeof item !== 'string'; });
      if (wrong.length) {
        _console.warn('_handlers: "' + name + '" must be a Function, a String or an Array of names, not: ' + _handlers.type(wrong[0]).join(', ') + '. Skipped.');
      }
    }
  }

  function _resolve_shortcut(_source, name, visited) {
    visited = visited || Object.create(null);
    name = (name || '').trim();

    if (visited[name]) {
      _error('Circular shortcut reference detected: ' + name);
      return [];
    }

    var target = _source[name];
    if (typeof target === 'function' || typeof target === 'undefined') {
      return [name];
    }

    visited[name] = true;

    var target_array = Array.isArray(target) ? target : [target];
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

  // A property that calls "on_set" with each value assigned to it
  function _get_set(target, _var, _value, on_set) {
    Object.defineProperty(target, _var, {
      get: function () { return _value; },
      set: function (value) {
        _value = value;
        try {
          if (on_set) { on_set(value); }
        }
        catch (e) {
          _error_from('"' + _var + '" set error', e);
        }
      },
      enumerable: true,
      configurable: false
    });
  }

  function _const(target, _var, _value) {
    Object.defineProperty(target, _var, {
      value: _value,
      writable: false,
      enumerable: true,
      configurable: false
    });
  }

  // A constant for the handler, whose value the library can change. Without "on_set", assigning it is an error in
  // strict mode
  function _read_only(target, _var, get, on_set) {
    Object.defineProperty(target, _var, { get: get, set: on_set, enumerable: true, configurable: false });
  }

  // Calls callback(name, fn, ids) for each handler of a list, with the shortcuts resolved; "ids" are the ones of
  // "handler.id". A name that the group does not have is an error, or a call to "unknown"
  function _e_each_handler(handlers, list, callback, unknown) {
    for (var i = 0; i < list.length; i++) {
      var names = _resolve_shortcut(handlers, list[i]);
      for (var j = 0; j < names.length; j++) {
        var ids = names[j].split(_e_handlers_ids_re), name = ids.shift();
        if (typeof handlers[name] === 'function') { callback(name, handlers[name], ids); }
        else if (unknown) { unknown(name); }
        else { _error('Unknown handler: ' + name); }
      }
    }
  }

  // The names and functions that a group has for a list, and whether it lacks any
  function _e_resolve(handlers, list) {
    var found = { names: [], fns: [], missing: false };
    _e_each_handler(handlers, list, function (name, fn) {
      found.names.push(name);
      found.fns.push(fn);
    }, function () { found.missing = true; });
    return found;
  }

  // Runs the handlers of an element with an event or, from .start(), with an empty object; each one with the context of
  // its "handler.id" or, if there is none, of the element. A list that has begun runs to its end, even if a handler
  // ends the element: the rest get the contexts of the beginning. In sequential mode, only if there is none at their
  // turn, because the handler may have started a new element with the same ID; in middleware mode always, because
  // next() can be called much later
  function _e_run(instance, list, event) {
    var steps = [];
    _e_each_handler(instance.source, list, function (name, fn, ids) {
      var own = _e_live(fn, instance.id);
      for (var k = 0; k < (ids.length || 1); k++) {
        steps.push({ name: name, fn: fn, id: ids[k], written: ids[k] && _e_live(fn, ids[k]), own: own });
      }
    });

    if (instance.middleware) {
      _e_chain(steps, event, 'middleware', function (step) { return step.written || (step.id && _e_live(step.fn, step.id)) || step.own; });
      return;
    }

    for (var i = 0; i < steps.length; i++) {
      var step = steps[i], ctx = (step.id && _e_live(step.fn, step.id)) || _e_live(step.fn, instance.id) || step.own;
      // With a repeated ID, .end() of the first element deletes the context that both used
      if (!ctx) { continue; }

      try {
        _call.call(step.fn, ctx, event);
      }
      catch (e) {
        _error_from('"' + step.name + '" sequential', e);
      }
    }
  }

  // Each handler receives "value", the data object and next(data), which runs the rest
  function _e_chain(steps, value, mode, context) {
    function link(i) {
      return function (data) {
        if (i >= steps.length) { return data; }

        var step = steps[i], ctx = context(step);
        if (!ctx) { return link(i + 1)(data); }

        try {
          return _call.call(step.fn, ctx, value, data, link(i + 1));
        }
        catch (e) {
          _error_from('"' + step.name + '" ' + mode, e);
        }
      };
    }

    link(0)(Object.create(null));
  }

  // Also once the instance has ended
  function _e_own_context(instance, fn) {
    for (var i = 0; i < instance.contexts.length; i++) {
      if (instance.contexts[i].fn === fn) { return instance.contexts[i].ctx; }
    }
  }

  // Calls callback(fn, ctx, "handler.id") for the handlers of a -connect, -success or -error list, with the contexts of
  // all the elements that have them, or of the IDs written; "ids" limits it to some. Each context is looked up at its
  // turn, because a previous handler can end its element. The instance that runs the list always has its own ones, even
  // if it has ended, and not the ones of an element started later with its ID
  function _e_each_context(instance, list, ids, callback) {
    var is_late = instance.ended;

    _e_each_handler(instance.source, list, function (name, fn, written) {
      var own = _e_own_context(instance, fn), targets = written;
      if (!targets.length) {
        targets = Object.keys(fn).filter(function (id) { return !!_e_live(fn, id); });
        if (own && targets.indexOf(instance.id) === -1) { targets.push(instance.id); }
      }

      for (var i = 0; i < targets.length; i++) {
        var id = targets[i], own_target = id === instance.id ? own : undefined, ctx;
        if (ids && ids.indexOf(id) === -1) { continue; }

        ctx = (is_late && own_target) || _e_live(fn, id) || own_target;
        if (ctx) { callback(fn, ctx, name + '.' + id); }
      }
    });
  }

  // What "this.success = value" and "this.error = value" do
  function _e_reaction(instance, list, middleware, label) {
    if (!list.length) { return null; }

    return function (value) {
      var steps = [];
      _console.info('_handlers:', label, instance.id);

      if (middleware) {
        _e_each_context(instance, list, null, function (fn, ctx, name) { steps.push({ name: name, fn: fn, ctx: ctx }); });
        _e_chain(steps, value, 'direct middleware execution', function (step) { return step.ctx; });
        return;
      }

      _e_each_context(instance, list, null, function (fn, ctx, name) {
        try {
          _call.call(fn, ctx, value);
        }
        catch (e) {
          _error_from('"' + name + '" direct sequential execution', e);
        }
      });
    };
  }

  // What this.connect() does. Without "ids" it reaches all the contexts; with an empty list, none
  function _e_connection(instance, list, attribute) {
    return function (name, data, ids) {
      if (!list.length) {
        _console.info('_handlers: Nothing to be connected, add "' + attribute + '-connect".');
        return;
      }

      var is_named = typeof name === 'string', has_data = typeof data !== 'undefined';
      // Only when it assigns a state: this.connect("ready") delivers that text
      if (is_named && has_data && _e_reserved[name]) {
        _console.warn('_handlers:', attribute, instance.id, 'Wrong target:', name);
        return;
      }
      if (!is_named && has_data) {
        _console.warn('_handlers: Wrong connect:', name, data, ids);
        return;
      }

      ids = typeof ids === 'undefined' || ids === null ? null : (Array.isArray(ids) ? ids : [ids]).map(String);
      _e_each_context(instance, list, ids, function (fn, ctx, label) {
        try {
          if (has_data) { ctx[name] = data; }
          else { _call.call(fn, ctx, name); }
        }
        catch (e) {
          _error_from('"' + label + '" connect', e);
        }
      });
    };
  }

  // Gives an instance its context in each handler function. With "keep", .end() leaves its data (see _e_context_end)
  function _e_register(instance, keep) {
    return function (name, fn) {
      var id = instance.id, ctx = _e_context(fn, id), owner = ctx && ctx[_e_state_mark].instance, is_new, state;

      instance.used[name] = fn;

      // Its element left the document without .end(): that instance is released, and the new element gets contexts of
      // its own
      if (owner && owner !== instance && !_e_located(owner.element) && _e_located(instance.element)) {
        _e_release_list([owner]);
        ctx = _e_context(fn, id);
        owner = null;
      }

      if (owner) {
        // A handler of a -success list that is also in data-e-handler or in a -start list: .end() deletes its context
        if (!keep && owner === instance) { ctx[_e_state_mark].keep = false; }
        _console.info('_handlers: Handler "' + name + '.' + id + '" already used.');
        return;
      }

      is_new = !ctx;
      if (is_new) { ctx = _e_context_create(fn, name, id, instance.component.ignored); }
      if (!ctx) { return; }
      if (!is_new || !instance.component.ignored) { _e_context_link(instance.element, ctx, fn, id, is_new); }

      state = ctx[_e_state_mark];
      state.instance = instance;
      state.keep = keep;
      state.component = _extend(Object.create(null), instance.component);
      instance.contexts.push({ fn: fn, ctx: ctx });

      if (instance.component.ignored) { return; }

      var
        handlers = instance.source,
        initial = instance.initialElement,
        attribute = 'data-e-' + _kebab_case(name),
        middleware = _has_attribute(initial, attribute + '-middleware'),
        connect = _clear_handler_str(_get_attribute(initial, attribute + '-connect')),
        success = _clear_handler_str(_get_attribute(initial, attribute + '-success')),
        error = _clear_handler_str(_get_attribute(initial, attribute + '-error')),
        register = _e_register(instance, true);

      state.element = instance.element;
      state.initialElement = initial;

      _e_each_handler(handlers, connect, register);
      state.connect = _e_connection(instance, connect, attribute);

      _e_each_handler(handlers, success, register);
      state.success = _e_reaction(instance, success, middleware, attribute + ' success');

      _e_each_handler(handlers, error, register);
      state.error = _e_reaction(instance, error, middleware, attribute + ' error');
    };
  }

  function _is_handler_root(node) {
    return !!node && typeof _native(node, 'hasAttribute') === 'function' && _has_attribute(node, 'data-e-handler');
  }

  function _contains(root, node) {
    if (typeof root.contains === 'function') { return root.contains(node); }
    while (node && node !== root) { node = _parent(node); }
    return !!node;
  }

  // The comment that unmount() left in the place of an element, or of the one that contains it; with "through_hosts",
  // also of the one that contains its ShadowRoot. Not if the page has taken the element out of the fragment of
  // unmount()
  function _e_placeholder(node, through_hosts) {
    while (node) {
      var owner = _e_cache_get(_e_elements, node), parent = _parent(node);
      if (owner && owner.placeholder && owner.fragment === parent) { return owner.placeholder; }
      node = parent || (through_hosts && node.nodeType === 11 && node.host) || null;
    }
    return null;
  }

  // Whether a node is in a document. An unmounted one is where its comment is; "seen" is for a page that moves that
  // comment into the same element
  function _e_located(node) {
    for (var seen = []; node && seen.indexOf(node) === -1; node = _e_placeholder(node, true)) {
      if (_is_connected(node)) { return true; }
      seen.push(node);
    }
    return false;
  }

  // Whether a node is inside an element that data-e-handler-ignore keeps out of the page: .start() does not process it,
  // unless its start node ("root") is inside too
  function _e_is_ignored(node, root) {
    if (_is_connected(node)) { return false; }
    while (node !== root && (node = _parent(node))) {
      var owner = _e_cache_get(_e_elements, node);
      if (owner && owner.component.ignored) { return true; }
    }
    return false;
  }

  // The argument of .start() or .end(), as a Node. An empty one (null from a querySelector() that found nothing) is an
  // error: it would select the whole document. So is a selector that finds nothing, unless it "is_known": .end() can
  // still end what it started
  function _e_start_node(start_node, is_known) {
    var node = start_node, type;
    if (!start_node) {
      _error('Start Node must be a Node or a CSS selector, not: ' + (start_node === '' ? 'an empty String' : _handlers.type(start_node).join(', ')) + '. Omit it to use the whole document.');
      return;
    }

    type = _handlers.type(start_node).join(', ');
    if (typeof start_node === 'string') {
      try {
        node = document.querySelector(start_node);
      }
      catch (e) {
        _error_from('Start Node must not be: ' + type + ', or', e);
        return;
      }
      if (!node) {
        if (!is_known) { _error('Start Node must not be: ' + type + ', or: no element matches "' + start_node + '".'); }
        return;
      }
    }
    else if (!_check_object(start_node)) { return; }

    if (typeof _native(node, 'querySelectorAll') !== 'function') {
      _error('Start Node must not be: ' + type + '. It must be a Node or a CSS selector.');
      return;
    }
    return node;
  }

  // The scope of .start() and .end(), by its argument: its root, the elements found and the instances started. A second
  // .start() uses the same elements until all have ended; then "nodes" is null, and the next one looks for them again
  function _e_scope(start_node) {
    var scope = _e_cache_get(_e_scopes, start_node), root;
    if (scope && scope.nodes) { return scope; }

    root = typeof start_node === 'undefined' ? document : _e_start_node(start_node);
    if (!root) { return; }

    if (!scope) {
      scope = { key: start_node, instances: Object.create(null), count: 0, starting: 0 };
      _e_cache_register(_e_scopes, start_node, scope);
    }
    scope.nodes = _find_all(root, _e_handlers_str);
    // Without elements, the scope of a selector would keep its node in memory
    scope.root = scope.nodes.length || _is_handler_root(root) ? root : null;
    return scope;
  }

  function _e_scope_clean(scope) {
    if (!scope.count && !scope.nodes && !scope.starting) { _e_cache_delete(_e_scopes, scope.key); }
  }

  // Whether .end() of a group ends an instance: it has, by name, some handler of its data-e-handler. The functions are
  // not compared: an object literal has new ones in every call
  function _e_in_group(instance, handlers) {
    for (var i = 0; i < instance.names.length; i++) {
      if (typeof handlers[instance.names[i]] === 'function') { return true; }
    }
    return !instance.names.length;
  }

  // Whether a group has, for every handler that an instance uses, the function it was started with, and resolves its
  // data-e-handler to the same handlers
  function _e_same_functions(instance, handlers) {
    if (handlers === instance.source) { return true; }

    for (var name in instance.used) {
      if (handlers[name] !== instance.used[name]) { return false; }
    }

    var found = _e_resolve(handlers, instance.list);
    return found.names.length === instance.names.length && found.names.every(function (name, i) { return name === instance.names[i]; });
  }

  // What .start() registers for an element, so that .end() undoes exactly that, whatever its attributes say by then
  function _e_instance_create(handlers, element, id, list, found) {
    var instance = {
      uid: ++_e_instance_last,
      source: handlers,
      element: element,
      id: id,
      list: list,
      names: found.names,         // With the shortcuts resolved
      fns: found.fns,
      used: Object.create(null),  // Every handler that it uses, in any list: name -> function
      contexts: [],               // { fn, ctx }
      scopes: [],
      middleware: _has_attribute(element, 'data-e-handler-middleware'),
      propagation: _has_attribute(element, 'data-e-handler-propagation'),
      initialElement: null,
      fragment: null,             // Where unmount() put the element, and the comment that it left
      placeholder: null,
      events: null,               // See _split_event_types
      root: null,                 // The node whose listener runs its handlers (see _e_listen)
      roots: [],                  // The nodes with its delegated listeners: that one and, for a ShadowRoot, <html>
      listeners: [],              // { group, listener } (see _e_listeners)
      ended: false
    };

    instance.component = {
      fragment: null,
      fragmentPlaceholder: null,

      ignored: _has_attribute(element, 'data-e-handler-ignore'),

      unmountFn: function () {
        try {
          var parent = _parent(element);
          if (parent && _is_connected(element)) {
            _console.log('_handlers unmount:', id);
            this.fragment = instance.fragment = document.createDocumentFragment();
            this.fragmentPlaceholder = instance.placeholder = document.createComment(id);

            _native(parent, 'replaceChild').call(parent, this.fragmentPlaceholder, element);
            this.fragment.appendChild(element);

            this.ignored = true;
            return this.fragment;
          }
        }
        catch (e) {
          // Some browsers fire "blur" while they take out the focused element: a handler can have unmounted it already
          if (!instance.placeholder || _parent(element) !== instance.fragment) { _error_from('unmount', e); }
          else {
            this.fragment = instance.fragment;
            this.fragmentPlaceholder = instance.placeholder;
            this.ignored = true;
            return this.fragment;
          }
        }
        _console.warn('_handlers unmount: "' + id + '" Node or parent disconnected from DOM.');
      },

      mountFn: function () {
        try {
          var parent = this.fragment && this.fragmentPlaceholder && _parent(this.fragmentPlaceholder);
          if (parent && _is_connected(this.fragmentPlaceholder)) {
            _console.log('_handlers mount:', id);

            _native(parent, 'replaceChild').call(parent, this.fragment, this.fragmentPlaceholder);

            this.fragment = instance.fragment = null;
            this.fragmentPlaceholder = instance.placeholder = null;
            this.ignored = false;
            return element;
          }
        }
        catch (e) {
          _error_from('mount', e);
        }

        _console.warn('_handlers mount: "' + id + '" Node or parent disconnected from DOM.');
      }
    };

    _e_cache_register(_e_elements, element, instance);
    _e_instances[instance.uid] = instance;

    var element_document = _native(element, 'ownerDocument');
    if (element_document && element_document.defaultView && !_e_cache_get(_e_windows, element_document)) { _e_cache_register(_e_windows, element_document, true); }

    return instance;
  }

  // With a repeated ID, .end() of the first element deletes the contexts that both used: the other one does not run
  function _e_instance_alive(instance) {
    return !instance.ended && _e_has_context(instance);
  }

  // Its contexts, or the ones of the element with the same ID and handlers that has taken its place
  function _e_has_context(instance) {
    for (var i = 0; i < instance.fns.length; i++) {
      if (_e_live(instance.fns[i], instance.id)) { return true; }
    }
    return false;
  }

  // The route of an event: the elements whose handlers it runs, from the target out, as { instance, root }, where
  // "root" is the node whose listener runs them. It is decided before any handler runs: one that ends or starts
  // elements does not change it. "before" is the route decided by another node for the same event
  function _e_route(event, delegation_root, is_paused, before) {
    var
      // composedPath() also gives what a walk up from the target misses: the inside of the open ShadowRoots, and what
      // is around a <slot>
      path = typeof event.composedPath === 'function' ? event.composedPath() : [],
      node = path.length ? path[0] : event.target,
      previous = null, i = 0, steps = [];

    function step_of(node) {
      var instance = _e_cache_get(_e_elements, node), root;
      if (before && before.path.indexOf(node) !== -1) {
        return before.steps.filter(function (step) { return step.instance.element === node; })[0];
      }

      // An event that does not bubble is only for its target, and for the host of the ShadowRoot where its target is
      if ((!event.bubbles && previous && previous.host !== node) || !instance || !instance.root ||
        !instance.events.delegated[event.type] || !_e_instance_alive(instance)) { return; }

      // An element moved out of its ShadowRoot runs in <html>: the event does not go through that ShadowRoot
      root = instance.root === delegation_root || path.indexOf(instance.root) !== -1 ? instance.root : _e_html(delegation_root.ownerDocument);
      return root === delegation_root && is_paused(instance) ? undefined : { instance: instance, root: root };
    }

    while (node) {
      var step = step_of(node);
      if (step) {
        steps.push(step);
        if (!event.bubbles || !step.instance.propagation) { break; }
      }

      previous = node;
      node = path.length ? path[++i] : event.bubbles ? _parent(node) : null;
    }
    return { path: path, steps: steps, done: [] };
  }

  // Event -> its route. The ShadowRoots get the event after <html>, which does not see what is inside a closed one
  var _e_routes = typeof WeakMap === 'function' ? new WeakMap() : null;

  // One listener per event type for the elements of every scope and group: an event walks the page once, and runs the
  // handlers in the order of the elements. "group" has the node of the listener: <html> or a ShadowRoot
  function _e_dispatch(event, group, listener) {
    var root = group.root, last = group.list[group.list.length - 1], route, steps, errors = [], i;

    // With more than one listener (see _e_listeners), the last one runs all the handlers
    if (listener !== last) {
      listener.event = event;
      return;
    }

    // The listener of the element is paused: it has not received this event
    function is_paused(instance) {
      for (var j = 0; group.list.length > 1 && j < instance.listeners.length; j++) {
        var own = instance.listeners[j];
        if (own.group === group && own.listener !== last && own.listener.event !== event) { return true; }
      }
      return false;
    }

    route = root.nodeType === 11 && _e_routes ? _e_routes.get(event) : undefined;
    // "done" is for an event object that is dispatched again
    if (route && route.done.indexOf(root) !== -1) { route = undefined; }
    if (!route || route.path.indexOf(root) === -1) {
      route = _e_route(event, root, is_paused, route);
      if (_e_routes) { _e_routes.set(event, route); }
    }
    route.done.push(root);
    steps = route.steps.filter(function (step) { return step.root === root && !is_paused(step.instance); });
    for (i = 0; i < group.list.length; i++) { group.list[i].event = null; }

    for (i = 0; i < steps.length; i++) {
      // A handler has ended this one, and nothing has taken its place
      if (!_e_has_context(steps[i].instance)) { continue; }
      // An error in an element does not affect the others
      try { _e_run(steps[i].instance, steps[i].instance.list, event); }
      catch (e) { errors.push(e); }
    }

    if (errors.length > 1) { _error_fn(errors.map(function (e) { return e.message; }).join('\n'), errors[0]); }
    if (errors.length) { throw errors[0]; }
  }

  // Where the delegated events of an element are listened to: the <html> of its document or its ShadowRoot, out of
  // which the target is the host. An unmounted element is where its comment is; one that is in no document is expected
  // in this one
  function _e_delegation_root(node) {
    for (var seen = []; node && seen.indexOf(node) === -1; node = _e_placeholder(node)) {
      var get_root = _native(node, 'getRootNode'), root = typeof get_root === 'function' ? get_root.call(node) : null;
      if (root && root.nodeType === 11 && root.host) { return root; }
      if (root && root.nodeType === 9) { return _e_html(root); }
      seen.push(node);
    }
    return document.documentElement;
  }

  // A document without a window (the one of a <template>) has no events
  function _e_html(node_document) {
    return (node_document.defaultView ? node_document : document).documentElement;
  }

  // The listeners of an element of a ShadowRoot are also in <html>, for when it is moved out of it. "start" is the
  // number of the .start() in progress: each group of listeners is checked once in it
  function _e_listen(instance, start) {
    if (instance.ended || !instance.events) { return; }

    var is_new = !instance.root;
    if (is_new) {
      instance.root = _e_delegation_root(instance.element);
      instance.roots = instance.root.nodeType === 11 ? [_e_html(instance.root.ownerDocument), instance.root] : [instance.root];
    }

    for (var i = 0; i < instance.roots.length; i++) {
      for (var type in instance.events.delegated) {
        var group = _e_listeners(instance.roots[i], type);
        if (group.start !== start) {
          group.start = start;
          _e_unpaused(function () { _e_listeners_check(group); });
        }
        if (is_new) { instance.listeners.push({ group: group, listener: _e_listener_use(group) }); }
      }
    }

    if (is_new && instance.events.local.length) {
      _events(instance.element).on(_e_local_names(instance), function (event) {
        if (_e_instance_alive(instance)) { _e_run(instance, instance.list, event); }
      }, { overwrite: true });
    }
  }

  // The delegated listeners of an event type in a node: one for all the elements, unless the page pauses it with
  // Events. That one is left paused, and the elements started later get another one, the last of "list"
  function _e_listeners(root, type) {
    var types = _e_cache_get(_e_roots, root);
    if (!types) {
      types = Object.create(null);
      _e_cache_register(_e_roots, root, types);
    }
    return (types[type] = types[type] || { root: root, type: type, list: [], is_paused: false, start: 0 });
  }

  // The page can also have removed them, with .off() on <html>: they are registered again. A manual trigger runs a
  // listener if it is active and, with "resume", also if it is paused
  var _e_checking = false, _e_checked = false;
  function _e_listeners_check(group) {
    function runs(name, options) {
      _e_checking = true;
      _e_checked = false;
      try {
        if (options) { _events(group.root).on(name, options); }
        else { _events(group.root).on(name); }
      }
      finally { _e_checking = false; }
      return _e_checked;
    }

    for (var i = 0; i < group.list.length; i++) {
      var name = group.list[i].name;
      group.is_paused = !runs(name) && runs(name, { resume: true, execute: true });
      if (group.is_paused) { _events(group.root).off(name, { pause: true }); }
      else if (!_e_checked) { _e_listener_register(group, group.list[i]); }
    }
  }

  function _e_listener_register(group, listener) {
    _events(group.root).on(listener.name, function (event) {
      if (_e_checking) { _e_checked = true; }
      else { _e_dispatch(event, group, listener); }
    }, { capture: true, overwrite: true });
  }

  function _e_listener_use(group) {
    if (!group.list.length || group.is_paused) {
      group.list.push({ name: group.type + _e_namespace + '_' + (++_e_listener_last), count: 0, event: null });
      group.is_paused = false;
      _e_listener_register(group, group.list[group.list.length - 1]);
    }
    group.list[group.list.length - 1].count++;
    return group.list[group.list.length - 1];
  }

  function _e_local_names(instance) {
    return instance.events.local.map(function (type) { return type + _e_namespace + '_' + instance.uid; }).join(',');
  }

  function _e_release(instance) {
    var i;

    instance.ended = true;
    delete _e_instances[instance.uid];
    _e_cache_delete(_e_elements, instance.element);
    if (_e_ended_contexts) { _e_ended_contexts.delete(instance.element); }

    for (i = 0; i < instance.contexts.length; i++) {
      var context = instance.contexts[i];
      if (_e_context(context.fn, instance.id) === context.ctx) { _e_context_end(context.fn, instance.id, context.ctx); }
    }

    for (i = 0; i < instance.scopes.length; i++) {
      var scope = instance.scopes[i];
      delete scope.instances[instance.uid];
      scope.count--;
      if (!scope.count) { scope.nodes = null; }
      _e_scope_clean(scope);
    }

    if (!instance.root) { return; }

    for (i = 0; i < instance.listeners.length; i++) {
      var group = instance.listeners[i].group, listener = instance.listeners[i].listener;
      if (--listener.count < 1) {
        group.list.splice(group.list.indexOf(listener), 1);
        _events(group.root).off(listener.name);
      }
    }

    if (instance.events.local.length) { _events(instance.element).off(_e_local_names(instance)); }
  }

  // During _events.pause(), Events ignores .off()
  function _e_release_list(released) {
    if (!released.length) { return; }

    _e_unpaused(function () {
      for (var i = 0; i < released.length; i++) {
        if (!released[i].ended) { _e_release(released[i]); }
      }
    });
  }

  function _e_end(handlers) {
    return function (args, start_node) {
      var
        is_document = typeof start_node === 'undefined',
        scope = _e_cache_get(_e_scopes, start_node),
        root = is_document ? null : _e_start_node(start_node, !!scope),
        released = [], picked = Object.create(null), uid;

      if (!is_document && !root && !scope) { return; }

      function pick(instance) {
        if (!instance || picked[instance.uid] || !_e_in_group(instance, handlers)) { return; }
        picked[instance.uid] = true;
        released.push(instance);
      }

      // The instances of a node and of its descendants, from any scope. Not an unmounted element whose comment is
      // inside: the page can still mount it, so only its scope ends it
      function pick_tree(node) {
        var nodes = _find_all(node, '*');
        pick(_e_cache_get(_e_elements, node));
        for (var n = 0; n < nodes.length; n++) { pick(_e_cache_get(_e_elements, nodes[n])); }
      }

      // The IDs found are free for the next .start(). An element out of the page with one of those contexts ends too:
      // the one in the page would run its handlers with that context
      function pick_ids(node) {
        var nodes = _find_all(node, _e_handlers_str);
        if (_is_handler_root(node)) { pick_id(node); }
        for (var n = 0; n < nodes.length; n++) { pick_id(nodes[n]); }
      }

      function pick_id(element) {
        var
          instance = _e_cache_get(_e_elements, element),
          id = instance ? instance.id : _clear_handler_id(_get_attribute(element, 'data-e-handler-id')),
          fns = instance ? instance.fns : _e_resolve(handlers, _clear_handler_str(_get_attribute(element, 'data-e-handler'))).fns;

        for (var f = 0; f < fns.length; f++) {
          var ctx = _e_context(fns[f], id), owner = ctx && ctx[_e_state_mark].instance;
          if (owner && owner !== instance && !_is_connected(owner.element)) { pick(owner); }
        }
      }

      if (scope) {
        // Even if their elements are no longer in the page
        for (uid in scope.instances) { pick(scope.instances[uid]); }
        // The next .start() looks for the elements again
        scope.nodes = null;
      }

      if (is_document) {
        // Every instance of the document, and the ones whose element left it without unmount() nor .end()
        for (uid in _e_instances) {
          var candidate = _e_instances[uid];
          if (!picked[uid] && (_contains(document.documentElement, candidate.element) || !_e_located(candidate.element))) { pick(candidate); }
        }
        pick_ids(document);
      }
      else {
        if (root) {
          pick_tree(root);
          pick_ids(root);
        }
        // The selector finds another node now, or none
        if (scope && scope.root && scope.root !== root) { pick_tree(scope.root); }
      }

      _e_release_list(released);
      if (scope) { _e_scope_clean(scope); }
    };
  }

  function _e_start(handlers) {
    return function (args, start_node) {
      // If Events was paused while this file was loaded, its probe has not worked yet
      if (!_e_probe_works) { _e_events_paused(); }

      var scope = _e_scope(start_node);
      if (!scope) { return; }

      var
        // The ones of this call: a handler can end the scope and start it again meanwhile
        root = scope.root, nodes = scope.nodes, start = ++_e_last_start, i,
        // "other": the elements that were already started with other functions
        run = { started: [], end_starts: [], copies: [], other: 0 };

      scope.starting++;

      try {
        // The start node itself, only if it is a handler element
        if (_is_handler_root(root)) { _e_start_element(handlers, scope, root, run); }

        for (i = 0; i < nodes.length; i++) {
          if (_e_is_ignored(nodes[i], root)) { continue; }

          // The ones that are no longer anywhere: a handler of this .start() has replaced them, or they were ended and
          // removed
          if (!_e_cache_get(_e_elements, nodes[i]) && !_e_located(nodes[i]) && !_contains(root, nodes[i])) { continue; }

          _e_start_element(handlers, scope, nodes[i], run);
        }

        // The listeners go before the data-e-handler-end-start handlers
        for (i = 0; i < run.started.length; i++) { _e_listen(run.started[i], start); }
        for (i = 0; i < run.end_starts.length; i++) { run.end_starts[i](); }
      }
      catch (e) {
        _error_from('DOM iteration', e);
      }
      finally {
        scope.starting--;
        _e_scope_clean(scope);

        if (run.other) {
          _console.warn('_handlers: .start() found ' + run.other + ' element(s) already started with other handler functions. They keep the ones they were started with: call .end() first to start them with this group.');
        }
      }
    };
  }

  // The copy for initialElement, made in a document without a window: custom elements do not run their constructor
  // there, and images are not requested. An element inside another one already copied uses its part of that copy, if it
  // has not changed: nested elements are not copied once per level. "copies" has the ones of its ancestors, the
  // innermost one last
  var _e_copy_document, _e_copy_base_uri;
  function _e_copy(copies, element) {
    var last;
    while ((last = copies[copies.length - 1]) && !_contains(last.element, element)) { copies.pop(); }

    for (var i = last ? last.next : 0; last && i < last.nodes.length; i++) {
      if (last.nodes[i] !== element) { continue; }
      last.next = i + 1;
      if (_native(last.copies[i], 'isEqualNode').call(last.copies[i], element)) { return last.copies[i]; }
      break;
    }

    var copy = _e_copy_target().importNode(element, true);
    copies.push({ element: element, nodes: _find_all(element, _e_handlers_str), copies: _find_all(copy, _e_handlers_str), next: 0 });
    return copy;
  }

  // The document of the copies: a clone of this one without its content, so that relative URLs and selectors work as in
  // the page. A <base>, which a policy may forbid, is only added if the page has one or cannot be cloned
  function _e_copy_target() {
    var base_uri = document.baseURI || root.location.href, copy;
    if (_e_copy_document && _e_copy_base_uri === base_uri) { return _e_copy_document; }
    try { copy = document.cloneNode(false); }
    catch (e) { copy = null; }
    if (!copy || typeof copy.importNode !== 'function') { copy = document.implementation.createHTMLDocument(''); }
    if (copy.baseURI !== base_uri) {
      // In an XML document, createElement() does not make HTML elements
      var parent = copy;
      (copy.head ? ['base'] : ['html', 'head', 'base']).forEach(function (name) {
        parent = (copy.head || parent).appendChild(copy.createElementNS('http://www.w3.org/1999/xhtml', name));
      });
      parent.setAttribute('href', base_uri);
    }
    _e_copy_document = copy;
    _e_copy_base_uri = base_uri;
    return _e_copy_document;
  }

  // An element that is already started keeps its group, ID and handlers until .end(): only the handlers of its
  // data-e-handler-start and data-e-handler-end-start run again
  function _e_start_element(handlers, scope, element, run) {
    var
      instance = _e_cache_get(_e_elements, element),
      is_new = !instance,
      unmounted = false,
      start_handlers, end_handlers;

    if (is_new) {
      var id = _clear_handler_id(_get_attribute(element, 'data-e-handler-id'));
      if (!id) {
        _error(_e_handler_id_required);
        return;
      }

      var list = _clear_handler_str(_get_attribute(element, 'data-e-handler'));
      if (!list[0]) {
        _error(_e_handler_required);
        return;
      }

      var found = _e_resolve(handlers, list);
      if (found.missing && !found.fns.length) {
        // An error or, with errors(false), an element left free for the group that has its handlers
        _e_each_handler(handlers, list, _noop);
        return;
      }

      instance = _e_instance_create(handlers, element, id, list, found);
    }
    // For an element of another group, the call is a repeated .start() of that group: .start() warns at its end, unless
    // this group has nothing to do with the element
    else if (_e_in_group(instance, handlers) && !_e_same_functions(instance, handlers)) {
      run.other++;
    }

    handlers = instance.source;

    if (!scope.instances[instance.uid]) {
      scope.instances[instance.uid] = instance;
      scope.count++;
      instance.scopes.push(scope);
    }

    // With data-e-handler-ignore it was only unmounted: once it is in the page again, this is its first real start
    if (!is_new && instance.component.ignored) {
      if (!_is_connected(element)) { return; }
      var nodes = scope.nodes;
      _e_release_list([instance]);
      scope.nodes = nodes; // Ending its only instance made the scope forget its list
      _e_start_element(handlers, scope, element, run);
      return;
    }

    try {
      if (is_new) {
        if (instance.component.ignored) {
          _console.info('_handlers ignored:', instance.id, instance.list);
          // Only once it is unmounted: it stays if the element is not in a document
          if (instance.component.unmountFn()) {
            _native(element, 'removeAttribute').call(element, 'data-e-handler-ignore');
            unmounted = true;
          }
        }
        else {
          instance.initialElement = _e_copy(run.copies, element);
        }
      }

      _e_each_handler(handlers, instance.list, _e_register(instance, false));
      if (instance.component.ignored) { return; }

      // The events are the ones of the first .start(), like the ID and the handlers
      if (is_new && _has_attribute(element, 'data-e-handler-event')) {
        var handler_events = _clear_handler_str(_get_attribute(element, 'data-e-handler-event'));
        if (handler_events[0]) { instance.events = _split_event_types(handler_events); }
        else { _error(_e_handler_event_required); }
      }

      start_handlers = _e_start_handlers(instance, 'data-e-handler-start');
      end_handlers = _e_start_handlers(instance, 'data-e-handler-end-start');
    }
    catch (e) {
      // It is not left half started: the next .start() processes it again
      if (is_new) {
        try {
          if (unmounted && instance.component.mountFn()) { _native(element, 'setAttribute').call(element, 'data-e-handler-ignore', ''); }
          _e_release_list([instance]);
        }
        catch (undo_error) { /* The error of the start is the one reported */ }
      }
      throw e;
    }

    run.started.push(instance);
    if (start_handlers) {
      start_handlers();
      // They can have changed the elements inside this one, also in ways that isEqualNode() does not see (the value of
      // a field): those are copied again
      run.copies = [];
    }
    if (end_handlers) { run.end_starts.push(end_handlers); }
  }

  // Returns the function that runs the handlers of the attribute, or the ones of data-e-handler if it is empty
  function _e_start_handlers(instance, attribute) {
    if (!_has_attribute(instance.element, attribute)) { return; }

    var list = _clear_handler_str(_get_attribute(instance.element, attribute));
    if (!list[0]) { list = instance.list; }

    _e_each_handler(instance.source, list, _e_register(instance, false));

    return function () {
      // Another handler of the same .start() has ended the element
      if (instance.ended) { return; }

      try {
        _e_run(instance, list, Object.create(null));
      }
      catch (e) {
        _error_from('"' + instance.id + '"."' + list.toString() + '" error', e);
      }
    };
  }

  _handlers.fn(function () {
    var handlers = Object.create(null);

    for (var handler = 0; handler < arguments.length; handler++) {
      var _handlers_arg = arguments[handler];

      if (typeof _handlers_arg === 'string' && _e_public_handlers[_handlers_arg]) {
        _handlers_arg = _e_public_handlers[_handlers_arg];
      }

      // An unknown group name is still a String: an error, instead of copying its characters
      if (!_check_object(_handlers_arg)) { continue; }
      if (typeof arguments[handler] !== 'string') { _check_handlers(_handlers_arg); }
      _extend(handlers, _handlers_arg);
    }

    return {
      public: function (args, name) {
        if (typeof name !== 'string') {
          _error('Handlers public name must be a String, not: ' + _handlers.type(name).join(', '));
          return;
        }

        if (name.length < 1 || name.length > 128) {
          _error('Handlers public name must be between 1 and 128 characters long.');
          return;
        }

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
