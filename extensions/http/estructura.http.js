/*!
Estructura / HTTP extension v1.24.3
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
  // The global is created everywhere (Components reads it); CommonJS and AMD also get the API
  var api = factory(root);
  root._http = api;
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = api;
  }
  else if (typeof define === 'function' && define.amd) {
    define(function () { return api; });
  }
}(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : this, function (root) {
  "use strict";

  // require(), AMD and ES modules do not see the global core as a variable
  var _e = root._e;
  if (typeof _e !== 'function') {
    throw new Error('_http: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
  }

  // A second load (a repeated <script>, two bundles) would lose what is already registered: the first one stays
  if (_e.instance('http').config.locked) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_http: this extension was already loaded. The second load was ignored.');
    }
    return _e.instance('http');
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

  var _http = _e.instance('http');
  // "errors" too: Components calls _http() and expects a call with invalid options to be reported, not thrown
  _lock_options(_http, 'http', { args: 'array', handlers: 'hidden', collision: 'general', errors: 'console' });

  var has_own_prop = Object.prototype.hasOwnProperty;

  // Serialized as JSON: only plain objects and arrays, not the polyfills of the native classes
  function is_json_body(value) {
    var tag = Object.prototype.toString.call(value);
    return !!value && (tag === '[object Object]' || tag === '[object Array]') && typeof JSON !== 'undefined' &&
      !(typeof FormData === 'function' && value instanceof FormData) &&
      !(typeof Blob === 'function' && value instanceof Blob) &&
      !(typeof URLSearchParams === 'function' && value instanceof URLSearchParams);
  }

  function has_header(headers, name) {
    for (var key in headers) {
      if (has_own_prop.call(headers, key) && String(key).toLowerCase() === name) {
        return true;
      }
    }
    return false;
  }

  function is_json_content_type(content_type) {
    return /(^|\/|\+)json\s*(;|$)/i.test(content_type || '');
  }

  function parse_json(text) {
    if (typeof JSON === 'undefined') {
      throw new Error('JSON is not available');
    }
    return text === '' ? null : JSON.parse(text);
  }

  // The text of anything that a toJSON() can throw, even of an object that has none. It never throws
  function error_message(e) {
    try { return String((e && e.message) || e); }
    catch (no_text) {
      try { return Object.prototype.toString.call(e); }
      catch (no_type) { return '[unknown error]'; }
    }
  }

  function parse_headers(raw) {
    var result = {}, lines = (raw || '').split(/\r?\n/), index, name, value;
    for (var i = 0; i < lines.length; i++) {
      index = lines[i].indexOf(':');
      if (index < 1) {
        continue;
      }
      name = lines[i].slice(0, index).replace(/^\s+|\s+$/g, '').toLowerCase();
      value = lines[i].slice(index + 1).replace(/^\s+|\s+$/g, '');
      if (has_own_prop.call(result, name)) {
        value = result[name] + ', ' + value;
      }
      // Assigning "__proto__" would call the inherited setter
      if (name === '__proto__' && Object.defineProperty) {
        try {
          Object.defineProperty(result, name, { value: value, writable: true, enumerable: true, configurable: true });
          continue;
        } catch (e) {}
      }
      result[name] = value;
    }
    return result;
  }

  // Whole milliseconds. Only 0 means no limit: a decimal is rounded up, because the browser would take 0.5 as 0
  function read_timeout(value) {
    var timeout = -1, text = typeof value;
    // Neither a Symbol nor an object without prototype can be converted
    try {
      text = String(value);
      timeout = value ? Math.ceil(Number(value)) : 0;
    } catch (e) {}
    if (timeout >= 0) {
      return timeout;
    }
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_http: Invalid timeout "' + text + '": it must be a number of milliseconds (0 for no limit). The request has no limit.');
    }
    return 0;
  }

  // A copy: the caller can change its object, or use it for another request, before the response arrives. "this" is
  // still that object in the callbacks
  function read_options(source) {
    var
      options = {
        method: source.method,
        url: source.url,
        timeout: source.timeout,
        headers: source.headers,
        data: source.data,
        responseType: source.responseType,
        withCredentials: source.withCredentials
      },
      callbacks = ['onSuccess', 'onError', 'onAbort', 'onTimeout', 'onHeadersReceived', 'onReadyStateChange', 'onProgress', 'onUploadProgress'];

    function keep(name, callback) {
      if (callback) {
        options[name] = function () { return callback.apply(source, arguments); };
      }
    }

    for (var i = 0; i < callbacks.length; i++) {
      keep(callbacks[i], source[callbacks[i]]);
    }
    return options;
  }

  _http.fn(function (options) {
    if (!options || typeof options !== 'object') {
      throw new Error('Options is not an Object.');
    }

    if (typeof options.url !== 'string') {
      throw new Error('Options.url is not a String.');
    }

    if (options.url.length < 1) {
      throw new Error('Options.url is an empty String.');
    }

    options = read_options(options);

    var
      xhr = new XMLHttpRequest(),
      // The browser converts the other methods to upper case, but not "patch", and servers reject it
      method = /^patch$/i.test(options.method) ? 'PATCH' : (options.method || 'GET'),
      url = options.url,
      timeout = read_timeout(options.timeout),
      headers = options.headers || {},
      // send() would convert "data" to text before ignoring it, and an object without prototype would throw there
      no_body = /^(GET|HEAD)$/i.test(method),
      data = (!no_body && options.data !== undefined) ? options.data : null,
      json_body = !no_body && is_json_body(data),
      // One outcome: success, error, timeout or abort
      settled = false,
      failure = null,
      parsed,
      has_parsed = false,
      // Created when then(), catch() or finally() is used
      promise = null,
      promise_resolve,
      promise_reject;

    if (options.onReadyStateChange && (options.onSuccess || options.onError || options.onHeadersReceived) && typeof console !== 'undefined') {
      console.warn('_http: "onReadyStateChange" has been defined in conjunction with granular response callbacks ("onSuccess", "onError", or "onHeadersReceived"). Ensure that conflicting executions do not occur.');
    }

    // IE9 throws if "status" is read before a response or after abort()
    function read_status() {
      try { return xhr.status; } catch (e) { return 0; }
    }

    function fail(type, message) {
      var error = new Error(message);
      error.type = type;
      error.status = read_status();
      error.xhr = xhr;
      return error;
    }

    // "responseText" throws if the caller has set another "responseType" in the XHR (see getXHR)
    function is_text_response() {
      return !xhr.responseType || xhr.responseType === 'text';
    }

    // What then() gives does not change with a later abort() or another use of the XHR
    var snapshot = null;

    function take_snapshot() {
      var is_text = is_text_response();
      snapshot = {
        is_text: is_text,
        text: is_text ? xhr.responseText : null,
        body: is_text ? null : xhr.response,
        status: read_status(),
        content_type: xhr.getResponseHeader('Content-Type'),
        raw_headers: xhr.getAllResponseHeaders()
      };
    }

    function response() {
      var text = snapshot.text, result = text;
      if (!snapshot.is_text) {
        result = snapshot.body;
      } else if (has_parsed) {
        result = parsed;
      } else if (is_json_content_type(snapshot.content_type)) {
        try { result = parse_json(text); } catch (e) { result = text; }
      }
      return { data: result, text: text, status: snapshot.status, headers: parse_headers(snapshot.raw_headers), xhr: xhr };
    }

    function settle_promise() {
      if (failure) {
        promise_reject(failure);
      } else {
        promise_resolve(response());
      }
    }

    // Returns false if there was already an outcome
    function settle(error) {
      if (settled) {
        return false;
      }
      settled = true;
      failure = error;
      if (!error) {
        take_snapshot();
      }
      if (promise) {
        settle_promise();
      }
      return true;
    }

    function get_promise() {
      if (!promise) {
        promise = new Promise(function (resolve, reject) {
          promise_resolve = resolve;
          promise_reject = reject;
        });
        if (settled) {
          settle_promise();
        }
      }
      return promise;
    }

    function reject(type, message) {
      var error = fail(type, message);
      if (settle(error) && options.onError) {
        options.onError(error, xhr);
      }
    }

    function on_abort() {
      if (settle(fail('abort', 'Request aborted: ' + url)) && options.onAbort) {
        options.onAbort(xhr);
      }
    }

    // Any step can throw before the request is sent
    function start_request() {
      if (json_body) {
        data = JSON.stringify(data);
      }

      xhr.open(method, url, true);

      if (timeout) {
        xhr.timeout = timeout;
      }

      xhr.ontimeout = function () {
        var error = fail('timeout', 'Request timed out (' + (xhr.timeout || timeout) + 'ms): ' + url);
        if (!settle(error)) {
          return;
        }
        if (options.onTimeout) {
          options.onTimeout(xhr);
        } else if (options.onError) {
          options.onError(error, xhr);
        }
      };

      if (options.withCredentials) {
        xhr.withCredentials = true;
      }

      xhr.onabort = on_abort;

      xhr.onreadystatechange = function () {
        var body, status = read_status();

        if (options.onReadyStateChange) {
          // It is not part of the outcome: its error goes to the console and the request goes on
          try {
            options.onReadyStateChange(xhr.readyState, status, xhr);
          } catch (e) {
            setTimeout(function () { throw e; }, 0);
          }
          // Aborted there through the XHR once the response is complete: the browser does not dispatch "abort"
          if (xhr.readyState === 0) {
            on_abort();
            return;
          }
        }

        if (xhr.readyState === 2) {
          if (options.onHeadersReceived) {
            options.onHeadersReceived(xhr.getAllResponseHeaders(), xhr);
          }
        } else if (xhr.readyState === 4 && !settled) {
          if (status >= 200 && status < 300) {
            body = is_text_response() ? xhr.responseText : xhr.response;
            if (options.responseType === 'json' && is_text_response()) {
              try {
                parsed = parse_json(body);
                has_parsed = true;
              } catch (e) {
                reject('parse', 'Response JSON parse failed (' + e.message + '): ' + url);
                return;
              }
              body = parsed;
            }
            if (settle(null) && options.onSuccess) {
              options.onSuccess(body, xhr);
            }
          } else if (status > 0) {
            reject('http', 'HTTP request failed with status ' + status + ' at ' + url);
          } else {
            // Status 0: the "error", "timeout" and "abort" events come after this one, and go first
            setTimeout(function () { reject('network', 'Request failed with status 0 (network/CORS/blocked): ' + url); }, 0);
          }
        }
      };

      if (options.onProgress) {
        xhr.onprogress = function (event) {
          if (event.lengthComputable) {
            options.onProgress(event.loaded, event.total, (event.loaded / event.total) * 100);
          }
        };
      }

      if (xhr.upload && options.onUploadProgress) {
        xhr.upload.onprogress = function (event) {
          if (event.lengthComputable) {
            options.onUploadProgress(event.loaded, event.total, (event.loaded / event.total) * 100);
          }
        };
      }

      xhr.onerror = function () { reject('network', 'Critical network failure: ' + url); };

      for (var key in headers) {
        if (has_own_prop.call(headers, key)) {
          xhr.setRequestHeader(key, headers[key]);
        }
      }

      if (json_body && !has_header(headers, 'content-type')) {
        xhr.setRequestHeader('Content-Type', 'application/json;charset=UTF-8');
      }

      xhr.send(data);
    }

    // A request that the browser refuses to start (an invalid URL or header, a body that is not JSON) fails like any
    // other: onError after this call returns, and the promise
    try {
      start_request();
    } catch (e) {
      var start_error = fail('start', 'Request could not be started (' + error_message(e) + '): ' + url);
      if (settle(start_error) && options.onError) {
        setTimeout(function () {
          options.onError(start_error, xhr);
        }, 0);
      }
    }

    var control = {
      abort: function () {
        xhr.abort();
        // For the browsers that do not dispatch "abort" synchronously
        if (!settled) {
          on_abort();
        }
      },
      getXHR: function () {
        return xhr;
      }
    };

    // The core gives its array of arguments first to every returned method
    if (typeof Promise === 'function') {
      control.then = function (_dispatch_args, on_fulfilled, on_rejected) {
        return get_promise().then(on_fulfilled, on_rejected);
      };
      control['catch'] = function (_dispatch_args, on_rejected) {
        return get_promise().then(null, on_rejected);
      };
      control['finally'] = function (_dispatch_args, fn) {
        var current = get_promise();
        if (typeof current['finally'] === 'function') {
          return current['finally'](fn);
        }
        if (typeof fn !== 'function') {
          return current.then(fn, fn);
        }
        return current.then(function (value) {
          return Promise.resolve(fn()).then(function () { return value; });
        }, function (reason) {
          return Promise.resolve(fn()).then(function () { throw reason; });
        });
      };
    }

    return control;
  });

  return _http;
}));
