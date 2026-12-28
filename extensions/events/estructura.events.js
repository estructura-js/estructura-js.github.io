/*!
Estructura / Events extension v1.24.3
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
  // The global is created everywhere (Handlers reads it); CommonJS and AMD also get the API
  var api = factory(root);
  root._events = api;
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = api;
  }
  else if (typeof define === 'function' && define.amd) {
    define(function () { return api; });
  }
}(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : this, function (root) {
  'use strict';

  // require(), AMD and ES modules do not see the global core as a variable
  var _e = root._e;
  if (typeof _e !== 'function') {
    throw new Error('_events: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
  }

  // A second load (a repeated <script>, two bundles) would lose what is already registered: the first one stays
  if (_e.instance('events').config.locked) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_events: this extension was already loaded. The second load was ignored.');
    }
    return _e.instance('events');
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

  // "cause" is what a callback threw, set as a property because any value can be thrown, also undefined
  function _error(message, has_cause, cause) {
    var e = new Error(message);
    e.name = '_events';
    if (has_cause) { Object.defineProperty(e, 'cause', { value: cause, writable: true, configurable: true }); }
    throw e;
  }

  var
  verify_own_property_fn = Object.prototype.hasOwnProperty,
  verify_weakmap = typeof WeakMap === 'function';

  function _is_object(object) {
    return object && typeof object === 'object';
  }

  function _is_function(fn) {
    return typeof fn === 'function';
  }

  // Any value can be thrown, even one that fails when it is read (a revoked Proxy): this never throws
  function _error_message(e) {
    try {
      if (e && typeof e.message === 'string') { return e.message; }
      return String(e);
    }
    catch (no_text) {
      try { return Object.prototype.toString.call(e); }
      catch (no_type) { return '[unknown error]'; }
    }
  }

  // An omitted argument, or an object with options
  function _is_config(value) {
    return _is_undefined(value) || value === null || Object.prototype.toString.call(value) === '[object Object]';
  }

  function _is_undefined(data) {
    return typeof data === 'undefined';
  }

  function simple_object_copy(destination_object, source_object) {
    for (var field in source_object) {
      if (!verify_own_property_fn.call(source_object, field)) { continue; }
      destination_object[field] = source_object[field];
    }
    return destination_object;
  }

  var
  _events = _e.instance('events'),
  _events_on = true,
  _events_library = verify_weakmap ? new WeakMap() : {},
  _events_last_id = 0,
  _events_signals_ids = verify_weakmap ? new WeakMap() : null,
  _events_signals_last_id = 0;

  _lock_options(_events, 'events', { args: 'array', handlers: 'hidden', collision: 'general' });

  // Without the options object (IE9-11, Chrome < 51, Firefox < 49, Safari < 10), the third argument of
  // addEventListener() is the boolean useCapture. Only the browsers that have it read the "capture" of the probe
  var _supports_listener_options = (function () {
    if (typeof window === 'undefined') { return true; }
    if (!window || !_is_function(window.addEventListener)) { return false; }

    var supported = false, noop = function () {};
    try {
      var probe = Object.defineProperty({}, 'capture', { get: function () { supported = true; return false; } });
      window.addEventListener('_e_events_probe', noop, probe);
      window.removeEventListener('_e_events_probe', noop, probe);
    }
    catch (e) {
      supported = false;
    }
    return supported;
  }());

  _events.pause = function () { _events_on = false; };
  _events.resume = function () { _events_on = true; };

  _events.subtype('browser-dom');

  _events.subtype({
    Object: function (input) {
      return _is_function(input.addEventListener) && _is_function(input.removeEventListener) ? 'EventTarget' : false;
    }
  });

  _events.fn({
    EventTarget: {
      on: _iteration_wrapper(_on),
      off: _iteration_wrapper(_off)
    },
    // NodeList or HTMLCollection: for every node
    Nodes: {
      on: _iteration_wrapper(_on),
      off: _iteration_wrapper(_off)
    }
  });

  _events.fn({
    Window: { load: _custom_iteration_wrapper('Window', 'load') },
    Document: { ready: _custom_iteration_wrapper('Document', 'DOMContentLoaded') }
  });

  // "this" is the result object of the core, so that the calls can be chained
  function _custom_iteration_wrapper(event_from, events) {
    return function (arg) {
      _iterate_elements(_on, event_from, [arg[0]], [events].concat(Array.prototype.slice.call(arguments, 1)));
      return this;
    }
  }

  function _iteration_wrapper(iteration_fn) {
    return function (arg) {
      var types = _events.type(arg[0]), event_from = 'EventTarget';

      if (types['Node']) { event_from = 'Node'; }
      else if (types['Nodes']) { event_from = 'Nodes'; }
      else if (types['Document']) { event_from = 'Document'; }
      else if (types['Window']) { event_from = 'Window'; }

      // A copy: a live collection (children, getElementsByClassName) changes with what a callback does
      var elements = [arg[0]];
      if (event_from === 'Nodes') {
        elements = [];
        for (var i = 0; i < arg[0].length; i++) { elements.push(arg[0][i]); }
      }

      _iterate_elements(iteration_fn, event_from, elements, Array.prototype.slice.call(arguments, 1));
      return this;
    }
  }

  function _iterate_elements(iteration_fn, event_from, elements, args) {
    // Without an event name, it would be a manual trigger of every event
    if (_is_function(args[0]) || (iteration_fn === _on && _is_function(args[1]) && (args[0] === '' || _is_config(args[0])))) {
      console.warn('_events: an event name is required before the callback, e.g. .on("click", fn). Call ignored.');
      return;
    }

    // Any other value would count as omitted, and the call would run or remove every callback
    if (typeof args[0] !== 'string' && !_is_config(args[0])) {
      console.warn('_events: the event name must be a String. Call ignored:', args[0]);
      return;
    }
    if (!_is_config(args[1]) && !(iteration_fn === _on && _is_function(args[1]))) {
      console.warn('_events: the argument after the event name must be ' + (iteration_fn === _on ? 'a Function or ' : '') + 'an Object with options. Call ignored:', args[1]);
      return;
    }

    // After an event name, .on() is a manual trigger only if nothing else is given, or an Object with options: a
    // callback that is undefined or null would run the callbacks instead of registering one
    if (iteration_fn === _on && args[0] && typeof args[0] === 'string') {
      if (args.length > 1 && (_is_undefined(args[1]) || args[1] === null)) {
        console.warn('_events: the callback is ' + args[1] + '. Call ignored: to run the callbacks of the event, leave the callback out.');
        return;
      }
      if (!_is_config(args[2])) {
        var has_callback = _is_function(args[1]);
        console.warn('_events: the argument that follows the callback, or the options, must be an Object with options. ' + (has_callback ? 'It was ignored, and the callback has no options:' : 'Call ignored:'), args[2]);
        if (!has_callback) { return; }
        args = args.slice(0, 2);
      }
    }

    var have_event_names = args[0] && typeof args[0] === 'string', events_list = [null], errors = [];

    // .off('', { pause: true }): the options apply as if they were the only argument
    if (!have_event_names && !_is_object(args[0]) && args.length > 1) {
      args = args.slice(1);
    }

    if (have_event_names) {
      args[0] = args[0].replace(/^[\s,]+|[\s.,]+$/g, '');
      if (args[0].length < 2) { return; }

      events_list = args[0].split(/[,\s]+/).map(function (text) {
        var parts = text.replace(/^\.+/, '.').replace(/\.+$/, '').split(/\.+/), event = { name: parts[0].toLowerCase(), id: parts.slice(1).join('.') };

        // Only a namespace selects callbacks that are already registered: there is no event to register this one in
        if (iteration_fn === _on && _is_function(args[1]) && !event.name) {
          console.warn('_events: an event name is required before the namespace, e.g. .on("click.' + event.id + '", fn). The callback was not registered in ".' + event.id + '".');
        }
        return event;
      });
    }

    args = [have_event_names, event_from].concat(args);

    elements.forEach(function (element) {
      events_list.forEach(function (event) {
        // The name is resolved for each element, and "mode" is set later
        if (event) { args[2] = { name: _event_name(event.name, element), id: event.id }; }
        // An error in one element does not leave out the ones that follow
        try { iteration_fn.apply(element, args); }
        catch (e) { errors.push(e); }
      });
    });

    if (errors.length === 1) { throw errors[0]; }
    if (errors.length) {
      // Each message once: the same callback can fail in every element
      _error(errors.map(_error_message).filter(function (message, i, messages) { return messages.indexOf(message) === i; }).join('\n'), true,
        _is_object(errors[0]) && 'cause' in errors[0] ? errors[0].cause : errors[0]);
    }
  }

  // They start with "on" and keep it
  var _events_on_names = { online: true };

  // Native event names with uppercase letters. Handlers has a copy of this list
  var _events_case_names = Object.create(null);
  (function (names) {
    for (var i = 0; i < names.length; i++) { _events_case_names[names[i].toLowerCase()] = names[i]; }
  }([
    'DOMContentLoaded', 'DOMMouseScroll', 'MozMousePixelScroll', 'DOMActivate', 'DOMFocusIn', 'DOMFocusOut',
    'webkitTransitionEnd', 'webkitAnimationStart', 'webkitAnimationIteration', 'webkitAnimationEnd',
    'MSPointerDown', 'MSPointerUp', 'MSPointerMove', 'MSPointerOver', 'MSPointerOut', 'MSPointerCancel', 'MSGestureEnd',
    'beginEvent', 'endEvent', 'repeatEvent'
  ]));

  // "onclick" is "click", unless the event has the prefix: "online", or one whose property exists ("ononline")
  function _event_name(name, target) {
    if (name.length > 2 && name.indexOf('on') === 0 && !_events_on_names[name] && !(target && typeof target === 'object' && ('on' + name) in target)) {
      name = name.slice(2);
    }

    return _events_case_names[name] || name;
  }

  function _return_event_library(event_from, reference, mode) {
    if (!verify_weakmap) {
      try {
        if (!mode && isNaN(reference._e_events_id)) {
          reference._e_events_id = String(_events_last_id++);
          _events_library[reference._e_events_id] = Object.create(null);
        }

        return _events_library[reference._e_events_id];
      }
      catch (e) {
        _error('Can\'t set events to this ' + event_from + ': ' + _error_message(e));
      }
    }

    if (!mode && !_events_library.has(reference)) {
      _events_library.set(reference, Object.create(null));
    }

    return _events_library.get(reference);
  }

  function _on(call_mode, event_from, event, fn, data) {
    if (!_is_function(fn)) {
      return _on_event.call(this, call_mode, event_from, event, {}, (!_is_object(fn) ? {} : fn));
    }

    // Already reported
    if (!call_mode || !event.name) { return; }

    data = (!_is_object(data) ? {} : data);

    // It never adds the native listener: its entry would be left without one
    if (data.signal && data.signal.aborted) { return; }

    var _event_library = _return_event_library(event_from, this);
    if (!_event_library) { return; }

    event.mode = _event_mode(data);

    // Each mode has its native listener and its ids, in an object without prototype: "name" or "length" are valid ids
    var _event_mode_library = _event_library[event.name] ? _event_library[event.name][event.mode] : null;
    if (!_event_mode_library) {
      // Copied: a later change to the object of options does not affect the listener
      var _listener_name = event.name, _listener_mode = event.mode, _listener_once = !!data.once;
      _event_mode_library = {
        listener: function (event_data) {
          return _dispatch.call(this, event_from, { name: _listener_name, mode: _listener_mode, id: '' }, event_data, { once: _listener_once });
        },
        ids: Object.create(null),
        signal: data.signal,
        // Removes the "abort" listener of its signal
        release: null
      };

      // "once" is of the library: the browser would drop the listener even if the callbacks were paused and did not run
      var _native_options = simple_object_copy({}, data);
      delete _native_options.once;

      // Before addEventListener(): a target can register its own callback in it
      if (!_event_library[event.name]) { _event_library[event.name] = Object.create(null); }
      _event_library[event.name][event.mode] = _event_mode_library;

      try {
        // Without the options object, only "capture" reaches the browser
        this.addEventListener(event.name, _event_mode_library.listener, _supports_listener_options ? _native_options : !!data.capture);
      }
      catch (e) {
        // Without a native listener, the callbacks registered later with the same options would never run. A target of
        // the page can throw after keeping it
        _forget_mode(_event_library, event.name, event.mode);
        try { this.removeEventListener(event.name, _event_mode_library.listener, !!data.capture); }
        catch (not_added) {}
        throw e;
      }

      // The browser removes the native listener when the signal aborts: its entry goes too
      if (data.signal && _is_function(data.signal.addEventListener)) {
        var _signal = data.signal, _on_abort = _abort_listener(_weak_reference(this), event_from, event.name, event.mode);
        _signal.addEventListener('abort', _on_abort, { once: true });
        _event_mode_library.release = function () {
          if (_is_function(_signal.removeEventListener)) { _signal.removeEventListener('abort', _on_abort); }
        };
      }
    }

    var _event_ids = _event_mode_library.ids;

    if (data.overwrite === true || !_event_ids[event.id]) { _event_ids[event.id] = [fn]; }
    else { _event_ids[event.id].push(fn); }
  }

  function _forget_mode(library, name, mode) {
    var modes = library[name];
    if (!modes) { return; }
    delete modes[mode];
    for (var other_mode in modes) { return; }
    delete library[name];
  }

  // A signal can outlive the elements: its "abort" listener does not keep them in memory. It is made apart from _on(),
  // whose variables it would keep
  function _weak_reference(target) {
    return typeof WeakRef === 'function' ? new WeakRef(target) : { deref: function () { return target; } };
  }

  function _abort_listener(target_reference, event_from, name, mode) {
    return function () {
      var target = target_reference.deref(), library = target && _return_event_library(event_from, target, true), modes = library && library[name];
      if (!modes || !modes[mode]) { return; }
      // Without the options object, the browser never got the signal
      if (!_supports_listener_options) { target.removeEventListener(name, modes[mode].listener, mode.indexOf('_capture') !== -1); }
      _forget_mode(library, name, mode);
    };
  }

  // Each AbortSignal has its own mode: aborting one does not remove the callbacks registered with another
  function _signal_mode(signal) {
    if (!_events_signals_ids || !signal || typeof signal !== 'object') { return '_signal'; }

    var id = _events_signals_ids.get(signal);
    if (!id) {
      id = String(++_events_signals_last_id);
      _events_signals_ids.set(signal, id);
    }

    return '_signal' + id;
  }

  // "passive: false" is not the same as leaving it out: some listeners of window, document and body are passive by
  // default
  function _event_mode(object) {
    return ((object.once ? '_once' : '') + (object.capture ? '_capture' : '') + (object.passive ? '_passive' : (object.passive === false ? '_active' : '')) + (object.signal ? _signal_mode(object.signal) : '')) || 'default';
  }

  // Manual trigger: .on() without a callback
  function _on_event(call_mode, event_from, event, event_data, data) {
    event = !_is_object(event) ? {} : event;

    if (!call_mode) {
      data = event;
      event = {};
    }
    else {
      _change_mode(event, data);
    }

    return _dispatch.call(this, event_from, event, event_data, data);
  }

  // Runs the callbacks that match "event" (name, mode and namespace). As in the DOM, the ones registered when it
  // begins: one added meanwhile waits for the next dispatch, and the ones that a previous one removes, replaces or
  // pauses do not run
  function _dispatch(event_from, event, event_data, data) {
    if (!_events_on || !_return_event_library(event_from, this, true)) { return; }

    var queue = [], have_errors = [], first_cause;
    _event_libraries_iteration.call(this, event_from, event, function (event_id_library, id, name, mode, mode_library) {
      var live_fns = event_id_library[id];
      if (data.resume) { delete live_fns.paused; }
      if (data.resume && !data.execute) { return; }
      queue.push({ library: event_id_library, id: id, name: name, is_once: !!data.once && mode.indexOf('_once') === 0, signal: mode_library.signal, live_fns: live_fns, fns: live_fns.slice() });
    });

    // A single callback has nothing to stop
    var stop = _note_stop(queue.length > 1 || (queue.length && queue[0].fns.length > 1) ? event_data : null);

    for (var i = 0; i < queue.length && _events_on && !stop.is_called; i++) {
      var entry = queue[i];

      for (var fn = 0; fn < entry.fns.length && _events_on && !stop.is_called; fn++) {
        if (entry.library[entry.id] !== entry.live_fns || entry.live_fns.paused || (entry.signal && entry.signal.aborted)) { break; }

        // Removed just before it runs, so that it can register itself again. One that does not run waits for the next
        // event
        if (entry.is_once) {
          var live_fn = entry.live_fns.indexOf(entry.fns[fn]);
          if (live_fn === -1) { continue; }
          entry.live_fns.splice(live_fn, 1);
          if (!entry.live_fns.length) { delete entry.library[entry.id]; }
        }

        try {

          entry.fns[fn].call(this, event_data);
        }
        catch (e) {
          // What the first one that failed threw is the "cause" of the error
          if (!have_errors.length) { first_cause = e; }
          have_errors.push('Error from: ' + event_from + ': ' + entry.name + '.' + entry.id + ': ' + fn + ': ' + _error_message(e));
        }
      }
    }

    stop.end();
    if (data.once) { _event_libraries_iteration.call(this, event_from, event, null, _prune_event_name); }

    if (have_errors.length) {
      _error(have_errors.join("\n"), true, first_cause);
    }
  }

  // The callbacks of a dispatch share one listener of the browser: stopImmediatePropagation() has to stop the rest here
  function _note_stop(event_data) {
    var stop = { is_called: false, end: function () {} }, name = 'stopImmediatePropagation', native_stop, own_stop;
    function noted_stop() {
      // The page can call it for another event
      if (this === event_data) { stop.is_called = true; }
      return native_stop.apply(this, arguments);
    }
    // An event that cannot be read or changed (frozen by a callback, for example) stays as it is
    try {
      native_stop = event_data && event_data[name];
      if (!_is_function(native_stop)) { return stop; }
      own_stop = Object.getOwnPropertyDescriptor(event_data, name);
      // Not enumerable, like the one of the browser
      Object.defineProperty(event_data, name, { value: noted_stop, writable: true, enumerable: !!own_stop && own_stop.enumerable, configurable: true });
      stop.end = function () {
        try {
          // The page can have put its own one meanwhile
          if (event_data[name] !== noted_stop) { return; }
          if (own_stop) { Object.defineProperty(event_data, name, own_stop); }
          else { delete event_data[name]; }
        }
        catch (frozen) {}
      };
    }
    catch (e) {}
    return stop;
  }

  // The operation is limited to one mode if the options have any of the ones that define it
  var _mode_options = ['capture', 'once', 'passive', 'signal'];

  function _change_mode(event, data) {
    if (!_is_object(data)) { return; }
    for (var i = 0; i < _mode_options.length; i++) {
      if (verify_own_property_fn.call(data, _mode_options[i])) {
        event.mode = _event_mode(data);
        return;
      }
    }
  }

  function _off(call_mode, event_from, event, data) {
    if (!_events_on || !_return_event_library(event_from, this, true)) { return; }

    if (!call_mode) {
      data = event;
      event = {};
    }
    else {
      _change_mode(event, data);
    }

    data = (!_is_object(data) ? {} : data);

    _event_libraries_iteration.call(this, event_from, event,
      function (event_id_library, id) {
        if (data.pause) {
          event_id_library[id].paused = true;
          return;
        }
        delete event_id_library[id];
      },
      data.pause ? null : _prune_event_name
    );
  }

  // Removes the modes of an event without callbacks, with their native listeners, and then the event if it has no modes
  // left
  function _prune_event_name(library, name) {
    var has_modes_left = false;

    for (var mode in library[name]) {
      var mode_library = library[name][mode], has_callbacks = false;
      for (var id in mode_library.ids) { has_callbacks = has_callbacks || mode_library.ids[id].length > 0; }

      if (has_callbacks) {
        has_modes_left = true;
        continue;
      }
      this.removeEventListener(name, mode_library.listener, mode.indexOf('_capture') !== -1);
      if (mode_library.release) { mode_library.release(); }
      delete library[name][mode];
    }

    if (!has_modes_left) {
      delete library[name];
    }
  }

  // The registries have no prototype. "id_fn" receives each group of callbacks that matches "event", and "name_fn" each
  // event
  function _event_libraries_iteration(event_from, event, id_fn, name_fn) {
    var library = _return_event_library(event_from, this, true);

    for (var name in library) {
      if (event.name && event.name !== name) { continue; }

      for (var mode in library[name]) {
        if (event.mode && event.mode !== mode) { continue; }

        var mode_library = library[name][mode];
        for (var id in mode_library.ids) {
          if (id_fn && (!event.id || event.id === id)) { id_fn(mode_library.ids, id, name, mode, mode_library); }
        }
      }

      if (name_fn) { name_fn.call(this, library, name); }
    }
  }

  return _events;
}));
