/*
Estructura / Routing extension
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
  root._routing = api;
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
    throw new Error('_routing: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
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

  var
    _routing = _e.instance('routing'),
    has_window = typeof window !== 'undefined',
    has_history = has_window && !!window.history,
    has_own_prop = Object.prototype.hasOwnProperty;

  _lock_options(_routing, 'routing', { args: 'array', handlers: 'hidden', collision: 'general' });

  // Direct property copy. Note: Prototype properties of 'source'
  // are deliberately ignored for security due to the hasOwnProperty guard.
  function extend(target, source) {
    for (var key in source) {
      if (has_own_prop.call(source, key)) {
        target[key] = source[key];
      }
    }
    return target;
  }

  // Malformed percent-encodings (e.g. '%') return the raw string instead of throwing a URIError
  function safeDecode(str) {
    try {
      return decodeURIComponent(str);
    } catch (err) {
      return str;
    }
  }

  // Recursive deep clone compatible with ES5 and modern collections
  function deepClone(obj, cache) {
    if (typeof structuredClone === 'function' && !cache) {
      try {
        return structuredClone(obj);
      } catch (err) {
        // Non-serializable values (functions, DOM nodes...): fall back to the manual clone below,
        // which keeps such values by reference.
      }
    }

    if (obj === null || typeof obj === 'function' || typeof obj !== 'object') {
      return obj;
    }
    // DOM nodes (and window-like hosts) are kept by reference
    if (typeof obj.nodeType === 'number' || obj === obj.window) {
      return obj;
    }
    if (obj instanceof Date) {
      return new Date(obj.getTime());
    }
    if (obj instanceof RegExp) {
      var flags = '';
      if (obj.global) flags += 'g';
      if (obj.ignoreCase) flags += 'i';
      if (obj.multiline) flags += 'm';
      if (obj.unicode) flags += 'u';
      if (obj.sticky) flags += 'y';
      // 'dotAll' (s) and 'hasIndices' (d) are omitted to guarantee strict compatibility
      return new RegExp(obj.source, flags);
    }

    cache = cache || new Map();
    if (cache.has(obj)) {
      return cache.get(obj);
    }

    // Deep clone for Map
    if (obj instanceof Map) {
      var clone_map = new Map();
      cache.set(obj, clone_map);
      obj.forEach(function (value, key) {
        clone_map.set(deepClone(key, cache), deepClone(value, cache));
      });
      return clone_map;
    }

    // Deep clone for Set
    if (obj instanceof Set) {
      var clone_set = new Set();
      cache.set(obj, clone_set);
      obj.forEach(function (value) {
        clone_set.add(deepClone(value, cache));
      });
      return clone_set;
    }

    // Secure support for ArrayBuffer
    if (typeof ArrayBuffer !== 'undefined' && obj instanceof ArrayBuffer) {
      return obj.slice(0);
    }

    // Support for TypedArrays / ArrayBuffer views correcting the byteOffset offset
    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(obj)) {
      return new obj.constructor(
        obj.buffer.slice(obj.byteOffset, obj.byteOffset + obj.byteLength)
      );
    }

    var clone = Array.isArray(obj) ? [] : {};
    cache.set(obj, clone);

    for (var key in obj) {
      if (has_own_prop.call(obj, key)) {
        clone[key] = deepClone(obj[key], cache);
      }
    }
    return clone;
  }

  // A trailing slash does not change a pattern: "/blog/" and "/blog" are the same route
  function normalizePattern(path) {
    return (path !== '/' && path.charAt(path.length - 1) === '/') ? path.slice(0, -1) : path;
  }

  // Routing regular expression generation
  function parseRoute(path) {
    var
      keys = [],
      sanitized_path = normalizePattern(path);

    // The path is analyzed using a prioritized order of alternatives:
    // 1. Parameters (required or optional with a single leading slash '?')
    // 2. Strict escaping of special characters (including '/' for proper anchoring, and a '?' that does not follow a parameter)
    // 3. Wildcards '*'
    var regex_str = sanitized_path.replace(
      /(\/)?:(\w+)(\?)?|([.+?\/\\^${}()[\]|])|(\*)/g,
      function (_, slash, name, optional, special, wildcard) {
        if (wildcard) {
          keys.push('wildcard');
          return '(.*)';
        }
        if (name) {
          keys.push(name);
          if (optional) {
            // The (?=\/|$) lookahead ensures that the preceding literal segment is delimited before the optional parameter.
            // The "\/$" alternative consumes the slash of the root, so "/:lang?" also matches "/".
            return '(?=\\/|$)(?:\\/([^/]+)|\\/$)?';
          }
          // Preserves the preceding slash of the required parameter if present
          return (slash || '') + '([^/]+)';
        }
        return '\\' + special;
      }
    );

    return {
      regexp: new RegExp('^' + regex_str + '$'),
      keys: keys
    };
  }

  // Routes punctuation: static 100, required parameter 10, optional parameter 5, wildcard 1.
  // A missing segment counts as 6 when comparing: above an optional parameter, so "/blog" goes before
  // "/blog/:category?", while "/:lang?" still goes before the global "*".
  var SCORE_MISSING_SEGMENT = 6;

  function getSpecificityScore(pattern) {
    if (pattern === '*') return [1];
    var
      parts = pattern.split('/'),
      score = [];
    for (var j = 0; j < parts.length; j++) {
      var part = parts[j];
      if (part === '') continue;
      if (part.indexOf(':') === 0) {
        // An optional parameter ranks above a wildcard but below a missing segment (see SCORE_MISSING_SEGMENT)
        score.push(part.charAt(part.length - 1) === '?' ? 5 : 10);
      } else if (part === '*') {
        score.push(1);
      } else {
        score.push(100);
      }
    }
    // The root "/" is a static route: it must rank above the global "*"
    return score.length ? score : [100];
  }

  // ES5-compatible microtask implementation (preventing memory leaks)
  var defer = typeof queueMicrotask === 'function' ? queueMicrotask : (function () {
    if (typeof MutationObserver === 'function') {
      return function (fn) {
        var observer = new MutationObserver(function () {
          observer.disconnect();
          fn();
        });
        var element = document.createTextNode('');
        observer.observe(element, { characterData: true });
        element.data = '1';
      };
    }
    return function (fn) { setTimeout(fn, 0); };
  })();

  // Context Constructor
  function Context(path, state, basepath) {
    var
      location_origin = has_window && window.location.origin,
      // Opaque origins ("null": file://, sandboxed iframes) are not valid base URLs; only pathname, search and hash are read
      origin = (location_origin && location_origin !== 'null') ? location_origin : 'http://localhost',
      resolved_path = path;

    if (typeof resolved_path !== 'string') {
      throw new TypeError('_routing: path must be a String.');
    }
    // A leading "//" (or "/\") would be parsed as a host: collapse it into a single slash.
    // Tabs and line breaks go first, because the URL parser drops them ("/\t/host").
    resolved_path = resolved_path.replace(/[\t\n\r]/g, '').replace(/^[\/\\]{2,}/, '/');

    /*
    Previous (without double slash guards):
    if (resolved_path.indexOf('/') === 0 && basepath) {
        var has_base_path = resolved_path === basepath || resolved_path.indexOf(basepath + '/') === 0;
        if (!has_base_path) {
            resolved_path = basepath + resolved_path;
        }
    }
    */

    // The following IF was added in order to avoid double slash
    if (resolved_path.indexOf('/') === 0 && basepath) {
      var
        basepath_with_slash = basepath.charAt(basepath.length - 1) === '/' ? basepath : basepath + '/',
        has_base_path = resolved_path === basepath || resolved_path.indexOf(basepath_with_slash) === 0;

      if (!has_base_path) {
        var clean_base = basepath.charAt(basepath.length - 1) === '/' ? basepath.slice(0, -1) : basepath;
        resolved_path = clean_base + resolved_path;
      }
    }

    var url = new URL(resolved_path, origin);
    this.canonicalPath = url.pathname + url.search + url.hash;

    var clean_path = url.pathname;
    // Only strips the base path on a segment boundary ('/app' must not match '/application')
    if (basepath && clean_path.indexOf(basepath) === 0 && (clean_path.length === basepath.length || basepath.charAt(basepath.length - 1) === '/' || clean_path.charAt(basepath.length) === '/')) {
      clean_path = clean_path.slice(basepath.length);
    }
    if (clean_path.charAt(0) !== '/') {
      clean_path = '/' + clean_path;
    }

    // Consistently remove the trailing slash for strict '$' matching
    if (clean_path !== '/' && clean_path.charAt(clean_path.length - 1) === '/') {
      clean_path = clean_path.slice(0, -1);
    }

    this.path = clean_path + url.search + url.hash;
    this.pathname = clean_path || '/';
    this.querystring = url.search.slice(1);

    var raw_state = deepClone(state);
    // Only objects can carry "path" and "cleanPath"; any other value is replaced by an empty state
    if (!raw_state || typeof raw_state !== 'object') {
      raw_state = {};
    }

    if (raw_state.path && raw_state.path !== this.canonicalPath) {
      console.warn('_routing: Router is overwriting state.path from "' + raw_state.path + '" to "' + this.canonicalPath + '"');
    }
    if (raw_state.cleanPath && raw_state.cleanPath !== this.path) {
      console.warn('_routing: Router is overwriting state.cleanPath from "' + raw_state.cleanPath + '" to "' + this.path + '"');
    }

    this.state = extend(raw_state, {
      path: this.canonicalPath,
      cleanPath: this.path
    });

    this.params = {};
    this.hash = url.hash.slice(1);

    // Manual query string processing.
    // Note on types: Repeated keys accumulate an array of strings.
    // Single occurrences return a plain string.
    this.query = {};
    if (url.search) {
      var
        search = url.search.substring(1),
        pairs = search.split('&');
      for (var i = 0; i < pairs.length; i++) {
        // Split on the first "=" only, so values may contain "=" (e.g. "?t=abc==")
        var
          separator = pairs[i].indexOf('='),
          raw_key = separator === -1 ? pairs[i] : pairs[i].slice(0, separator),
          raw_value = separator === -1 ? undefined : pairs[i].slice(separator + 1),
          key = safeDecode(raw_key.replace(/\+/g, ' ')),
          value = raw_value !== undefined ? safeDecode(raw_value.replace(/\+/g, ' ')) : '';
        if (key) {
          if (this.query[key] !== undefined) {
            this.query[key] = [].concat(this.query[key], value);
          } else {
            this.query[key] = value;
          }
        }
      }
    }
  }

  // The History API only stores serializable states. If the state holds functions or DOM nodes,
  // the URL is still written (with only the path data as state) and a warning explains why.
  function writeHistory(method, ctx) {
    try {
      window.history[method](ctx.state, document.title, ctx.canonicalPath);
    } catch (err) {
      if (!err || err.name !== 'DataCloneError') throw err;
      console.warn('_routing: state is not serializable for the History API (' + err.message + '). The history entry keeps only "path" and "cleanPath"; ctx.state remains available to the handlers.');
      window.history[method]({ path: ctx.state.path, cleanPath: ctx.state.cleanPath }, document.title, ctx.canonicalPath);
    }
  }

  Context.prototype.pushState = function () {
    if (has_history) {
      writeHistory('pushState', this);
    }
  };

  Context.prototype.save = function () {
    if (has_history) {
      writeHistory('replaceState', this);
    }
  };

  // IMPORTANT: Functions that depends each other STARTS HERE
  var
    routes = new Map(),
    basepath = '',
    running = false,
    error_listeners = [];

  // Strict ES5-compatible router signature
  var router = {};

  // Returns a shallow copy to prevent direct modifications of the internal reference
  router.onError = function (callback) {
    if (arguments.length === 0) {
      return error_listeners.slice();
    }
    if (typeof callback === 'function') {
      error_listeners.push(callback);
    }
  };

  router.offError = function (callback) {
    if (callback === undefined) {
      error_listeners = [];
    } else {
      error_listeners = error_listeners.filter(function (cb) {
        return cb !== callback;
      });
    }
  };

  function register(path, callbacks) {
    for (var c = 0; c < callbacks.length; c++) {
      if (typeof callbacks[c] !== 'function') {
        var e = new Error('Route callbacks must be Functions (argument ' + (c + 1) + ' of "' + path + '").');
        e.name = '';
        throw e;
      }
    }
    var parsed = parseRoute(path);
    routes.set(normalizePattern(path), {
      // The pattern as registered, for ctx.routePath
      pattern: path,
      regexp: parsed.regexp,
      keys: parsed.keys,
      callbacks: callbacks,
      score: getSpecificityScore(path)
    });
  }

  // Synchronous sequential middleware dispatch. Execution is synchronous
  // unless the consumer manually defers calling 'next()'.
  function dispatch(ctx, callback) {
    var
      matches = [],
      iterator = routes.entries(),
      entry;
    while (!(entry = iterator.next()).done) {
      var
        pattern = entry.value[0],
        route = entry.value[1],
        m = route.regexp.exec(ctx.pathname);

      if (m) {
        var params = {};
        for (var i = 0; i < route.keys.length; i++) {
          var val = m[i + 1];
          params[route.keys[i]] = val ? safeDecode(val) : val;
        }
        matches.push({
          callbacks: route.callbacks,
          params: params,
          pattern: route.pattern,
          score: route.score
        });
      }
    }

    matches.sort(function (a, b) {
      var len = Math.max(a.score.length, b.score.length);
      for (var i = 0; i < len; i++) {
        var
          score_a = a.score[i] !== undefined ? a.score[i] : SCORE_MISSING_SEGMENT,
          score_b = b.score[i] !== undefined ? b.score[i] : SCORE_MISSING_SEGMENT;
        if (score_a !== score_b) {
          return score_b - score_a;
        }
      }
      return 0;
    });

    var
      current_match_index = 0,
      current_callback_index = 0;

    function next() {
      if (current_match_index >= matches.length) {
        if (callback) callback();
        return;
      }

      var
        match = matches[current_match_index],
        callbacks = match.callbacks;

      if (current_callback_index >= callbacks.length) {
        current_match_index++;
        current_callback_index = 0;
        next();
        return;
      }

      var fn = callbacks[current_callback_index++];
      ctx.params = match.params;
      ctx.routePath = match.pattern;

      try {
        fn(ctx, next);
      } catch (err) {
        if (error_listeners.length > 0) {
          for (var k = 0; k < error_listeners.length; k++) {
            error_listeners[k](err, ctx);
          }
        } else {
          throw err;
        }
      }
    }

    next();
  }

  function clickHandler(e) {
    // Primary button only ("which" is deprecated and missing in some synthetic events)
    if (e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (e.defaultPrevented) return;

    var el = e.target;
    while (el && el.nodeName.toUpperCase() !== 'A') {
      el = el.parentNode;
    }
    if (!el || el.nodeName.toUpperCase() !== 'A') return;

    if (el.hasAttribute('download') || el.getAttribute('rel') === 'external' || el.hasAttribute('data-e-routing-excluded')) return;

    // Links that open in another browsing context ('_blank', named frames, etc.) keep native behavior
    var link_target = el.getAttribute('target');
    if (link_target && link_target.toLowerCase() !== '_self') return;

    var href = el.getAttribute('href');
    if (!href) return;
    if (/^(mailto|tel|sms|javascript|data):/i.test(href)) return;

    var origin = window.location.origin || (window.location.protocol + '//' + window.location.host);
    var target_url;
    try {
      target_url = new URL(href, origin);
    } catch (err) {
      return;
    }

    // Only http(s) links of the same origin: blob: URLs, for example, share the page's origin but are not routes
    if (target_url.protocol !== 'http:' && target_url.protocol !== 'https:') return;
    if (target_url.origin !== window.location.origin) return;

    e.preventDefault();
    router.show(target_url.pathname + target_url.search + target_url.hash);
  }

  function onPopState(e) {
    var
      state = e.state,
      path;
    if (state && typeof state === 'object') {
      path = typeof state.cleanPath === 'string' ? state.cleanPath : state.path;
    }
    // Entries written by other scripts (without a string "cleanPath" or "path") dispatch the current URL
    if (typeof path !== 'string') {
      path = window.location.pathname + window.location.search + window.location.hash;
    }
    router.replace(path, state, true, false);
  }

  router.base = function (path) {
    if (path && typeof path !== 'string') {
      console.error('_routing: "base" path is "' + _e.type(path).join(', ') + '" not a String:', path);
      return basepath;
    }

    if (arguments.length === 0) return basepath;

    basepath = path;
    // The following IF was added in order to avoid double slash
    if (basepath && basepath !== '/' && basepath.charAt(basepath.length - 1) === '/') {
      basepath = basepath.slice(0, -1);
    }
  };

  router.start = function (options) {
    if (running) return true;
    running = true;

    var opts = options || {};

    if (has_window && opts.click !== false) {
      window.addEventListener('click', clickHandler, false);
    }
    if (has_window && opts.popstate !== false) {
      window.addEventListener('popstate', onPopState, false);
    }

    if (opts.dispatch !== false && has_window) {
      var initial_path = window.location.pathname + window.location.search + window.location.hash;
      router.replace(initial_path, null, true, false);
    }

    return false;
  };

  router.stop = function () {
    if (!running) return false;
    running = false;
    if (has_window) {
      window.removeEventListener('click', clickHandler, false);
      window.removeEventListener('popstate', onPopState, false);
    }

    return true;
  };

  router.show = function (path, state, dispatchRoute, push) {
    var ctx = new Context(path, state, basepath);
    if (push !== false) {
      ctx.pushState();
    }
    if (dispatchRoute !== false) {
      dispatch(ctx);
    }
    return ctx;
  };

  router.replace = function (path, state, dispatchRoute, replace) {
    var ctx = new Context(path, state, basepath);
    if (replace !== false) {
      ctx.save();
    }
    if (dispatchRoute !== false) {
      dispatch(ctx);
    }
    return ctx;
  };

  router.redirect = function (from, to) {
    if (typeof from === 'string' && typeof to === 'string') {
      _routing(from, function () {
        defer(function () {
          router.replace(to);
        });
      });
    } else if (typeof from === 'string' && to === undefined) {
      defer(function () {
        router.replace(from);
      });
    }
  };

  // Removes associated callbacks. Returns a boolean corresponding to the success of the unbinding operation
  router.off = function (path, callback) {
    if (path === undefined) {
      routes.clear();
      return true;
    } else if (callback === undefined) {
      return routes.delete(normalizePattern(path));
    } else {
      path = normalizePattern(path);
      var route = routes.get(path);
      if (route) {
        var index = route.callbacks.indexOf(callback);
        if (index === -1) {
          console.warn('_routing: Callback not found for path: ' + path);
          return false;
        } else {
          route.callbacks.splice(index, 1);
          if (route.callbacks.length === 0) {
            routes.delete(path);
          }
          return true;
        }
      } else {
        console.warn('_routing: Path not registered: ' + path);
        return false;
      }
    }
  };

  // Main routing exposed functions
  _routing.fn(function (path) {
    var callbacks;
    if(typeof path === 'function') {
      callbacks = Array.prototype.slice.call(arguments);
      register('*', callbacks);
    }
    else if (arguments.length > 1) {
      if (typeof path !== 'string') {
        var e = new Error('Route path must be a String.');
        e.name = '';
        throw e;
      }
      callbacks = Array.prototype.slice.call(arguments, 1);
      register(path, callbacks);
    }
    else if (typeof path === 'string') {
      router.show(path);
    }
    else if (path === undefined || (path && typeof path === 'object' && !Array.isArray(path))) {
      router.start(path);
    }
    else {
      console.warn('_routing: Invalid argument passed:', path);
    }
  });

  _routing.base = router.base;
  _routing.start = router.start;
  _routing.stop = router.stop;
  _routing.show = router.show;
  _routing.replace = router.replace;
  _routing.redirect = router.redirect;
  _routing.off = router.off;
  _routing.onError = router.onError;
  _routing.offError = router.offError;

  return _routing;
}));
