/*!
Estructura / DOM extension v1.24.3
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
  root._dom = api;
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
    throw new Error('_dom: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
  }

  // A second load (a repeated <script>, two bundles) would lose what is already registered: the first one stays
  if (_e.instance('dom').config.locked) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_dom: this extension was already loaded. The second load was ignored.');
    }
    return _e.instance('dom');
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

  var _dom = _e.instance('dom');
  _lock_options(_dom, 'dom', { args: 'array', handlers: 'hidden', collision: 'general' });
  _dom.subtype('browser-dom');

  // "browser-dom" has the constructors of the elements by name: this adds the others (SVG children, new elements)
  _dom.subtype({
    'Object': function (input) {
      return input.nodeType === 1 && typeof input.tagName === 'string' ? 'Node' : false;
    }
  });

  _dom.subtype({
    'String': {
      'DOMQuery': function (input) {
        return input.length > 1 && input[0] === '>';
      }
    }
  });

  // The same methods for everything that _dom() accepts, which only differ in how they find their elements
  _dom.fn({
    DOMQuery: _methods(function (query) {
      try { return document.querySelectorAll(query.slice(1)); }
      catch (e) {
        e = _error_with_cause('iteration', e);
        e.message = e.message.replace(/querySelectorAll/g, 'DOMQuery');
        throw e;
      }
    }),
    Node: _methods(function (node) { return [node]; }),
    // A copy: a live collection (children, getElementsByClassName) changes with what is written or with the callback
    Nodes: _methods(function (nodes) {
      var elements = [];
      for (var i = 0; i < nodes.length; i++) { elements.push(nodes[i]); }
      return elements;
    })
  });

  function _methods(find) {
    function get(args, property) {
      var results = [];
      _each_property(find, args[0], property, false, function (element, keys) { results.push(_read(element, keys)); });
      return results;
    }

    // Writes the property or, without a value, reads it
    function access(prefix) {
      return function (args, property, value) {
        if (typeof property === 'string') { property = prefix + property; }
        if (typeof value === 'undefined') { return get(args, property); }
        _each_property(find, args[0], property, true, function (element, keys) { _write(element, keys, value); });
        return this;
      };
    }

    return {
      each: function (args, fn) {
        if (typeof fn !== 'function') { return this; }
        var elements = find(args[0]);
        for (var i = 0; i < elements.length; i++) { fn(elements[i], i); }
        return this;
      },
      get: get,
      set: access(''),
      style: access('style.'),
      data: access('dataset.')
    };
  }

  // Calls callback(element, keys) for each element, with the parts of the path of the property
  function _each_property(find, target, property, is_set, callback) {
    var path = typeof property === 'string' ? property.replace(/\s+/g, '').replace(/^\.+|\.+$/g, '') : '';
    if (!path) { throw _empty_error(property); }

    var keys = path.split('.');
    if (_property_transform[keys[0]]) { keys = _property_transform[keys[0]](keys); }
    if (is_set) { _check_written_path(keys); }

    var elements = find(target);
    try {
      for (var i = 0; i < elements.length; i++) { callback(elements[i], keys); }
    }
    catch (e) { throw _error_with_cause('"' + keys.join('.') + '"', e); }
  }

  // The object that has the last part of the path. Each part is read once: a getter can give another value each time
  function _owner(element, keys) {
    var owner = element;
    for (var i = 0; owner && i < keys.length - 1; i++) { owner = owner[keys[i]]; }
    return owner;
  }

  function _read(element, keys) {
    var owner = _owner(element, keys), key = keys[keys.length - 1];
    if (!owner) { return; }

    var value = owner[key];
    if (keys[0] !== 'style' || value !== '' || element.nodeType !== 1) { return value; }

    // An empty inline style is read from the computed one. Old Gecko versions return null inside a hidden <iframe>
    var computed = window.getComputedStyle(element);
    return computed ? computed[key] : value;
  }

  function _write(element, keys, value) {
    var owner = _owner(element, keys), key = keys[keys.length - 1];
    if (!owner) { return; }

    if (!_unsanitized_prefixes[keys[0]] && typeof _dom.sanitize === 'function') {
      // "target" receives the value and "path" is the full route: "href.baseVal" is checked by what it really changes
      var sanitized = _dom.sanitize(value, { type: 'property', name: key, element: element, target: owner, path: keys.slice() });
      // A blocked URL is "", and writing it to a location reloads the page
      if (sanitized === '' && value !== null && String(value) !== '' && _is_location_target(owner, key)) { return; }
      value = sanitized;
    }
    // The current value is not read first: some properties (innerText, offsetWidth) force a layout
    owner[key] = value;
  }

  // Without prototype: "constructor" is not in it
  function _lookup(entries) {
    var table = Object.create(null);
    for (var key in entries) { table[key] = entries[key]; }
    return table;
  }

  // Of any value, even of one that fails when it is read (a revoked Proxy): it never throws
  function _text(value, unknown) {
    try { return String(value); }
    catch (no_text) {
      try { return Object.prototype.toString.call(value); }
      catch (no_type) { return unknown; }
    }
  }

  function _named_error(name, message) {
    var error = new Error(message);
    error.name = name;
    return error;
  }

  function _empty_error(property) {
    return _named_error('"' + _text(property, '[unknown]') + '" property', 'resulting an empty string');
  }

  // Any value can be thrown, even one that fails when it is read
  function _error_with_cause(name, cause) {
    var message;
    try { message = cause && typeof cause.message === 'string' ? cause.message : null; }
    catch (no_message) { message = null; }

    var error = _named_error(name, message === null ? _text(cause, '[unknown error]') : message);
    error.cause = cause;
    return error;
  }

  // A write must not go through the objects shared by all the others: "__proto__", or "constructor" or "prototype"
  // before the last part, would change Object.prototype or the prototype of a class
  function _check_written_path(keys) {
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] === '__proto__' || (i < keys.length - 1 && (keys[i] === 'constructor' || keys[i] === 'prototype'))) {
        throw _named_error('"' + keys.join('.') + '" property', '"' + keys[i] + '" is not allowed there in a path that is written');
      }
    }
  }

  var _property_transform = _lookup({
    // "-webkit-line-clamp" is "WebkitLineClamp", but Internet Explorer names "-ms-" in lower case: "msTransform"
    style: _camel_case_property('style', function (property) {
      if (property.indexOf('-') === -1) { return property; }
      return property.toLowerCase().replace(/-+/g, '-').replace(/-$/, '').replace(/^-ms-/, 'ms-');
    }),
    // As in HTMLElement.dataset, only "data-" is removed: "data-a--b" is dataset["a-B"]
    dataset: _camel_case_property('dataset', function (property) { return property.replace(/^data-/, ''); })
  });

  function _camel_case_property(name, clean) {
    return function (keys) {
      if (keys.length > 2) { throw _named_error('unknown "' + name + '" property', '"' + keys.slice(1).join('.') + '"'); }
      if (keys.length < 2) { throw _named_error('"' + name + '" property', 'a property name is required (e.g. "' + name + '.color")'); }

      var property = clean(keys[1]);
      if (!property) { throw _empty_error(keys[1]); }
      return [name, property.replace(/-([a-z])/g, function (found, letter) { return letter.toUpperCase(); })];
    };
  }

  var
  _unsanitized_prefixes = _lookup({ style: true, dataset: true }),
  _url_properties = _lookup({ href: true, src: true, action: true, formaction: true, 'xlink:href': true, poster: true, cite: true, background: true, location: true }),
  _data_url_properties = _lookup({ src: true, poster: true }),
  // They load their URL as a document, where even an SVG image runs its scripts: no "data:" URL is safe
  _frame_tags = _lookup({ iframe: true, frame: true, embed: true, object: true });

  // A Location object, or a "location" property
  function _is_location_target(object, key) {
    return key === 'location' || (!!object && typeof object.assign === 'function' && typeof object.reload === 'function' && typeof object.replace === 'function');
  }

  // In lower case and without the prefix, which is free in XML: "x:href" is "href"
  function _local_name(name) {
    return name.toLowerCase().replace(/^.*:/, '');
  }

  function _sanitize(value, ctx) {
    if (value === null || value === undefined || !ctx || typeof ctx.name !== 'string') { return value; }

    var
    name = ctx.name.toLowerCase(),
    target = ctx.target || ctx.element,
    path = ctx.path;

    // An Attr, given to _dom() or at the end of a path ("attributes.href.value"): the attribute that it changes is
    // checked
    if (target && target.nodeType === 2 && typeof target.name === 'string' && /^(value|nodevalue|textcontent)$/.test(name)) {
      name = _local_name(target.name);
      target = target.ownerElement || ctx.element;
    }
    // SVG links: "href.baseVal"
    else if (name === 'baseval' && path && path.length > 1) { name = String(path[path.length - 2]).toLowerCase(); }

    var tag = target && typeof target.tagName === 'string' ? _local_name(target.tagName) : '';
    // Only a URL in <object>
    if (!_url_properties[name] && !(name === 'data' && tag === 'object')) { return value; }

    // Browsers ignore spaces and control characters in the scheme ("java\tscript:")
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
