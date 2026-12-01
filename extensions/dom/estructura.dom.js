/*
Estructura / DOM extension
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
	root._dom = api;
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
        throw new Error('_dom: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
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

    var _dom = _e.instance('dom');
    _lock_options(_dom, 'dom', { args: 'array', handlers: 'hidden', collision: 'general' });
    _dom.subtype('browser-dom');

    // The core "browser-dom" map lists element constructors by name; any other element
    // (<time>, <data>, SVG children such as <path>, custom elements...) is also treated as a "Node".
    _dom.subtype({
        'Object': function (input) {
            return input && input.nodeType === 1 && typeof input.tagName === 'string' ? 'Node' : false;
        }
    });

    _dom.subtype({
        'String': {
            'DOMQuery': function (input) {
                return input.length > 1 && input[0] === '>';
            }
        }
    });

    _dom.fn({
        'DOMQuery': {
            each: function (DOMQuery, fn) {
                _fn_each.call(this, DOMQuery, fn);
                return this;
            },
            get: function (DOMQuery, property) {
                return _fn_get.call(this, DOMQuery, property);
            },
            set: _domquery_node_nodes_set_factory('DOMQuery'),
            style: _domquery_node_nodes_set_factory('DOMQuery', 'style'),
            data: _domquery_node_nodes_set_factory('DOMQuery', 'dataset')
        },

        'Node': {
            each: function (Node, fn) {
                _fn_each.call(this, null, fn, [Node[0]]);
                return this;
            },
            get: function (Node, property) {
                return _fn_get.call(this, null, property, [Node[0]]);
            },
            set: _domquery_node_nodes_set_factory('Node'),
            style: _domquery_node_nodes_set_factory('Node', 'style'),
            data: _domquery_node_nodes_set_factory('Node', 'dataset')
        },

        'Nodes': {
            each: function (Nodes, fn) {
                _fn_each.call(this, null, fn, Nodes[0]);
                return this;
            },
            get: function (Nodes, property) {
                return _fn_get.call(this, null, property, Nodes[0]);
            },
            set: _domquery_node_nodes_set_factory('Nodes'),
            style: _domquery_node_nodes_set_factory('Nodes', 'style'),
            data: _domquery_node_nodes_set_factory('Nodes', 'dataset')
        }
    });

    function _domquery_node_nodes_set_factory(type, property_prefix) {
        var is_domquery = type === 'DOMQuery';
        return function (reference, property) {
            var have_value = typeof arguments[2] !== 'undefined';
            var args = [
                (!is_domquery ? null : reference),
                (!property_prefix ? '' : property_prefix + '.') + property,
                (is_domquery ? null : (type === 'Node' ? [reference[0]] : reference[0]))
            ];
            if(!have_value){ return _fn_get.apply(this, args); }
            args.push(arguments[2]);
            _fn_set.apply(this, args);
            return this;
        }
    }

    function _fn_set(DOMQuery, property, array, value) {
        _fn_set_get_wrapper(DOMQuery, property, array, function (element, clean_property) {
            _access_sub_object(element, clean_property, value, true);
        });
    }

    function _property_function(property) {
        property = property.split('.');
        if(!property[0]){ return; }
        if(_property_transform[property[0]]){ property = _property_transform[property[0]](property); }
        return {
            keys: property,
            get_fn: _get_functions[property[0]],
            set_fn: _set_functions[property[0]]
        }
    };

    var _property_transform = {
        style: _camel_case_one_level_properties('style', _clean_style),
        dataset: _camel_case_one_level_properties('dataset', _clean_dataset)
    };

    var _get_functions = {
        style: function (property, value, previousValue, object) {
            if(this.nodeType === 1 && previousValue === ''){
                // Old Gecko versions return null for elements inside a hidden <iframe>
                var computed = window.getComputedStyle(this);
                return computed ? computed[property] : previousValue;
            }
            return previousValue;
        },
    };

    var _set_functions = {
    };

    function _to_camel_case(property) {
        return property.replace(/-([a-z])/g, function (found, first_letter) { return first_letter.toUpperCase(); });
    }

    // Same rule as HTMLElement.dataset (DOMStringMap): only the "data-" prefix is removed, and every dash
    // followed by a lowercase letter becomes that letter in uppercase ("data-a--b" is dataset["a-B"]).
    function _clean_dataset(property) {
        return property.replace(/^data\-/, '');
    }

    // CSS names in kebab-case do not depend on case, and the leading dash of a vendor prefix is kept,
    // so "-moz-orient" becomes "MozOrient" and "-webkit-line-clamp" "WebkitLineClamp"
    // (Internet Explorer names "-ms-" properties with a lowercase prefix: "msTransform").
    function _clean_style(property) {
        if(property.indexOf('-') === -1){ return property; }
        return property.toLowerCase().replace(/\-+/g, '-').replace(/\-+$/, '').replace(/^\-ms\-/, 'ms-');
    }

    function _clean_property(property) {
        if(typeof property !== 'string'){ return; }
        return property.replace(/\s+/g, '').replace(/^\.+|\.+$/g, '');
    }

    function _camel_case_one_level_properties(name, clean_fn) {
        return function (property_parts) {
            if(property_parts.length > 2){
                var error = new Error('"' + property_parts.slice(1).join('.') + '"');
                error.name = 'unknown "' + name + '" property';
                throw error;
            }

            if(property_parts.length < 2){
                var error = new Error('a property name is required (e.g. "' + name + '.color")');
                error.name = '"' + name + '" property';
                throw error;
            }

            var original_property = property_parts[1];
            property_parts[1] = clean_fn(property_parts[1]);
            if(!property_parts[1]){
                var error = new Error('resulting an empty string');
                error.name = '"' + original_property + '" property';
                throw error;
            }

            property_parts[1] = _to_camel_case(property_parts[1]);
            return property_parts;
        }
    }

    function _fn_get(DOMQuery, property, array) {
        var results = [];
        _fn_set_get_wrapper(DOMQuery, property, array, function (element, clean_property) {
            results.push(_access_sub_object(element, clean_property, null, false));
        });
        return results;
    }

    function _fn_set_get_wrapper(DOMQuery, property, array, callback) {
        var original_property = property;
        if(!(property = _clean_property(property))){
            var error = new Error('resulting an empty string');
            error.name = '"' + original_property + '" property';
            throw error;
        }

        property = _property_function(property);
        if(!property || typeof property !== 'object' || !_e.type(property.keys)['Array']){
            var error = new Error('returns "' + _e.type(property).join(', ') + '" without array keys');
            error.name = 'can\'t access to object properties';
            throw error;
        }

        try {
            var found = array || document.querySelectorAll(DOMQuery[0].slice(1)), item = 0;
            while(item < found.length){ callback(found[item++], property); }
        }
        catch(e){
            var error = new Error(e.message);
            error.name = '"' + property.keys.join('.') + '"';
            error.message = error.message.replace(/querySelectorAll/g, 'DOMQuery');
            throw error;
        }
    }

    function _access_sub_object(object, property, value, is_set) {
        var current = object;
        var keys = property.keys;
        var set_fn = property.set_fn;
        var get_fn = property.get_fn;

        for(var i = 0; i < keys.length - 1; i++){
            if(typeof keys[i] !== 'string' || !current[keys[i]]){ return; }
            current = current[keys[i]];
        }

        var last_key = keys[keys.length - 1];
        if(is_set && !_unsanitized_prefixes[keys[0]] && typeof _dom.sanitize === 'function'){
            // "target" is the object that receives the value and "path" the full route, so nested
            // writes ("href.baseVal", "attributes.href.value") can be checked by what they really change.
            var sanitized = _dom.sanitize(value, { type: 'property', name: last_key, element: object, target: current, path: keys.slice() });
            // A blocked URL becomes "", and writing "" to a location reloads the page: leave it untouched.
            if(sanitized === '' && value !== null && value !== undefined && String(value) !== '' && _is_location_target(current, last_key)){ return; }
            value = sanitized;
        }

        var args = [last_key, value, current[last_key], current];
        if(!is_set){ return !get_fn ? current[last_key] : get_fn.apply(object, args); }
        current[!set_fn ? last_key : (set_fn.key ? set_fn.key.apply(object, args) : set_fn.apply(object, args))] = !set_fn ? value : (set_fn.value ? set_fn.value.apply(object, args) : set_fn.apply(object, args));
    }

    function _fn_each(DOMQuery, fn, array) {
        if(typeof fn !== 'function'){ return; }
        try {
            var found = array || document.querySelectorAll(DOMQuery[0].slice(1)), item = 0;
            while(item < found.length){
                fn(found[item], item++);
            }
        }
        catch(e){
            var error = new Error(e.message);
            error.name = 'iteration';
            error.message = error.message.replace(/querySelectorAll/g, 'DOMQuery');
            throw error;
        }
    }

    var
    _unsanitized_prefixes = { style: true, dataset: true },
    _url_properties = { href: true, src: true, action: true, formaction: true, 'xlink:href': true, poster: true, cite: true, background: true, location: true },
    _data_url_properties = { src: true, poster: true },
    // These elements load their URL as a full document (an SVG image runs its scripts there): no "data:" URL is safe.
    _frame_tags = { iframe: true, frame: true, embed: true, object: true };

    // A Location object, or a "location" property (window.location, document.location)
    function _is_location_target(object, key) {
        return key === 'location' || (!!object && typeof object.assign === 'function' && typeof object.reload === 'function' && typeof object.replace === 'function');
    }

    function _sanitize(value, ctx) {
        if(value === null || value === undefined || !ctx || typeof ctx.name !== 'string'){ return value; }

        var
        name = ctx.name.toLowerCase(),
        target = ctx.target || ctx.element,
        path = ctx.path;

        // Nested paths write the URL through another object: check the attribute they really change.
        if(path && path.length > 1){
            // SVG links: "href.baseVal" (SVGAnimatedString)
            if(name === 'baseval'){ name = String(path[path.length - 2]).toLowerCase(); }
            // "attributes.href.value" (Attr)
            else if(name === 'value' && target && target.nodeType === 2 && typeof target.name === 'string'){
                name = target.name.toLowerCase();
                target = target.ownerElement || ctx.element;
            }
        }

        var tag = target && typeof target.tagName === 'string' ? target.tagName.toLowerCase() : '';
        // "data" is a URL only in <object>; elsewhere it is plain text (Text.data, custom attributes).
        if(!_url_properties[name] && !(name === 'data' && tag === 'object')){ return value; }

        // Browsers ignore spaces and control characters inside the scheme ("java\tscript:").
        var url = String(value).replace(/[\x00-\x20\x7f-\x9f]+/g, '').toLowerCase();
        var media_data_url = _data_url_properties[name] && !_frame_tags[tag] && /^data:(image|video|audio)\//.test(url);
        if(/^(javascript|vbscript):/.test(url) || (/^data:/.test(url) && !media_data_url)){
            console.warn('Estructura DOM: unsafe URL blocked in "' + ctx.name + '".', ctx.element);
            return '';
        }
        return value;
    }

    _dom.sanitize = _sanitize;

    return _dom;
}));
