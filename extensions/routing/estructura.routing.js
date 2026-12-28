/*!
Estructura / Routing extension v1.24.2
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

  // Loaded again with the same core (a repeated <script>, two bundles that share it): the first load stays as it is.
  // This one would give the same instance another internal state, without what is already registered in the first.
  if (_e.instance('routing').config.locked) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_routing: this extension was already loaded. The second load was ignored.');
    }
    return _e.instance('routing');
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
    _routing = _e.instance('routing'),
    has_window = typeof window !== 'undefined',
    has_history = has_window && !!window.history,
    has_own_prop = Object.prototype.hasOwnProperty;

  _lock_options(_routing, 'routing', { args: 'array', handlers: 'hidden', collision: 'general' });

  // Writes an own property, also when the key is "__proto__" (names come from the URL)
  function set_own(target, key, value) {
    if (key === '__proto__') {
      Object.defineProperty(target, key, { value: value, writable: true, enumerable: true, configurable: true });
    } else {
      target[key] = value;
    }
  }

  // Direct property copy. Note: Prototype properties of 'source'
  // are deliberately ignored for security due to the hasOwnProperty guard.
  function extend(target, source) {
    for (var key in source) {
      if (has_own_prop.call(source, key)) {
        set_own(target, key, source[key]);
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

  // Two spellings of the same address give the same text: "/a\u00f1o" and "/a%c3%b1o" are "/a%C3%B1o". The
  // punctuation stays as it comes, encoded or not: next to a value they are not the same (see text_regexp).
  function normalizeEncoding(str) {
    return str.replace(/%[0-9a-f]{2}|[^\w\-.~!$&'()*+,;=:@\/%]+/gi, function (part) {
      if (part.charAt(0) === '%') {
        var character = String.fromCharCode(parseInt(part.slice(1), 16));
        return /\w/.test(character) ? character : part.toUpperCase();
      }
      try {
        return encodeURIComponent(part);
      } catch (err) {
        return part;
      }
    });
  }

  // The same text also for the punctuation, that an address may have with and without encoding: "/@me" and "/%40me"
  // are "/%40me"
  function encode_text(str) {
    return normalizeEncoding(str).replace(/[\-.~!$&'()*+,;=:@]/g, function (character) {
      return '%' + character.charCodeAt(0).toString(16).toUpperCase();
    });
  }

  // The pathname of an address, written as the text of the patterns is. A segment that cannot be decoded (a stray
  // "%") is left as it comes: normalizing it could join two of its pieces into a sequence that was not there.
  function normalize_address(pathname) {
    var segments = pathname.split('/');
    for (var i = 0; i < segments.length; i++) {
      try {
        decodeURIComponent(segments[i]);
        segments[i] = normalizeEncoding(segments[i]);
      } catch (err) {
        // Malformed: compared and captured without decoding
      }
    }
    return segments.join('/');
  }

  // Recursive deep clone for states that "structuredClone" cannot copy whole, or without it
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
      return new RegExp(obj.source, typeof obj.flags === 'string' ? obj.flags : flags);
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

    // Other built-in objects (File, Blob, Error...) lose their type if copied key by key
    if (!Array.isArray(obj) && Object.prototype.toString.call(obj) !== '[object Object]') {
      var copy = obj;
      try {
        copy = structuredClone(obj);
      } catch (err) {
        // Not available, or not serializable: kept by reference
      }
      cache.set(obj, copy);
      return copy;
    }

    var clone = Array.isArray(obj) ? [] : {};
    cache.set(obj, clone);

    for (var key in obj) {
      if (has_own_prop.call(obj, key)) {
        set_own(clone, key, deepClone(obj[key], cache));
      }
    }
    return clone;
  }

  // A trailing slash does not change a pattern: "/blog/" and "/blog" are the same route. Neither does a missing
  // leading one, except before a wildcard ("*", "*.html").
  function normalizePattern(path) {
    if (path.charAt(0) !== '/' && path.charAt(0) !== '*') path = '/' + path;
    return (path !== '/' && path.charAt(path.length - 1) === '/') ? path.slice(0, -1) : path;
  }

  // The parts of a pattern, in a prioritized order of alternatives:
  // 1. Parameters (required or optional with a single leading slash '?'). Their names may have non-ASCII letters.
  // 2. Wildcards '*'
  // 3. Text: everything else, including '/', a '?' that does not follow a parameter and a ':' without a name
  var PATTERN_PARTS = /(\/)?:([\w\u00c0-\u1fff\u2c00-\uffff]+)(\?)?|(\*)|([^:*\/]+|[:\/])/g;

  // The pattern with its text encoded. Two spellings of a route ("/a\u00f1o" and "/a%C3%B1o") have the same key:
  // registering or removing either of them is registering or removing the same route.
  function pattern_key(path) {
    return normalizePattern(path).replace(PATTERN_PARTS, function (part, slash, name, optional, wildcard, text) {
      return text ? encode_text(text) : part;
    });
  }

  // The regular expression of the text of a pattern. The punctuation of an address matches with and without encoding
  // ("/@me" and "/%40me"), except in a segment with values: there, what comes encoded belongs to a value, and
  // "/:from,:to" reads "/a,b%2C%20c" as "a" and "b, c". Encoded in the pattern itself, it matches in both ways.
  function text_regexp(text, has_values) {
    return (has_values ? normalizeEncoding(text) : encode_text(text)).replace(/%(2[146-9A-E]|3[ABD]|40|7E)|[^\w%]/g, function (part, code) {
      return code ? '(?:' + part + '|\\' + String.fromCharCode(parseInt(code, 16)) + ')' : '\\' + part;
    });
  }

  // The regular expression of a value: any text of its segment. "separator" is the text between it and the previous
  // value of the segment, if there is one. The first value takes as much as it can ("/:a-:b" reads "/1-2-3" as "1-2"
  // and "3"), so the second one never has the separator, except at its end. Saying so in the expression does not
  // change what it matches, but without it, three values in a segment take a time that grows with the cube of the
  // length of an address that does not match: a link of a few thousand characters would freeze the page.
  function value_regexp(separator) {
    if (!separator) return '[^/]+';
    if (!separator.length) return '[^/]';
    return '[^/](?:(?!' + separator.regexp + ')[^/])*(?:(?=' + separator.regexp + ')[^/]{1,' + separator.length + '})?';
  }

  // Routing regular expression generation
  function parseRoute(path) {
    var
      keys = [],
      sanitized_path = normalizePattern(path),
      // What there is after the last value of the segment (see value_regexp), or null if it has none yet
      separator = null;

    // Parameters and wildcards become groups, and the text is compared as it is
    var regex_str = sanitized_path.replace(
      PATTERN_PARTS,
      function (part, slash, name, optional, wildcard, text, offset) {
        if (text) {
          var
            segment = sanitized_path.slice(sanitized_path.lastIndexOf('/', offset) + 1).split('/')[0],
            regexp = text_regexp(text, segment.search(PARAMETERS) !== -1 || segment.indexOf('*') !== -1);
          if (text === '/') {
            separator = null;
          } else if (separator) {
            separator = { regexp: separator.regexp + regexp, length: separator.length + normalizeEncoding(text).length };
          }
          return regexp;
        }

        if (slash) separator = null;
        var value = value_regexp(separator);
        separator = { regexp: '', length: 0 };
        if (wildcard) {
          keys.push('wildcard');
          return '(.*)';
        }
        keys.push(name);
        if (optional && !slash) {
          // After text in the same segment: "/v-:n?" matches "/v-" and "/v-3"
          return '(' + value + ')?';
        }
        if (optional && /[^\/*:]/.test(sanitized_path.charAt(offset + part.length))) {
          // Before text in the same segment, only the value is optional too: "/:n?-end" matches "/-end" and "/a-end"
          return '\\/(' + value + ')?';
        }
        if (optional) {
          // The (?=\/|$) lookahead ensures that the preceding literal segment is delimited before the optional parameter.
          // The "\/$" alternative consumes the slash of the root, so "/:lang?" also matches "/".
          return '(?=\\/|$)(?:\\/(' + value + ')|\\/$)?';
        }
        // Preserves the preceding slash of the required parameter if present
        return (slash || '') + '(' + value + ')';
      }
    );

    return {
      regexp: new RegExp('^' + regex_str + '$'),
      keys: keys
    };
  }

  // Routes punctuation: static 100, required parameter 10, optional parameter 5, wildcard 1.
  // Between static and parameter, the segments that mix them with text: the more text, the higher.
  // A missing segment counts as 6 when comparing: above an optional parameter, so "/blog" goes before
  // "/blog/:category?", while "/:lang?" still goes before the global "*".
  var
    SCORE_MISSING_SEGMENT = 6,
    PARAMETERS = /:[\w\u00c0-\u1fff\u2c00-\uffff]+\??/g;

  function getSpecificityScore(pattern) {
    if (pattern === '*') return [1];
    var
      parts = pattern.split('/'),
      score = [];
    for (var j = 0; j < parts.length; j++) {
      if (parts[j] !== '') score.push(getSegmentScore(parts[j]));
    }
    // The root "/" is a static route: it must rank above the global "*"
    return score.length ? score : [100];
  }

  function getSegmentScore(part) {
    var
      text = part.replace(PARAMETERS, '').replace(/\*/g, '').length,
      has_wildcard = part.indexOf('*') !== -1,
      has_parameter = part.search(PARAMETERS) !== -1,
      is_optional = has_parameter && part.charAt(part.length - 1) === '?';

    if (!has_wildcard && !has_parameter) return 100;
    if (text) {
      if (has_wildcard) return 20;
      return is_optional ? 30 + Math.min(text, 19) : 50 + Math.min(text, 49);
    }
    if (!has_parameter) return 1;
    // An optional parameter ranks above a wildcard but below a missing segment (see SCORE_MISSING_SEGMENT)
    return is_optional ? 5 : 10;
  }

  // Microtask, also where "queueMicrotask" is missing (the observer is disconnected to release its node)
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

  function location_address() {
    return window.location.pathname + window.location.search + window.location.hash;
  }

  function without_hash(address) {
    return address.split('#')[0];
  }

  // A base as it appears in an address (encoded and without its trailing slash); '' if there is none
  function base_prefix(base) {
    var prefix = base ? new URL(base, 'http://localhost').pathname : '';
    return prefix.charAt(prefix.length - 1) === '/' ? prefix.slice(0, -1) : prefix;
  }

  // The part of a pathname that follows a base, or null if the pathname is not under it. Compares whole
  // segments: '/app' must not match '/application'.
  function strip_base(pathname, base) {
    var prefix = base_prefix(base);
    if (!prefix) return pathname;

    var
      length = prefix.split('/').length,
      segments = pathname.split('/');
    if (encode_text(segments.slice(0, length).join('/')) !== encode_text(prefix)) return null;
    return '/' + segments.slice(length).join('/');
  }

  // With one leading slash and without the trailing one, for strict '$' matching. An opaque path ("mailto:a@b") has no
  // slash, and after the base there can be more than one ("/app//host"), that an application would write in a link as
  // a host.
  function trim_slashes(path) {
    path = '/' + path.replace(/^[\/\\]+/, '');
    return path !== '/' && path.charAt(path.length - 1) === '/' ? path.slice(0, -1) : path;
  }

  // Context Constructor. "page_path" is given with the address of the page: its path without the base (see
  // get_page_path). That address is complete, so the base is never prepended, and its state is the one of an entry of
  // the history, not one that the caller has written.
  function Context(path, state, page_path) {
    var
      is_address = page_path !== undefined,
      location_origin = has_window && window.location.origin,
      // "null" (file:// in some browsers, an <iframe> with "srcdoc") is not a valid base URL; only pathname, search and hash are read
      origin = (location_origin && location_origin !== 'null') ? location_origin : 'http://localhost',
      resolved_path = path;

    if (typeof resolved_path !== 'string') {
      throw new TypeError('_routing: path must be a String.');
    }
    // A leading "//" (or "/\") would be parsed as a host: collapse it into a single slash.
    // Tabs and line breaks go first, because the URL parser drops them ("/\t/host").
    resolved_path = resolved_path.replace(/[\t\n\r]/g, '').replace(/^[\/\\]{2,}/, '/');

    var
      url = new URL(resolved_path, origin),
      // Dot segments can leave a "//" at the start again ("/.//host"), and written to the history it would be a host
      pathname = url.pathname.replace(/^[\/\\]{2,}/, '/'),
      clean_path = is_address ? page_path : strip_base(pathname, basepath);

    if (clean_path === null) {
      clean_path = pathname;
      // A path without a leading slash is resolved from the root of the origin, and does not take the base
      if (resolved_path.charAt(0) === '/') {
        pathname = base_prefix(basepath) + pathname;
      }
    }
    this.canonicalPath = pathname + url.search + url.hash;

    clean_path = trim_slashes(clean_path);
    this.path = clean_path + url.search + url.hash;
    this.pathname = clean_path;
    this.querystring = url.search.slice(1);

    var raw_state = deepClone(state);
    // Only objects can carry "path" and "cleanPath"; any other value is replaced by an empty state
    if (!raw_state || typeof raw_state !== 'object') {
      raw_state = {};
    }

    // In the state of an entry of the history they are the ones that the router stored: if another script has
    // changed the address of the entry since, there is nothing to warn the caller about
    if (!is_address && raw_state.path && raw_state.path !== this.canonicalPath) {
      console.warn('_routing: Router is overwriting state.path from "' + raw_state.path + '" to "' + this.canonicalPath + '"');
    }
    if (!is_address && raw_state.cleanPath && raw_state.cleanPath !== this.path) {
      console.warn('_routing: Router is overwriting state.cleanPath from "' + raw_state.cleanPath + '" to "' + this.path + '"');
    }

    this.state = extend(raw_state, {
      path: this.canonicalPath,
      cleanPath: this.path
    });

    this.params = {};
    // Not enumerable: the entry of the history where it is, and the address that it has had there (see save()).
    // Configurable, so that the page can wrap the context in a Proxy that also wraps what it holds.
    Object.defineProperty(this, '_history', { value: { entry: 0, address: null }, configurable: true });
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
        if (!key) continue;
        if (!has_own_prop.call(this.query, key)) {
          set_own(this.query, key, value);
        } else if (Array.isArray(this.query[key])) {
          this.query[key].push(value);
        } else {
          set_own(this.query, key, [this.query[key], value]);
        }
      }
    }
  }

  // A copy of a context that the page makes does not have "_history": it is of the entry where the page is when the
  // copy is used
  function history_of(ctx) {
    var own = ctx._history;
    if (!own) {
      own = { entry: history_entry, address: null };
      try { Object.defineProperty(ctx, '_history', { value: own, configurable: true }); }
      catch (read_only) {}
    }
    return own;
  }

  // The browser fires "popstate" when the user goes back or forward, and also when it changes only the fragment
  // without the router (an excluded anchor, location.hash = '...'). In the second case the view of the page is still
  // the one of the address, and running its routes would paint it again, losing what the user had typed in it. The
  // same goes for going back from that change, or forward to it. The Navigation API tells which case it is: each
  // entry of the history has a view, any object, and the entries of those changes share the one that was on the page.
  // Without that API, only the click on an anchor is sure (see clickHandler): in the other cases the routes run.

  // The entry where the page is, or null in the browsers without that API (and in the pages where it has no entries,
  // as in an <iframe> with "sandbox")
  function current_entry() {
    return (navigation && navigation.currentEntry) || null;
  }

  // There is another view on the page: the routes run, or the application writes an address to paint it by itself
  function set_view() {
    var entry = current_entry();
    if (entry) entry_views.set(entry, {});
    last_change = null;
    clicked_link = null;
  }

  // Before "popstate", and also when the router or another script writes to the history: an entry that is added has
  // another view, and one that is replaced keeps its own, unless the page is another one
  function onEntryChange(e) {
    var type = e.navigationType, entry = current_entry();
    // Without a type, only the state of that API has changed
    if (!type) return;
    if (type === 'push') entry_views.set(entry, {});
    if (type === 'replace') {
      entry_views.set(entry, without_hash(e.from.url) === without_hash(entry.url) ? entry_views.get(e.from) : {});
    }
    if (type !== 'traverse' && last_change && last_change.type === 'traverse') {
      // Written by another listener of the "popstate" that the router is about to receive
      last_change.entry = entry;
      return;
    }
    last_change = { type: type, from: e.from, entry: entry };
  }

  // Whether the view of the address where the page has arrived is already on it. In doubt, it is not: running the
  // routes again is better than leaving the view of another address.
  function is_same_view(e) {
    var entry = current_entry(), change = last_change, link = clicked_link, view;
    last_change = null;
    clicked_link = null;
    // Another script fires the event to have the routes of the address run
    if (e.isTrusted === false) return false;
    if (!navigation) return !!link && e.state === null && link.href === window.location.href;
    if (!change || change.entry !== entry) return false;
    view = entry_views.get(change.from);
    // Only a change of fragment fires the event after adding or replacing an entry
    if (change.type !== 'traverse') entry_views.set(entry, view);
    return !!view && entry_views.get(entry) === view;
  }

  // The History API only stores serializable states. If the state holds functions or DOM nodes,
  // the URL is still written (with only the path data as state) and a warning explains why.
  function writeHistory(method, ctx) {
    var
      previous = location_address(),
      own = history_of(ctx),
      address = ctx.canonicalPath;

    // Saving the state of a view again does not undo what has changed its address since: show() or replace() without
    // running the routes (to remove a parameter that has been used, for example), or an anchor
    if (method === 'replaceState' && own.address === address &&
      (previous === adjusted_address || without_hash(previous) === without_hash(address))) {
      address = previous;
    }

    try {
      window.history[method](ctx.state, document.title, address);
    } catch (err) {
      if (!err || err.name !== 'DataCloneError') throw err;
      console.warn('_routing: state is not serializable for the History API (' + err.message + '). The history entry keeps only "path" and "cleanPath"; ctx.state remains available to the handlers.');
      window.history[method]({ path: ctx.state.path, cleanPath: ctx.state.cleanPath }, document.title, address);
    }
    // Until its routes are run
    if (!own.entry) adjusted_address = address;
    // A context that the page has frozen, with what it holds, keeps the ones of the view
    try {
      own.entry = history_entry;
      own.address = ctx.canonicalPath;
    } catch (read_only) {}
    // Saving the state of the current address does not change its view. An entry that is added has always another one
    // (see onEntryChange).
    if (address !== previous) set_view();
    if (address === ctx.canonicalPath) remember_path(ctx.pathname);
  }

  // The page has an address of the router, with that path. The history of a tab has 50 entries, or 100 in some browsers.
  function remember_path(path) {
    var pathname = window.location.pathname;
    page_paths.delete(pathname);
    page_paths.set(pathname, path);
    if (page_paths.size > 100) page_paths.delete(page_paths.keys().next().value);
  }

  Context.prototype.pushState = function () {
    if (has_history) {
      writeHistory('pushState', this);
    }
  };

  // Saving late (once some data has loaded) must not write in the entry of another view. An entry is of the last
  // navigation that has run its routes there; one without them (a view that the application paints, a view that is
  // opened over the current one without writing to the history) shares it with the previous one.
  Context.prototype.save = function () {
    if (!has_history) return;
    var entry = history_of(this).entry;
    if (entry && entry !== history_entry) {
      console.warn('_routing: ctx.save() of "' + this.canonicalPath + '" ignored: the current history entry is of a later navigation.');
      return;
    }
    writeHistory('replaceState', this);
  };

  // IMPORTANT: Functions that depends each other STARTS HERE
  var
    routes = new Map(),
    basepath = '',
    // The base that there was when the router started
    start_base = '',
    running = false,
    error_listeners = [],
    // Path without the base of the last addresses of the router, by their pathname. The base does not explain them
    // all: it may change, and a path without a leading slash does not take it.
    page_paths = new Map(),
    // Navigation API of the browser, while the router listens to "popstate" (see current_entry)
    navigation = null,
    // View of each entry of the history
    entry_views = typeof WeakMap === 'function' ? new WeakMap() : null,
    // Last change of entry that the browser has reported: its type, the entry it left and the one it arrived at
    last_change = null,
    // Without that API: the link that has just been clicked
    clicked_link = null,
    // Grows with each navigation, to know which one is the current
    navigation_id = 0,
    // Grows with each navigation that runs its routes in the address of the page: see save()
    history_entry = 1,
    // The address that has been written over the one of the current view, without running its routes
    adjusted_address = null,
    // Destinations of the chain of redirects in course, and redirects applied in the task, to stop a cycle
    redirect_chain = [],
    redirects_in_task = 0,
    is_chain_reset_pending = false,
    // Changes when a cycle is stopped, to discard the redirects that were pending
    redirect_round = 0,
    // Error thrown by an "onError" listener: it goes through the callbacks that called next(), or that navigated,
    // without being notified again. It is forgotten when the outermost callback starts.
    escaped = null,
    running_callbacks = 0,
    MAX_REDIRECTS = 20,
    MAX_REDIRECTS_IN_TASK = 1000;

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
    var
      parsed = parseRoute(path),
      key = pattern_key(path);
    routes.set(key, {
      // To know later whether the route is still the registered one
      key: key,
      // The pattern as registered, for ctx.routePath
      pattern: path,
      regexp: parsed.regexp,
      keys: parsed.keys,
      callbacks: callbacks,
      score: getSpecificityScore(normalizePattern(path))
    });
  }

  // Routes whose pattern matches the context, from the most specific to the least
  function find_matches(ctx) {
    var
      matches = [],
      pathname = normalize_address(ctx.pathname);

    routes.forEach(function (route) {
      var m = route.regexp.exec(pathname);
      if (!m) return;

      var
        params = {},
        wildcards = [];
      for (var i = 0; i < route.keys.length; i++) {
        var val = m[i + 1];
        val = val ? safeDecode(val) : val;
        set_own(params, route.keys[i], val);
        if (route.keys[i] === 'wildcard') wildcards.push(val);
      }
      // "wildcard" holds the last one
      if (wildcards.length > 1) params.wildcards = wildcards;

      matches.push({
        route: route,
        // A copy: callbacks may be removed while they run
        callbacks: route.callbacks.slice(),
        params: params
      });
    });

    return matches.sort(function (a, b) {
      var
        score_list_a = a.route.score,
        score_list_b = b.route.score,
        len = Math.max(score_list_a.length, score_list_b.length);
      for (var i = 0; i < len; i++) {
        var
          score_a = score_list_a[i] !== undefined ? score_list_a[i] : SCORE_MISSING_SEGMENT,
          score_b = score_list_b[i] !== undefined ? score_list_b[i] : SCORE_MISSING_SEGMENT;
        if (score_a !== score_b) {
          return score_b - score_a;
        }
      }
      return 0;
    });
  }

  // Synchronous sequential middleware dispatch. Execution is synchronous
  // unless the consumer manually defers calling 'next()'.
  function dispatch(ctx, matches) {
    var
      id = ++navigation_id,
      current_match_index = 0,
      current_callback_index = 0;

    set_view();
    if (has_history && ctx.canonicalPath === location_address()) {
      history_entry++;
      adjusted_address = null;
      ctx._history.address = ctx.canonicalPath;
    }
    ctx._history.entry = history_entry;
    matches = matches || find_matches(ctx);

    function next() {
      // A later navigation has replaced this one: its callbacks would paint over the current view
      if (id !== navigation_id) return;
      if (current_match_index >= matches.length) return;

      var match = matches[current_match_index];

      if (current_callback_index >= match.callbacks.length) {
        current_match_index++;
        current_callback_index = 0;
        next();
        return;
      }

      var fn = match.callbacks[current_callback_index++];
      if (routes.get(match.route.key) !== match.route || match.route.callbacks.indexOf(fn) === -1) {
        // The callback, or its whole route, was removed (or registered again) by a previous callback
        next();
        return;
      }
      ctx.params = match.params;
      ctx.routePath = match.route.pattern;

      if (!running_callbacks) escaped = null;
      running_callbacks++;
      try {
        fn(ctx, next);
      } catch (err) {
        if (!error_listeners.length || (escaped && escaped.error === err)) throw err;

        var listeners = error_listeners.slice();
        try {
          for (var k = 0; k < listeners.length; k++) {
            listeners[k](err, ctx);
          }
        } catch (listener_err) {
          escaped = { error: listener_err };
          throw listener_err;
        }
      } finally {
        running_callbacks--;
      }
    }

    next();
  }

  // First <a> of the event path. The path reaches the links inside an open ShadowRoot, where "target" is its host.
  function event_link(e) {
    var path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    if (!path.length) {
      for (var node = e.target; node; node = node.parentNode) path.push(node);
    }
    for (var i = 0; i < path.length; i++) {
      if (path[i].nodeName && String(path[i].nodeName).toUpperCase() === 'A') return path[i];
    }
    return null;
  }

  function clickHandler(e) {
    // Primary button only ("which" is deprecated and missing in some synthetic events)
    if (e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (e.defaultPrevented) return;

    var el = event_link(e);
    // The browser does not follow a link inside an editable content either: the click places the caret in its text
    if (!el || el.isContentEditable) return;

    // The browser follows the link, unless the router does it below. An anchor changes only the fragment, whatever the
    // page has done with its history before, and "popstate" comes next.
    if (!navigation) {
      var link = clicked_link = { href: el.href };
      setTimeout(function () {
        if (clicked_link === link) clicked_link = null;
      }, 500);
    }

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

    // Without a matching route (not even "*") the browser follows the link: it may be a file or another page
    var
      ctx = new Context(target_url.pathname + target_url.search + target_url.hash),
      matches = find_matches(ctx);
    if (!matches.length) return;

    e.preventDefault();
    // Like the browser, a link to the current address does not add an entry
    if (ctx.canonicalPath === location_address()) {
      ctx.save();
    } else {
      ctx.pushState();
    }
    dispatch(ctx, matches);
  }

  function onPopState(e) {
    if (!is_same_view(e)) dispatch_page(e.state);
  }

  // The path of the page without the base, or null if its address does not belong to the router: it is not under the
  // base, and the router has not been there with another one. An entry that it wrote has the path of then in its state.
  // When the router starts, the base is the one that the page has just set for its address, whatever it was before: the
  // page may set a longer one while the routes run, and it does it again each time that it is loaded. That is also why
  // the base of the start counts for an address that the router does not know: it may have been there before the page
  // was loaded again, and the entries that it did not write (the first one, the ones of the anchors) do not tell it.
  function get_page_path(is_start) {
    var
      pathname = window.location.pathname,
      state = has_history ? window.history.state : null,
      is_own = !!state && typeof state === 'object' && state.path === location_address() && typeof state.cleanPath === 'string',
      known = is_own ? state.cleanPath.split(/[?#]/)[0] : page_paths.get(pathname),
      path = strip_base(pathname, basepath);

    if (path === null && known === undefined) path = strip_base(pathname, start_base);
    if (path !== null) path = trim_slashes(path);
    // If they differ, the base has changed: the shortest path is the one of the base that takes more of the address
    return known !== undefined && (path === null || (!is_start && known.length < path.length)) ? known : path;
  }

  // Runs the routes of the address of the page
  function dispatch_page(state, is_start) {
    var path = get_page_path(is_start);
    if (path === null) {
      // Nothing runs, but the page has left the navigation that was the current one
      set_view();
      navigation_id++;
      history_entry++;
      return;
    }
    remember_path(path);
    dispatch(new Context(location_address(), state, path));
  }

  router.base = function (path) {
    if (arguments.length === 0) return basepath;

    if (path === undefined || path === null) path = '';
    if (typeof path !== 'string') {
      console.error('_routing: "base" path is "' + _routing.type(path).join(', ') + '" not a String:', path);
      return basepath;
    }

    // Always with a leading slash and without the trailing one
    if (path && path.charAt(0) !== '/') path = '/' + path;
    basepath = path.length > 1 ? path.replace(/\/+$/, '') || '/' : path;
  };

  router.start = function (options) {
    if (running) return true;
    running = true;
    start_base = basepath;

    var opts = options || {};

    if (has_window && opts.click !== false) {
      window.addEventListener('click', clickHandler, false);
    }
    if (has_window && opts.popstate !== false) {
      window.addEventListener('popstate', onPopState, false);
      // An element with id="navigation" is also "window.navigation" where the API is missing
      if (window.navigation && window.navigation.currentEntry && typeof window.navigation.addEventListener === 'function') {
        navigation = window.navigation;
        navigation.addEventListener('currententrychange', onEntryChange);
      }
    }

    if (has_window) {
      if (opts.dispatch !== false) {
        // The entry keeps its state when the page is loaded again, and when it is reached from another page
        dispatch_page(has_history ? window.history.state : null, true);
      } else {
        // The view of the page is taken for the one of its address
        set_view();
      }
    }

    return false;
  };

  router.stop = function () {
    if (!running) return false;
    running = false;
    if (has_window) {
      window.removeEventListener('click', clickHandler, false);
      window.removeEventListener('popstate', onPopState, false);
      if (navigation) {
        navigation.removeEventListener('currententrychange', onEntryChange);
        navigation = null;
      }
    }

    return true;
  };

  // Without running the routes, the navigation in course goes on: a callback may adjust its address (remove a
  // parameter, add the name of what it has loaded) and call next() later
  router.show = function (path, state, dispatchRoute, push) {
    var ctx = new Context(path, state);
    if (push !== false) {
      ctx.pushState();
    }
    if (dispatchRoute !== false) {
      dispatch(ctx);
    }
    return ctx;
  };

  router.replace = function (path, state, dispatchRoute, replace) {
    var ctx = new Context(path, state);
    if (replace !== false) {
      ctx.save();
    }
    if (dispatchRoute !== false) {
      dispatch(ctx);
    }
    return ctx;
  };

  // Applies a redirect once the current callback ends. Two routes that redirect to each other would chain
  // microtasks forever and freeze the page, so the length of a chain is limited. A redirect continues the chain
  // in course when it is requested (the redirects already applied in the task), and a chain ends with its task.
  // If each turn of a cycle requests two redirects, the chains double at each step: their total is limited too.
  function schedule_redirect(to) {
    var
      chain = redirect_chain.concat(to),
      round = redirect_round;
    defer(function () {
      if (round !== redirect_round) return;

      var is_long = chain.length > MAX_REDIRECTS;
      if (is_long || ++redirects_in_task > MAX_REDIRECTS_IN_TASK) {
        redirect_round++;
        redirect_chain = [];
        redirects_in_task = 0;
        var paths = chain.filter(function (path, i) { return chain.indexOf(path) === i; });
        throw new Error('_routing: more than ' + (is_long ? MAX_REDIRECTS + ' consecutive redirects' : MAX_REDIRECTS_IN_TASK + ' redirects in the same task') +
          ', stopped at "' + to + '". Paths involved: "' + paths.join('", "') + '".');
      }
      redirect_chain = chain;
      if (!is_chain_reset_pending) {
        is_chain_reset_pending = true;
        setTimeout(function () {
          is_chain_reset_pending = false;
          redirect_chain = [];
          redirects_in_task = 0;
        }, 0);
      }
      router.replace(to);
    });
  }

  router.redirect = function (from, to) {
    if (typeof from === 'string' && typeof to === 'string') {
      _routing(from, function () {
        schedule_redirect(to);
      });
    } else if (typeof from === 'string' && to === undefined) {
      schedule_redirect(from);
    }
  };

  // Removes associated callbacks. Returns a boolean corresponding to the success of the unbinding operation
  router.off = function (path, callback) {
    if (path === undefined) {
      routes.clear();
      return true;
    } else if (callback === undefined) {
      return routes.delete(pattern_key(path));
    } else {
      path = normalizePattern(path);
      var
        key = pattern_key(path),
        route = routes.get(key);
      if (route) {
        var index = route.callbacks.indexOf(callback);
        if (index === -1) {
          console.warn('_routing: Callback not found for path: ' + path);
          return false;
        } else {
          route.callbacks.splice(index, 1);
          if (route.callbacks.length === 0) {
            routes.delete(key);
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
    if (typeof path === 'function') {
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
