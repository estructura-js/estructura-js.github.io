/*
Estructura / Events extension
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
	if(typeof exports === 'object' && typeof module !== 'undefined'){
		module.exports = api;
	}
	else if(typeof define === 'function' && define.amd){
		define(function () { return api; });
	}
}(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : this, function (root) {
	'use strict';

    // The core is read from the global object, which require(), AMD and ES modules do not see as a variable
    var _e = root._e;
    if(typeof _e !== 'function'){
        throw new Error('_events: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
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
            for(var option in fixed){
                if(has_own.call(fixed, option) && has_own.call(options, option) && options[option] !== fixed[option]){
                    list.push(option + ': "' + fixed[option] + '"');
                }
            }
            return list.join(', ');
        }

        function warn(text) {
            if(typeof console !== 'undefined' && console.warn){
                console.warn('_' + name + ': ' + text);
            }
        }

        restored = differences(core_config());
        if(restored){
            warn('the instance "' + name + '" already existed with other options; restored what the extension needs (' + restored + ').');
            core_config(fixed);
        }

        instance.config = function (options) {
            var ignored, rest, option;
            if(arguments.length === 0){
                return core_config();
            }
            // Anything other than a plain object goes to the core, which reports it and changes nothing
            if(Object.prototype.toString.call(options) === '[object Object]'){
                ignored = differences(options);
                rest = {};
                for(option in options){
                    if(has_own.call(options, option) && !has_own.call(fixed, option)){
                        rest[option] = options[option];
                    }
                }
                if(ignored){
                    warn('.config() cannot change what the extension needs (' + ignored + '); those options were ignored.');
                }
                options = rest;
            }
            core_config(options);
            return instance;
        };
    }

    function _error(message) {
        var e = new Error(message);
        e.name = '_events';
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

    function _is_undefined(data) {
        return typeof data === 'undefined';
    }

    function _is_array(object) {
        return _e.type(object)['Array'];
    }

	function simple_object_copy(destination_object, source_object) {
		for(var field in source_object){
			if(!verify_own_property_fn.call(source_object, field)){ continue; }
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
        if(typeof window === 'undefined'){ return true; }
        if(!window || !_is_function(window.addEventListener)){ return false; }

        var supported = false, noop = function () {};
        try {
            var probe = Object.defineProperty({}, 'capture', { get: function () { supported = true; return false; } });
            window.addEventListener('_e_events_probe', noop, probe);
            // The same argument removes the probe in both cases ("capture" false, or the object taken as true)
            window.removeEventListener('_e_events_probe', noop, probe);
        }
        catch(e){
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

            if(types['Node']){ event_from = 'Node'; }
            else if(types['Nodes']){ event_from = 'Nodes'; }
            else if(types['Document']){ event_from = 'Document'; }
            else if(types['Window']){ event_from = 'Window'; }

            _iterate_elements(iteration_fn, event_from, (event_from === 'Nodes' ? arg[0] : [arg[0]]), Array.prototype.slice.call(arguments, 1));
            return this;
        }
    }

    function _iterate_elements(iteration_fn, event_from, elements, args) {
        // A function without an event name would otherwise act as a manual trigger of every event
        if(_is_function(args[0])){
            console.warn('_events: an event name is required before the callback, e.g. .on("click", fn). Call ignored.');
            return;
        }

        var iterator = 0;
        var events_list = [];
        var have_event_names = args[0] && typeof args[0] === 'string';

        // An empty first argument ('', null or undefined) followed by a config: the config applies as if it were
        // the only argument, so .off('', { pause: true }) pauses everything instead of removing everything.
        if(!have_event_names && !_is_object(args[0]) && args.length > 1){
            if(_is_function(args[1])){ return; }
            args = args.slice(1);
        }

        if(have_event_names){
            args[0] = args[0].replace(/^[\s\,]+|[\s\.\,]+$/g, '');
            if(args[0].length < 2){ return; }

            events_list = args[0].split(/[\,\s]+/);

            for(iterator = 0; iterator < events_list.length; iterator++){
                events_list[iterator] = events_list[iterator].replace(/^\.+/g, '.').replace(/\.+$/g, '').split(/\.+/);

                events_list[iterator] = {
                    name: events_list[iterator][0] ? events_list[iterator][0].toLowerCase() : '',
                    id: events_list[iterator][1] ? events_list[iterator].slice(1).join('.') : ''
                }
            }
        }

        args = [have_event_names, event_from].concat(args);

        for(var element = 0; element < elements.length; element++){
            iterator = 0;
            do {
                if(have_event_names){
                    // A fresh event object per element: the name is resolved against each target and "mode" is set later.
                    args[2] = { name: _event_name(events_list[iterator].name, elements[element]), id: events_list[iterator].id };
                    iterator++;
                }
                iteration_fn.apply(elements[element], args);
            }
            while(iterator < events_list.length);
        }
        return this;
    }

    // Event names that really start with "on" and must keep it
    var _events_on_names = { online: true };

    // Native event names with uppercase letters (lowercased name -> real name): names are lowercased, and these
    // get their real name back. Handlers keeps a copy of this list for its delegated events.
    var _events_case_names = Object.create(null);
    (function (names) {
        for(var i = 0; i < names.length; i++){ _events_case_names[names[i].toLowerCase()] = names[i]; }
    }([
        'DOMContentLoaded', 'DOMMouseScroll', 'MozMousePixelScroll', 'DOMActivate', 'DOMFocusIn', 'DOMFocusOut',
        'webkitTransitionEnd', 'webkitAnimationStart', 'webkitAnimationIteration', 'webkitAnimationEnd',
        'MSPointerDown', 'MSPointerUp', 'MSPointerMove', 'MSPointerOver', 'MSPointerOut', 'MSPointerCancel', 'MSGestureEnd',
        'beginEvent', 'endEvent', 'repeatEvent'
    ]));

    // The "on" prefix is removed ("onclick" -> "click", "onfocusin" -> "focusin"), except for real event
    // names that start with "on": known ones ("online") or those whose handler property exists ("ononline").
    function _event_name(name, target) {
        if(name.length > 2 && name.indexOf('on') === 0 && !_events_on_names[name] && !(target && typeof target === 'object' && ('on' + name) in target)){
            name = name.slice(2);
        }

        return _events_case_names[name] || name;
    }

    function _return_event_library(event_from, reference, mode) {
        if(!verify_weakmap){
            try {
                if(!mode && isNaN(reference._e_events_id)){
                    reference._e_events_id = String(_events_last_id++);
                    _events_library[reference._e_events_id] = Object.create(null);
                }

                return _events_library[reference._e_events_id];
            }
            catch(e){
                _error('Can\'t set events to this ' + event_from + ': ' + e.message);
            }
        }

        if(!mode && !_events_library.has(reference)){
            _events_library.set(reference, Object.create(null));
        }

        return _events_library.get(reference);
    }

    function _on(call_mode, event_from, event, fn, data) {
        if(!_is_function(fn)){
            return _on_event.call(this, call_mode, event_from, event, {}, (!_is_object(fn) ? {} : fn));
        }

        if(!call_mode || !event.name){ return; }

        data = (!_is_object(data) ? {} : data);

        // An already aborted signal never adds the native listener; registering would leave a dead entry.
        if(data.signal && data.signal.aborted){ return; }

        var _event_library = _return_event_library(event_from, this);
        if(!_event_library){ return; }

        if(!_is_object(_event_library[event.name])){
            _event_library[event.name] = Object.create(null);
        }

        event.mode = _event_mode(data);

        // Each mode keeps its native listener and its namespace ids apart. Ids are stored in a prototype-less
        // object (not as properties of the listener function) so names like "name" or "length" are valid ids.
        var _event_mode_library = _event_library[event.name][event.mode];
        if(!_is_object(_event_mode_library) || !_is_function(_event_mode_library.listener)){
            // The listener keeps only the name, the mode and "once" of the registration that creates it: it does not
            // read that config again, so a later change to the object (or a "resume" in it) does not affect the mode.
            var _listener_name = event.name, _listener_mode = event.mode, _listener_once = !!data.once;
            _event_mode_library = _event_library[event.name][event.mode] = {
                listener: function (event_data) {
                    return _dispatch.call(this, event_from, { name: _listener_name, mode: _listener_mode, id: '' }, event_data, { once: _listener_once });
                },
                ids: Object.create(null)
            };

            // "once" is handled by the library (the entry is removed after its callbacks run). Passing it to the
            // browser would drop the native listener even when the callbacks were paused and did not run.
            var _native_options = simple_object_copy({}, data);
            delete _native_options.once;

            // Without support for the options object, only "capture" reaches the browser (see _supports_listener_options)
            this.addEventListener(event.name, _event_mode_library.listener, _supports_listener_options ? _native_options : !!data.capture);

            // The browser removes the native listener when the signal aborts; drop its entry too,
            // so a later registration with a new signal adds a listener again.
            if(data.signal && _is_function(data.signal.addEventListener)){
                var _signal_name = event.name, _signal_mode = event.mode, _signal_mode_library = _event_mode_library, _signal_target = this;
                data.signal.addEventListener('abort', function () {
                    var _name_library = _event_library[_signal_name];
                    if(!_name_library || _name_library[_signal_mode] !== _signal_mode_library){ return; }
                    // Without the options object the browser never got the signal, so the library removes the listener
                    if(!_supports_listener_options){
                        _signal_target.removeEventListener(_signal_name, _signal_mode_library.listener, _signal_mode.indexOf('_capture') !== -1);
                    }
                    delete _name_library[_signal_mode];
                    for(var _mode in _name_library){ return; }
                    delete _event_library[_signal_name];
                }, { once: true });
            }
        }

        var _event_ids = _event_mode_library.ids;

        if(!_is_object(_event_ids[event.id]) || _is_undefined(_event_ids[event.id].length)){
           _event_ids[event.id] = [];
        }

        if(data.overwrite === true){ _event_ids[event.id] = [fn]; }
        else { _event_ids[event.id].push(fn); }
    }

    // Each AbortSignal gets its own mode (and native listener), so aborting one signal does not
    // remove the callbacks registered with another signal for the same event.
    function _signal_mode(signal) {
        if(!_events_signals_ids || !signal || typeof signal !== 'object'){ return '_signal'; }

        var id = _events_signals_ids.get(signal);
        if(!id){
            id = String(++_events_signals_last_id);
            _events_signals_ids.set(signal, id);
        }

        return '_signal' + id;
    }

    function _event_mode(object) {
        return ((object.once ? '_once' : '') + (object.capture ? '_capture' : '') + (object.passive ? '_passive' : '') + (object.signal ? _signal_mode(object.signal) : '')) || 'default';
    }

    // Manual trigger: .on() without a callback
    function _on_event(call_mode, event_from, event, event_data, data) {
        event = !_is_object(event) ? {} : event;

        if(!call_mode){
            data = event;
            event = {};
        }
        else {
            _change_mode(event, data);
        }

        return _dispatch.call(this, event_from, event, event_data, data);
    }

    // Runs the callbacks that match "event" (name, mode and namespace). Used by the native listeners and by
    // manual triggers. Each namespace runs a copy of its callbacks, as the DOM does with its listeners: a callback
    // added during the dispatch waits for the next one, and the dispatch of a namespace stops when a previous
    // callback removes, replaces or pauses it.
    function _dispatch(event_from, event, event_data, data) {
        if(!_events_on || !_return_event_library(event_from, this, true)){ return; }

        var have_errors = [];
        _event_libraries_iteration.call(this, event_from, event, function (event_id_library, id, name, mode) {
            if(event_id_library[id].paused && !data.resume){ return; }

            if(data.resume){
                delete event_id_library[id].paused;
                if(!data.execute){ return; }
            }

            var
            live_fns = event_id_library[id],
            current_fns = live_fns.slice(),
            is_once = !!data.once && mode.indexOf('_once') === 0;

            // A "once" registration is removed before its callbacks run, so they can register it again.
            if(is_once){ delete event_id_library[id]; }

            for(var fn = 0; fn < current_fns.length; fn++){
                if(!is_once && (event_id_library[id] !== live_fns || (live_fns.paused && !data.resume))){ break; }

                try {
                    if(!_is_function(current_fns[fn])){ _error('Not a function, internal unexpected change.'); }
                    current_fns[fn].call(this, event_data);
                }
                catch(e) {
                    have_errors.push('Error from: ' + event_from + ': ' + name + '.' + id + ': ' + fn + ': ' + e.message);
                }
            }
        }, null, data.once ? _prune_event_name : null);

        if(have_errors.length){
            _error(have_errors.join("\n"));
        }
    }

    function _change_mode(event, data) {
        var has_explicit_data = !!data;
        if(has_explicit_data){
            var have_mode = false;

            if(typeof data !== 'string'){
                for(var key in data){
                    if(!verify_own_property_fn.call(data, key) || key === 'pause' || key === 'resume' || key === 'overwrite' || key === 'execute'){
                        continue;
                    }
                    have_mode = true;
                    break;
                }
            }

            if(have_mode){
                event.mode = _event_mode(data);
            }
        }
    }

    function _off(call_mode, event_from, event, data) {
        if(!_events_on || !_return_event_library(event_from, this, true)){ return; }

        if(!call_mode){
            data = event;
            event = {};
        }
        else {
            _change_mode(event, data);
        }

        data = (!_is_object(data) ? {} : data);

        _event_libraries_iteration.call(this, event_from, event,
            function (event_id_library, id) {
                if(data.pause){
                    event_id_library[id].paused = true;
                    return;
                }
                delete event_id_library[id];
            },
            null,
            data.pause ? null : _prune_event_name
        );
    }

    // Removes the modes of an event that have no callbacks left, with their native listeners, and then the event
    // itself if it has no modes left. Used by .off() and after a "once" dispatch.
    function _prune_event_name(event_name_library, name) {
        var has_modes_left = false;

        for(var mode in event_name_library[name]){
            var mode_library = event_name_library[name][mode];
            var has_ids_left = false;

            for(var key in mode_library.ids){
                if(verify_own_property_fn.call(mode_library.ids, key) && _is_array(mode_library.ids[key]) && mode_library.ids[key].length > 0){
                    has_ids_left = true;
                    break;
                }
            }

            if(!has_ids_left){
                this.removeEventListener(name, mode_library.listener, mode.indexOf('_capture') !== -1);
                delete event_name_library[name][mode];
            }
            else {
                has_modes_left = true;
            }
        }

        if(!has_modes_left){
            delete event_name_library[name];
        }
    }

    function _event_libraries_iteration(event_from, event, event_id_fn, event_mode_fn, event_name_fn) {
        var _event_library = _return_event_library(event_from, this, true);
        for(var registered_event_name in _event_library){
            if(!verify_own_property_fn.call(_event_library, registered_event_name) || (event.name && event.name !== registered_event_name)){ continue; }

            for(var registered_event_mode in _event_library[registered_event_name]){
                if(!verify_own_property_fn.call(_event_library[registered_event_name], registered_event_mode) || (event.mode && event.mode !== registered_event_mode)){ continue; }

                var registered_event_ids = _event_library[registered_event_name][registered_event_mode].ids;

                for(var registered_event_id in registered_event_ids){
                    if(!verify_own_property_fn.call(registered_event_ids, registered_event_id) || (event.id && event.id !== registered_event_id)){ continue; }

                    event_id_fn.call(this, registered_event_ids, registered_event_id, registered_event_name, registered_event_mode);
                }

                if(event_mode_fn){ event_mode_fn.call(this, _event_library[registered_event_name], registered_event_mode); }
            }

            if(event_name_fn){ event_name_fn.call(this, _event_library, registered_event_name); }
        }
    }

    return _events;
}));
