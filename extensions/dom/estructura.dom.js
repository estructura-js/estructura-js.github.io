/*!
Estructura / DOM extension v1.24.2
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
  root._dom = api;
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
    throw new Error('_dom: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
  }

  // Loaded again with the same core (a repeated <script>, two bundles that share it): the first load stays as it is.
  // This one would give the same instance another internal state, without what is already registered in the first.
  if (_e.instance('dom').config.locked) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_dom: this extension was already loaded. The second load was ignored.');
    }
    return _e.instance('dom');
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

  var _dom = _e.instance('dom');
  _lock_options(_dom, 'dom', { args: 'array', handlers: 'hidden', collision: 'general' });
  _dom.subtype('browser-dom');

  // The core "browser-dom" map lists element constructors by name; any other element
  // (SVG children such as <path>, the newest elements of the browsers...) is also treated as a "Node".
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
      // Before the prefix turns any value into text
      if (typeof property !== 'string') { throw _property_error(property); }

      var have_value = typeof arguments[2] !== 'undefined';
      var args = [
        (!is_domquery ? null : reference),
        (!property_prefix ? '' : property_prefix + '.') + property,
        (is_domquery ? null : (type === 'Node' ? [reference[0]] : reference[0]))
      ];
      if (!have_value) { return _fn_get.apply(this, args); }
      args.push(arguments[2]);
      _fn_set.apply(this, args);
      return this;
    }
  }

  function _fn_set(DOMQuery, property, array, value) {
    _fn_set_get_wrapper(DOMQuery, property, array, function (element, keys) {
      _access_sub_object(element, keys, value, true);
    }, true);
  }

  // Table looked up by property names that come from outside: without prototype, "constructor" is not in it
  function _lookup(entries) {
    var table = Object.create(null);
    for (var key in entries) { table[key] = entries[key]; }
    return table;
  }

  // The text of any value, also of the objects that have none or that fail when they are read (a revoked Proxy):
  // it never throws
  function _text(value, unknown) {
    try { return String(value); }
    catch (no_text) {
      try { return Object.prototype.toString.call(value); }
      catch (no_type) { return unknown; }
    }
  }

  function _property_error(property) {
    var error = new Error('resulting an empty string');
    error.name = '"' + _text(property, '[unknown]') + '" property';
    return error;
  }

  // What is written must not go through the objects that all the others share: "__proto__" in any part of the path,
  // or "constructor" or "prototype" before the last one, would change Object.prototype or the prototype of a class.
  function _check_written_path(keys) {
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] === '__proto__' || (i < keys.length - 1 && (keys[i] === 'constructor' || keys[i] === 'prototype'))) {
        var error = new Error('"' + keys[i] + '" is not allowed there in a path that is written');
        error.name = '"' + keys.join('.') + '" property';
        throw error;
      }
    }
  }

  var _property_transform = _lookup({
    style: _camel_case_one_level_properties('style', _clean_style),
    dataset: _camel_case_one_level_properties('dataset', _clean_dataset)
  });

  // An empty inline style is read from the computed one
  function _read_style(element, property, value) {
    if (element.nodeType === 1 && value === '') {
      // Old Gecko versions return null for elements inside a hidden <iframe>
      var computed = window.getComputedStyle(element);
      return computed ? computed[property] : value;
    }
    return value;
  }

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
    if (property.indexOf('-') === -1) { return property; }
    return property.toLowerCase().replace(/\-+/g, '-').replace(/\-+$/, '').replace(/^\-ms\-/, 'ms-');
  }

  function _clean_property(property) {
    if (typeof property !== 'string') { return; }
    return property.replace(/\s+/g, '').replace(/^\.+|\.+$/g, '');
  }

  function _camel_case_one_level_properties(name, clean_fn) {
    return function (property_parts) {
      if (property_parts.length > 2) {
        var error = new Error('"' + property_parts.slice(1).join('.') + '"');
        error.name = 'unknown "' + name + '" property';
        throw error;
      }

      if (property_parts.length < 2) {
        var error = new Error('a property name is required (e.g. "' + name + '.color")');
        error.name = '"' + name + '" property';
        throw error;
      }

      var original_property = property_parts[1];
      property_parts[1] = clean_fn(property_parts[1]);
      if (!property_parts[1]) {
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
    _fn_set_get_wrapper(DOMQuery, property, array, function (element, keys) {
      results.push(_access_sub_object(element, keys, null, false));
    });
    return results;
  }

  // Elements to go through. A live collection (getElementsByClassName, children...) changes with what is written or
  // with what the callback does, so it is copied.
  function _elements(DOMQuery, list) {
    // Not "if (!list)": document.all is a list, and it is falsy
    if (DOMQuery) {
      try { return document.querySelectorAll(DOMQuery[0].slice(1)); }
      catch (e) {
        e = _error_with_cause('iteration', e);
        e.message = e.message.replace(/querySelectorAll/g, 'DOMQuery');
        throw e;
      }
    }
    var elements = [];
    for (var i = 0; i < list.length; i++) { elements.push(list[i]); }
    return elements;
  }

  // Any value can be thrown, also null and objects that fail when they are read
  function _error_with_cause(name, cause) {
    var message;
    try { message = cause && typeof cause.message === 'string' ? cause.message : null; }
    catch (no_message) { message = null; }

    var error = new Error(message === null ? _text(cause, '[unknown error]') : message);
    error.name = name;
    error.cause = cause;
    return error;
  }

  function _fn_set_get_wrapper(DOMQuery, property, array, callback, is_set) {
    var clean_property = _clean_property(property);
    if (!clean_property) { throw _property_error(property); }

    var keys = clean_property.split('.');
    if (_property_transform[keys[0]]) { keys = _property_transform[keys[0]](keys); }
    if (is_set) { _check_written_path(keys); }

    var elements = _elements(DOMQuery, array);
    try {
      for (var i = 0; i < elements.length; i++) { callback(elements[i], keys); }
    }
    catch (e) { throw _error_with_cause('"' + keys.join('.') + '"', e); }
  }

  function _access_sub_object(object, keys, value, is_set) {
    var current = object;

    for (var i = 0; i < keys.length - 1; i++) {
      // Read once: a getter can give another value, or do something, each time
      current = current[keys[i]];
      if (!current) { return; }
    }

    var last_key = keys[keys.length - 1];
    if (!is_set) {
      var read = current[last_key];
      return keys[0] === 'style' ? _read_style(object, last_key, read) : read;
    }

    if (!_unsanitized_prefixes[keys[0]] && typeof _dom.sanitize === 'function') {
      // "target" is the object that receives the value and "path" the full route, so nested
      // writes ("href.baseVal", "attributes.href.value") can be checked by what they really change.
      var sanitized = _dom.sanitize(value, { type: 'property', name: last_key, element: object, target: current, path: keys.slice() });
      // A blocked URL becomes "", and writing "" to a location reloads the page: leave it untouched.
      if (sanitized === '' && value !== null && value !== undefined && String(value) !== '' && _is_location_target(current, last_key)) { return; }
      value = sanitized;
    }
    // The current value is not read first: some properties (innerText, offsetWidth...) force a layout
    current[last_key] = value;
  }

  function _fn_each(DOMQuery, fn, array) {
    if (typeof fn !== 'function') { return; }
    var elements = _elements(DOMQuery, array);
    // An error of the callback goes out as it is, with its class and its stack
    for (var i = 0; i < elements.length; i++) { fn(elements[i], i); }
  }

  var
  _unsanitized_prefixes = _lookup({ style: true, dataset: true }),
  _url_properties = _lookup({ href: true, src: true, action: true, formaction: true, 'xlink:href': true, poster: true, cite: true, background: true, location: true }),
  _data_url_properties = _lookup({ src: true, poster: true }),
  // These elements load their URL as a full document (an SVG image runs its scripts there): no "data:" URL is safe.
  _frame_tags = _lookup({ iframe: true, frame: true, embed: true, object: true });

  // A Location object, or a "location" property (window.location, document.location)
  function _is_location_target(object, key) {
    return key === 'location' || (!!object && typeof object.assign === 'function' && typeof object.reload === 'function' && typeof object.replace === 'function');
  }

  // Name of an element or attribute in lower case and without its prefix, which is free in XML: "x:href" is "href"
  function _local_name(name) {
    return name.toLowerCase().replace(/^.*:/, '');
  }

  function _sanitize(value, ctx) {
    if (value === null || value === undefined || !ctx || typeof ctx.name !== 'string') { return value; }

    var
    name = ctx.name.toLowerCase(),
    target = ctx.target || ctx.element,
    path = ctx.path;

    // Some writes reach the URL through another object: check the attribute they really change.
    // An Attr, given to _dom() or at the end of a path ("attributes.href.value"), with any of the names of its value
    if (target && target.nodeType === 2 && typeof target.name === 'string' && /^(value|nodevalue|textcontent)$/.test(name)) {
      name = _local_name(target.name);
      target = target.ownerElement || ctx.element;
    }
    // SVG links: "href.baseVal" (SVGAnimatedString)
    else if (name === 'baseval' && path && path.length > 1) { name = String(path[path.length - 2]).toLowerCase(); }

    var tag = target && typeof target.tagName === 'string' ? _local_name(target.tagName) : '';
    // "data" is a URL only in <object>; elsewhere it is plain text (Text.data, custom attributes).
    if (!_url_properties[name] && !(name === 'data' && tag === 'object')) { return value; }

    // Browsers ignore spaces and control characters inside the scheme ("java\tscript:").
    var url = String(value).replace(/[\x00-\x20\x7f-\x9f]+/g, '').toLowerCase();
    var media_data_url = _data_url_properties[name] && !_frame_tags[tag] && /^data:(image|video|audio)\//.test(url);
    if (/^(javascript|vbscript):/.test(url) || (/^data:/.test(url) && !media_data_url)) {
      console.warn('Estructura DOM: unsafe URL blocked in "' + ctx.name + '".', ctx.element);
      return '';
    }
    return value;
  }

  _dom.sanitize = _sanitize;

  return _dom;
}));
