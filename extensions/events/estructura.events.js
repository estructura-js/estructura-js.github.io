/*!
Estructura / Events extension v1.24.2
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
  // The global is created in every environment (Handlers reads it from there); require() and AMD also get it.
  // "root" is looked up by name first (see the call below): "this" is undefined in an ES module or a strict function.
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

  // The core is read from the global object, which require(), AMD and ES modules do not see as a variable
  var _e = root._e;
  if (typeof _e !== 'function') {
    throw new Error('_events: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
  }

  // Loaded again with the same core (a repeated <script>, two bundles that share it): the first load stays as it is.
  // This one would give the same instance another internal state, without what is already registered in the first.
  if (_e.instance('events').config.locked) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_events: this extension was already loaded. The second load was ignored.');
    }
    return _e.instance('events');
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

  // "cause" is what a callback threw. It is set as a property, as any value can be thrown (also undefined) and
  // new Error(message, { cause }) is not available everywhere.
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

  // Any value can be thrown, also null and objects that have no text or that fail when they are read (a revoked
  // Proxy): this function never throws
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

  function _is_array(object) {
    return Array.isArray(object);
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

  // Browsers without the options object of addEventListener (IE9-11, Chrome < 51, Firefox < 49, Safari < 10) read
  // the third argument as the boolean useCapture: an object would register every listener in the capture phase,
  // and removeEventListener with false would not find it. Detected once with an object whose "capture" getter
  // only those that support it read; without a window (Node) the object is passed, as before.
  var _supports_listener_options = (function () {
    if (typeof window === 'undefined') { return true; }
    if (!window || !_is_function(window.addEventListener)) { return false; }

    var supported = false, noop = function () {};
    try {
      var probe = Object.defineProperty({}, 'capture', { get: function () { supported = true; return false; } });
      window.addEventListener('_e_events_probe', noop, probe);
      // The same argument removes the probe in both cases ("capture" false, or the object taken as true)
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
    // NodeList / HTMLCollection: each method is applied to every node of the list
    Nodes: {
      on: _iteration_wrapper(_on),
      off: _iteration_wrapper(_off)
    }
  });

  _events.fn({
    Window: { load: _custom_iteration_wrapper('Window', 'load') },
    Document: { ready: _custom_iteration_wrapper('Document', 'DOMContentLoaded') }
  });

  // Wrappers return the dispatcher's result object ("this") so calls can be chained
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

      // A live collection (getElementsByClassName, children...) changes with what a callback does, so it is copied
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
    // A function without an event name would otherwise act as a manual trigger of every event, or be lost without
    // notice when what goes before it is empty (a variable without a value) or the options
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

    // After an event name, .on() is a manual trigger only if nothing else is given or if an Object with options
    // follows: a callback that is undefined or null (a variable without a value) would run the callbacks of the
    // event instead of registering one. After a callback, what is not an Object with options (the boolean of
    // addEventListener) is reported, and the callback is registered without it.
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

    var iterator = 0;
    var events_list = [];
    var have_event_names = args[0] && typeof args[0] === 'string';

    // An empty first argument ('', null or undefined) followed by a config: the config applies as if it were
    // the only argument, so .off('', { pause: true }) pauses everything instead of removing everything.
    if (!have_event_names && !_is_object(args[0]) && args.length > 1) {
      args = args.slice(1);
    }

    if (have_event_names) {
      args[0] = args[0].replace(/^[\s\,]+|[\s\.\,]+$/g, '');
      if (args[0].length < 2) { return; }

      events_list = args[0].split(/[\,\s]+/);

      for (iterator = 0; iterator < events_list.length; iterator++) {
        events_list[iterator] = events_list[iterator].replace(/^\.+/g, '.').replace(/\.+$/g, '').split(/\.+/);

        events_list[iterator] = {
          name: events_list[iterator][0] ? events_list[iterator][0].toLowerCase() : '',
          id: events_list[iterator][1] ? events_list[iterator].slice(1).join('.') : ''
        }

        // Only a namespace selects callbacks that are already registered: there is no event to register this one in
        if (iteration_fn === _on && _is_function(args[1]) && !events_list[iterator].name) {
          console.warn('_events: an event name is required before the namespace, e.g. .on("click.' + events_list[iterator].id + '", fn). The callback was not registered in ".' + events_list[iterator].id + '".');
        }
      }
    }

    args = [have_event_names, event_from].concat(args);

    var errors = [];
    for (var element = 0; element < elements.length; element++) {
      iterator = 0;
      do {
        if (have_event_names) {
          // A fresh event object per element: the name is resolved against each target and "mode" is set later.
          args[2] = { name: _event_name(events_list[iterator].name, elements[element]), id: events_list[iterator].id };
          iterator++;
        }
        // An error in one element does not leave out the ones that follow
        try { iteration_fn.apply(elements[element], args); }
        catch (e) { errors.push(e); }
      }
      while (iterator < events_list.length);
    }

    if (errors.length === 1) { throw errors[0]; }
    if (errors.length) {
      // Each message once: the same callback can fail in every element
      _error(errors.map(_error_message).filter(function (message, i, messages) { return messages.indexOf(message) === i; }).join('\n'), true,
        _is_object(errors[0]) && 'cause' in errors[0] ? errors[0].cause : errors[0]);
    }
    return this;
  }

  // Event names that really start with "on" and must keep it
  var _events_on_names = { online: true };

  // Native event names with uppercase letters (lowercased name -> real name): names are lowercased, and these
  // get their real name back. Handlers keeps a copy of this list for its delegated events.
  var _events_case_names = Object.create(null);
  (function (names) {
    for (var i = 0; i < names.length; i++) { _events_case_names[names[i].toLowerCase()] = names[i]; }
  }([
    'DOMContentLoaded', 'DOMMouseScroll', 'MozMousePixelScroll', 'DOMActivate', 'DOMFocusIn', 'DOMFocusOut',
    'webkitTransitionEnd', 'webkitAnimationStart', 'webkitAnimationIteration', 'webkitAnimationEnd',
    'MSPointerDown', 'MSPointerUp', 'MSPointerMove', 'MSPointerOver', 'MSPointerOut', 'MSPointerCancel', 'MSGestureEnd',
    'beginEvent', 'endEvent', 'repeatEvent'
  ]));

  // The "on" prefix is removed ("onclick" -> "click", "onfocusin" -> "focusin"), except for real event
  // names that start with "on": known ones ("online") or those whose handler property exists ("ononline").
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

    // Already reported (see _iterate_elements)
    if (!call_mode || !event.name) { return; }

    data = (!_is_object(data) ? {} : data);

    // An already aborted signal never adds the native listener; registering would leave a dead entry.
    if (data.signal && data.signal.aborted) { return; }

    var _event_library = _return_event_library(event_from, this);
    if (!_event_library) { return; }

    event.mode = _event_mode(data);

    // Each mode keeps its native listener and its namespace ids apart. Ids are stored in a prototype-less
    // object (not as properties of the listener function) so names like "name" or "length" are valid ids.
    var _event_mode_library = _is_object(_event_library[event.name]) ? _event_library[event.name][event.mode] : null;
    if (!_is_object(_event_mode_library) || !_is_function(_event_mode_library.listener)) {
      // The listener keeps only the name, the mode and "once" of the registration that creates it: it does not
      // read that config again, so a later change to the object (or a "resume" in it) does not affect the mode.
      var _listener_name = event.name, _listener_mode = event.mode, _listener_once = !!data.once;
      _event_mode_library = {
        listener: function (event_data) {
          return _dispatch.call(this, event_from, { name: _listener_name, mode: _listener_mode, id: '' }, event_data, { once: _listener_once });
        },
        ids: Object.create(null),
        signal: data.signal,
        // Removes the "abort" listener of its signal, if any
        release: null
      };

      // "once" is handled by the library (the entry is removed after its callbacks run). Passing it to the
      // browser would drop the native listener even when the callbacks were paused and did not run.
      var _native_options = simple_object_copy({}, data);
      delete _native_options.once;

      // Noted before: a target can register its own callback, with this library too, when it gets its first listener
      if (!_is_object(_event_library[event.name])) { _event_library[event.name] = Object.create(null); }
      _event_library[event.name][event.mode] = _event_mode_library;

      try {
        // Without support for the options object, only "capture" reaches the browser (see _supports_listener_options)
        this.addEventListener(event.name, _event_mode_library.listener, _supports_listener_options ? _native_options : !!data.capture);
      }
      catch (e) {
        // The browser does not accept the options ("signal: null"): without a native listener, the callbacks that are
        // registered later with the same ones would never run. A target of the page can throw after keeping it.
        _forget_mode(_event_library, event.name, event.mode);
        try { this.removeEventListener(event.name, _event_mode_library.listener, !!data.capture); }
        catch (not_added) {}
        throw e;
      }

      // The browser removes the native listener when the signal aborts; drop its entry too,
      // so a later registration with a new signal adds a listener again.
      if (data.signal && _is_function(data.signal.addEventListener)) {
        var _signal = data.signal, _on_abort = _abort_listener(_weak_reference(this), event_from, event.name, event.mode);
        _signal.addEventListener('abort', _on_abort, { once: true });
        _event_mode_library.release = function () {
          if (_is_function(_signal.removeEventListener)) { _signal.removeEventListener('abort', _on_abort); }
        };
      }
    }

    var _event_ids = _event_mode_library.ids;

    if (!_is_object(_event_ids[event.id]) || _is_undefined(_event_ids[event.id].length)) {
      _event_ids[event.id] = [];
    }

    if (data.overwrite === true) { _event_ids[event.id] = [fn]; }
    else { _event_ids[event.id].push(fn); }
  }

  function _forget_mode(library, name, mode) {
    var modes = library[name];
    if (!modes) { return; }
    delete modes[mode];
    for (var other_mode in modes) { return; }
    delete library[name];
  }

  // A signal can outlive the elements (one for the whole page), so its "abort" listener does not keep them in memory.
  // It is made apart from _on(), whose variables it would keep. Without WeakRef they stay until .off() or the abort.
  function _weak_reference(target) {
    return typeof WeakRef === 'function' ? new WeakRef(target) : { deref: function () { return target; } };
  }

  function _abort_listener(target_reference, event_from, name, mode) {
    return function () {
      var target = target_reference.deref(), library = target && _return_event_library(event_from, target, true), modes = library && library[name];
      if (!modes || !modes[mode]) { return; }
      // Without the options object the browser never got the signal, so the library removes the listener
      if (!_supports_listener_options) { target.removeEventListener(name, modes[mode].listener, mode.indexOf('_capture') !== -1); }
      _forget_mode(library, name, mode);
    };
  }

  // Each AbortSignal gets its own mode (and native listener), so aborting one signal does not
  // remove the callbacks registered with another signal for the same event.
  function _signal_mode(signal) {
    if (!_events_signals_ids || !signal || typeof signal !== 'object') { return '_signal'; }

    var id = _events_signals_ids.get(signal);
    if (!id) {
      id = String(++_events_signals_last_id);
      _events_signals_ids.set(signal, id);
    }

    return '_signal' + id;
  }

  // "passive: false" is not the same as leaving it out: browsers make some listeners of window, document and body
  // (wheel, touchstart, touchmove) passive by default.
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

  // Runs the callbacks that match "event" (name, mode and namespace). Used by the native listeners and by manual
  // triggers. Those that are registered when it begins run, as the DOM does with its listeners: one that is added during
  // the dispatch waits for the next one, and the ones that a previous callback removes (also with its signal), replaces
  // or pauses do not run.
  function _dispatch(event_from, event, event_data, data) {
    if (!_events_on || !_return_event_library(event_from, this, true)) { return; }

    var queue = [], have_errors = [], first_cause;
    _event_libraries_iteration.call(this, event_from, event, function (event_id_library, id, name, mode, mode_library) {
      var live_fns = event_id_library[id];
      if (data.resume) { delete live_fns.paused; }
      if (data.resume && !data.execute) { return; }
      queue.push({ library: event_id_library, id: id, name: name, is_once: !!data.once && mode.indexOf('_once') === 0, signal: mode_library.signal, live_fns: live_fns, fns: live_fns.slice() });
    });

    // With a single callback there is nothing to stop
    var stop = _note_stop(queue.length > 1 || (queue.length && queue[0].fns.length > 1) ? event_data : null);

    for (var i = 0; i < queue.length && _events_on && !stop.is_called; i++) {
      var entry = queue[i];

      for (var fn = 0; fn < entry.fns.length && _events_on && !stop.is_called; fn++) {
        if (entry.library[entry.id] !== entry.live_fns || entry.live_fns.paused || (entry.signal && entry.signal.aborted)) { break; }

        // A "once" callback is removed just before it runs, so it can register itself again. One that does not get to
        // run waits for the next event, and one that has run in a dispatch started by another callback is not here.
        if (entry.is_once) {
          var live_fn = entry.live_fns.indexOf(entry.fns[fn]);
          if (live_fn === -1) { continue; }
          entry.live_fns.splice(live_fn, 1);
          if (!entry.live_fns.length) { delete entry.library[entry.id]; }
        }

        try {
          if (!_is_function(entry.fns[fn])) { _error('Not a function, internal unexpected change.'); }
          entry.fns[fn].call(this, event_data);
        }
        catch (e) {
          // What the first callback that failed threw is the "cause" of the error thrown at the end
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

  // stopImmediatePropagation() stops the other listeners of the browser, and the callbacks of a dispatch share one: the
  // call is noted while it lasts, since the event does not tell whether it was made. The {} of a manual trigger has none.
  function _note_stop(event_data) {
    var stop = { is_called: false, end: function () {} }, name = 'stopImmediatePropagation', native_stop, own_stop;
    function noted_stop() {
      // The page can call it for another event
      if (this === event_data) { stop.is_called = true; }
      return native_stop.apply(this, arguments);
    }
    // An event that cannot be read or changed (of a target that is not of the browser, or that a callback has frozen)
    // stays as it is
    try {
      native_stop = event_data && event_data[name];
      if (!_is_function(native_stop)) { return stop; }
      own_stop = Object.getOwnPropertyDescriptor(event_data, name);
      // Not enumerable, like the one of the browser: a copy of the event does not include it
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

  // Limits the operation to one mode if the options include any of the ones that define it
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

  // Removes the modes of an event that have no callbacks left, with their native listeners, and then the event
  // itself if it has no modes left. Used by .off() and after a "once" dispatch.
  function _prune_event_name(event_name_library, name) {
    var has_modes_left = false;

    for (var mode in event_name_library[name]) {
      var mode_library = event_name_library[name][mode];
      var has_ids_left = false;

      for (var key in mode_library.ids) {
        if (verify_own_property_fn.call(mode_library.ids, key) && _is_array(mode_library.ids[key]) && mode_library.ids[key].length > 0) {
          has_ids_left = true;
          break;
        }
      }

      if (!has_ids_left) {
        this.removeEventListener(name, mode_library.listener, mode.indexOf('_capture') !== -1);
        if (mode_library.release) { mode_library.release(); }
        delete event_name_library[name][mode];
      }
      else {
        has_modes_left = true;
      }
    }

    if (!has_modes_left) {
      delete event_name_library[name];
    }
  }

  function _event_libraries_iteration(event_from, event, event_id_fn, event_name_fn) {
    var _event_library = _return_event_library(event_from, this, true);
    for (var registered_event_name in _event_library) {
      if (!verify_own_property_fn.call(_event_library, registered_event_name) || (event.name && event.name !== registered_event_name)) { continue; }

      for (var registered_event_mode in _event_library[registered_event_name]) {
        if (!verify_own_property_fn.call(_event_library[registered_event_name], registered_event_mode) || (event.mode && event.mode !== registered_event_mode)) { continue; }

        var registered_event_ids = _event_library[registered_event_name][registered_event_mode].ids;

        for (var registered_event_id in registered_event_ids) {
          if (!verify_own_property_fn.call(registered_event_ids, registered_event_id) || (event.id && event.id !== registered_event_id)) { continue; }

          if (event_id_fn) { event_id_fn.call(this, registered_event_ids, registered_event_id, registered_event_name, registered_event_mode, _event_library[registered_event_name][registered_event_mode]); }
        }
      }

      if (event_name_fn) { event_name_fn.call(this, _event_library, registered_event_name); }
    }
  }

  return _events;
}));
