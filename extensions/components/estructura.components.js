/*!
Estructura / Components extension v1.24.1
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
  root._components = api;
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = api;
  }
  else if (typeof define === 'function' && define.amd) {
    define(function () { return api; });
  }
}(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : this, function (root) {
  "use strict";

  // The core and HTTP are read from the global object, which require(), AMD and ES modules do not see as a variable
  var _e = root._e;
  if (typeof _e !== 'function') {
    throw new Error('_components: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
  }

  // Loaded again with the same core (a repeated <script>, two bundles that share it): the first load stays as it is.
  // This one would give the same instance another internal state, without what is already registered in the first.
  if (_e.instance('components').config.locked) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_components: this extension was already loaded. The second load was ignored.');
    }
    return _e.instance('components');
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

  var _http = root._http;
  var _http_check = typeof _http;
  if (_http_check === 'undefined' || _http_check !== 'function') {
    throw new Error('"_http" extension required before "_components".');
  }

  /** @type {number} Maximum limit of memory cache entries before eviction */
  var MAX_CACHE_ENTRIES = 100;

  /** @type {number} Maximum time of each request, in milliseconds, unless configured */
  var DEFAULT_TIMEOUT = 10000;

  /** @type {Object} Global system configuration */
  var global_config = {
    origin: './',
    timeout: DEFAULT_TIMEOUT,
    autoScan: false,
    files: { css: '.css', html: '.html', js: '.js' },
    // null = unrestricted; Array of origins (or '*') allowed besides the page's own origin
    allowedOrigins: null
  };

  // Maps keyed by IDs, names or URLs have no prototype, so that keys such as "toString" or "constructor"
  // do not find Object.prototype members
  var
    _components = _e.instance('components'),
    registered_orders = Object.create(null),
    instances = Object.create(null),
    resource_cache = Object.create(null),
    component_states = Object.create(null),
    global_state_observers = [],

    applied_css = Object.create(null),
    applied_js = Object.create(null),

    parsed_order_cache = Object.create(null),
    parsed_order_cache_keys = [],
    resource_cache_keys = [];

  _lock_options(_components, 'components', { args: 'array', handlers: 'hidden', collision: 'general' });

  // Control structures for collision resolution and event queueing
  var
    component_counters = Object.create(null),
    event_queues = Object.create(null),
    // The queues of IDs without a component, from the oldest one, as { id, order }: see limit_unknown_queues
    unknown_queues = [],
    last_queue_order = 0,
    MAX_QUEUE_SIZE = 50,
    MAX_QUEUED_IDS = 1000;

  // Dependencies that each waiting component (by ID) still waits for: used to detect circular dependencies
  // and to fail the components that wait for a dependency that leaves the registry
  var waiting_on = Object.create(null);

  var has_own = Object.prototype.hasOwnProperty;

  // Centralized MutationObserver system
  var
    global_observer = null,
    observed_instances = [],
    random_errors_id = '_e_components_' + (new Date()).getTime();

  // Execution markers of injected component scripts. The wrapper reports when the script starts (0),
  // finishes (1) or throws (2), so a script that never starts (SyntaxError, blocked) is detected, and so is
  // any thrown value, even one that cannot be tagged (frozen Error, DOMException).
  var
    element_instances_key = random_errors_id + '_instances',
    // Property of the element of a coordinator without ID that has been started (see is_unnamed_subcoordinator)
    element_started_key = random_errors_id + '_started',
    script_run_hook = random_errors_id + '_run',
    script_runs = Object.create(null),
    script_run_seq = 0,
    pending_script_urls = Object.create(null),
    inline_script_token = null;

  if (typeof window !== 'undefined') {
    try {
      Object.defineProperty(window, script_run_hook, {
        value: function (token, phase, err) {
          var run = script_runs[token];
          if (!run) { return; }
          if (phase === 0) { run.started = true; }
          else if (phase === 1) { run.done = true; }
          else { run.threw = true; run.error = err; }
        }
      });
    } catch (e) {}

    // A script that fails to parse never reaches its wrapper: keep the browser's error to report it
    window.addEventListener('error', function (event) {
      if (!event || typeof event !== 'object') { return; }
      var token = (event.filename && pending_script_urls[event.filename]) || inline_script_token;
      var run = token ? script_runs[token] : null;
      if (run && !run.started && !run.parse_error) {
        run.parse_error = event.error || new SyntaxError(String(event.message || 'Script error.'));
      }
    });
  }

  /**
   * Reports the outcome of an injected component script and forgets its markers.
   * @param {string} token
   * @param {Function} callback
   */
  function finish_script(token, callback) {
    var run = script_runs[token];
    delete script_runs[token];
    if (!run || !run.started) {
      callback((run && run.parse_error) || new Error('_components: The JS resource could not be parsed (SyntaxError) or was blocked before running.'));
      return;
    }
    if (run.threw) {
      callback(run.error);
      return;
    }
    callback(null);
  }

  var main = {}

  // --- PUBLIC INTERFACE METHODS (Early Definition) ---

  /**
   * Retrieves a registered instance by its ID.
   * @param {string} id - Instance identifier.
   * @returns {Object|undefined}
   */
  main.get = function(id) {
    return instances[id];
  };

  /**
   * Sends an event to a specific instance or queues it if the instance is not ready.
   * @param {string} target_id - Target instance ID.
   * @param {string} event - Event name.
   * @param {*} data - Data associated with the event.
   */
  main.emit = function(target_id, event, data) {
    var state = component_states[target_id];

    if (state === 'failed') {
      console.warn('_components: Event delivery for "' + event + '" has been discarded because the target component "' + target_id + '" is in a failed state.');
      return;
    }

    var inst = instances[target_id];
    if (inst && !inst.emitter) {
      console.warn('_components: "' + target_id + '" is a coordinator; events can only be sent to components. Discarding event "' + event + '".');
      return;
    }
    if (inst && state === 'ready') {
      inst.emitter.emit(event, data);
    } else {
      if (!event_queues[target_id]) {
        event_queues[target_id] = [];
        // A registered component (it is loading) always gets its queue, whatever the number of unknown IDs
        if (!inst) {
          event_queues[target_id].order = ++last_queue_order;
          unknown_queues.push({ id: target_id, order: last_queue_order });
          limit_unknown_queues();
        }
      }
      if (event_queues[target_id].length < MAX_QUEUE_SIZE) {
        event_queues[target_id].push({ event: event, data: data });
      } else {
        console.warn('_components: Event queue limit (' + MAX_QUEUE_SIZE + ') exceeded for ID "' + target_id + '". Discarding event "' + event + '".');
      }
    }
  };

  /**
   * Registers or retrieves a component loading order.
   * @param {string} name - Identifying name of the order.
   * @param {string|Array} [value] - Comma-delimited loading steps, or a list with one step in each item.
   * @returns {string|undefined}
   */
  main.order = function(name, value) {
    if (value) {
      registered_orders[name] = String(value);
      if (parsed_order_cache[name]) {
        delete parsed_order_cache[name];
        var idx = parsed_order_cache_keys.indexOf(name);
        if (idx > -1) parsed_order_cache_keys.splice(idx, 1);
      }
    }
    return registered_orders[name];
  };

  /**
   * Scans the indicated DOM subtree for elements configured with component directives.
   * @param {Element} [root] - Root node for the search.
   */
  main.scan = function(root) {
    var search_root = root || document.body;
    if (!search_root) return;

    var
      roots = search_root.querySelectorAll('[data-e-components]'),
      len = roots.length;
    for (var i = 0; i < len; i++) {
      // Skipped: elements that already have an instance (scanning twice does not duplicate them) and
      // coordinators that a parent coordinator will start (inside, or on, one of its child components, or without a name)
      if (!has_registered_instance(roots[i]) && !is_started_by_parent_coordinator(roots[i], search_root) && !is_unnamed_subcoordinator(roots[i])) {
        initialize(roots[i]);
      }
    }
  };

  /**
   * Automatically initializes DOM scanning after document load completes.
   */
  main.autoScan = function() {
    if (document.readyState === 'complete' || document.readyState === 'interactive') {
      main.scan();
    } else {
      document.addEventListener('DOMContentLoaded', function() {
        main.scan();
      });
    }
  };

  /**
   * Releases memory occupied by caches, safely destroying active instances.
   */
  main.resetCache = function() {
    global_state_observers = [];
    // The components destroyed below do not make the ones waiting for them fail
    waiting_on = Object.create(null);

    // Also the coordinators without an ID, which are only in the DOM observer
    var list = [];
    for (var o = 0; o < observed_instances.length; o++) {
      list.push(observed_instances[o].instance);
    }
    for (var id in instances) {
      if (has_own.call(instances, id) && list.indexOf(instances[id]) === -1) {
        list.push(instances[id]);
      }
    }
    destroy_all(list, true);

    instances = Object.create(null);
    component_states = Object.create(null);
    applied_css = Object.create(null);
    applied_js = Object.create(null);
    resource_cache = Object.create(null);
    resource_cache_keys = [];
    parsed_order_cache = Object.create(null);
    parsed_order_cache_keys = [];
    component_counters = Object.create(null);
    event_queues = Object.create(null);
    unknown_queues = [];
    stop_global_observer();
  };

  /**
   * Removes an ID from the registry. A dependency that leaves it before it is ready can never be ready, so
   * the components waiting for it fail (except when it hands over to its fallback, which keeps the ID).
   * @param {string} id
   * @param {boolean} [is_handover] - True when a fallback instance takes the same ID.
   */
  main._unregisterInstance = function(id, is_handover) {
    delete instances[id];
    delete component_states[id];
    delete event_queues[id];
    delete component_counters[id];
    if (!is_handover) {
      fail_waiters_of(id);
    }
  };

  main._registerStateObserver = function(fn) {
    global_state_observers.push(fn);
  };

  main._unregisterStateObserver = function(fn) {
    var index = global_state_observers.indexOf(fn);
    if (index > -1) {
      global_state_observers.splice(index, 1);
    }
  };

  main._notifyStateChange = function (id, state) {
    // Snapshot to avoid index shifting on concurrent unregistration
    var
      observers = global_state_observers.slice(0),
      len = observers.length;
    for (var i = 0; i < len; i++) {
      try {
        observers[i](id, state);
      } catch (e) {
        console.error('_components: Error within the global state observer:', e);
      }
    }
  };

  // --- INTERNAL FUNCTIONS AND UTILITIES ---

  /**
   * Determines if the provided value is a plain object (an object literal, also from another window). Lists of
   * nodes, "window" and other host objects are not.
   * @param {*} obj
   * @returns {boolean}
   */
  function is_plain_object(obj) {
    if (Object.prototype.toString.call(obj) !== '[object Object]') return false;
    var prototype = Object.getPrototypeOf(obj);
    return prototype === null || (Object.getPrototypeOf(prototype) === null && has_own.call(prototype, 'hasOwnProperty'));
  }

  /**
   * IDs that never get a component would accumulate. At the limit, the oldest one leaves its place to the next ID: what
   * was sent to components that are no longer in the page must not leave the new ones without their events.
   */
  function limit_unknown_queues() {
    if (unknown_queues.length <= MAX_QUEUED_IDS) return;

    // Without the ones that already have a component, or that have been emptied
    unknown_queues = unknown_queues.filter(function (item) {
      var queue = event_queues[item.id];
      return !!queue && queue.order === item.order && !instances[item.id];
    });
    if (unknown_queues.length <= MAX_QUEUED_IDS) return;

    var oldest = unknown_queues.shift().id;
    console.warn('_components: Limit of IDs without a component that have queued events (' + MAX_QUEUED_IDS + ') exceeded. Discarding the events of the oldest one, "' + oldest + '".');
    delete event_queues[oldest];
  }

  /**
   * Updates the global framework configuration.
   * @param {Object} opts
   */
  function configure(opts) {
    for (var key in opts) {
      if (!has_own.call(opts, key)) continue;
      if (!has_own.call(global_config, key)) {
        console.warn('_components: Unknown option "' + key + '" ignored. Options: ' + Object.keys(global_config).join(', ') + '.');
        continue;
      }
      if (key === 'timeout') {
        // Checked here, once, and kept as a number: every component uses it
        var timeout = read_timeout(opts[key]);
        if (timeout === null) {
          console.warn('_components: Invalid global timeout "' + String(opts[key]) + '": it must be a number of milliseconds (0 for no limit). Keeping ' + global_config.timeout + '.');
        } else {
          global_config.timeout = timeout;
        }
        continue;
      }
      // A copy: the list or the map that the caller keeps cannot change the configuration later
      global_config[key] = copy_option(opts[key]);
    }
    if (has_own.call(opts, 'autoScan') && opts.autoScan) {
      main.autoScan();
    }
  }

  /**
   * Copy of the value of an option: of the list or the map itself, so that changing one does not change the other.
   * @param {*} value
   * @returns {*}
   */
  function copy_option(value) {
    if (Array.isArray(value)) {
      return value.slice(0);
    }
    if (is_plain_object(value)) {
      var copy = {};
      for (var name in value) {
        if (has_own.call(value, name)) {
          copy[name] = value[name];
        }
      }
      return copy;
    }
    return value;
  }

  /**
   * Copy of the global configuration, also of its lists and maps: changing it does not change the original.
   * @returns {Object}
   */
  function copy_config() {
    var copy = {};
    for (var key in global_config) {
      copy[key] = copy_option(global_config[key]);
    }
    return copy;
  }

  /**
   * Reads a maximum time in milliseconds: a number that is not negative, or its text (from an attribute). Only 0 means
   * no limit: a decimal is rounded up, because the browser would take 0.5 as 0.
   * @param {*} value
   * @returns {number|null} null when it is not valid.
   */
  function read_timeout(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    return /^\s*\d+(\.\d+)?\s*$/.test(String(value)) ? Math.ceil(Number(value)) : null;
  }

  /**
   * Maximum time of the requests of an instance, in milliseconds (see read_timeout).
   * @param {*} value - From the options of the instance or from its attribute.
   * @param {number} default_value - For a missing value, and for one that is not valid (with a warning).
   * @returns {number}
   */
  function parse_timeout(value, default_value) {
    if (value === undefined || value === null || value === '') return default_value;
    var timeout = read_timeout(value);
    if (timeout !== null) return timeout;
    console.warn('_components: Invalid timeout "' + String(value) + '": it must be a number of milliseconds (0 for no limit). Using ' + default_value + '.');
    return default_value;
  }

  function get_attr(element, name) {
    return element ? element.getAttribute(name) : null;
  }

  /**
   * Resolves options, prioritizing call parameters over HTML attributes of the element.
   * @param {Object} config - Dynamic configuration object.
   * @param {string} key - Property key.
   * @param {Element} element - DOM node.
   * @param {string} attr_name - Associated data attribute in the DOM.
   * @param {*} [default_value] - Default value.
   * @returns {*}
   */
  function get_option(config, key, element, attr_name, default_value) {
    if (config && config[key] !== undefined) {
      return config[key];
    }
    var attr_val = get_attr(element, attr_name);
    return attr_val !== null ? attr_val : default_value;
  }

  /**
   * An option whose attribute is text: as in the attribute, a number, "true" or a list (["a", "b"] is "a,b") are valid.
   * undefined, null and false are kept: they mean that there is no value.
   * @returns {string|undefined|null|false}
   */
  function get_text_option(config, key, element, attr_name, default_value) {
    var value = get_option(config, key, element, attr_name, default_value);
    return value === undefined || value === null || value === false ? value : String(value);
  }

  /**
   * Consolidates element configuration parameters from the DOM and external options.
   * @param {Element} element
   * @param {Object} [config]
   * @returns {Object}
   */
  function resolve_config(element, config) {
    config = config || {};
    var options = {
      components: get_text_option(config, 'components', element, 'data-e-components'),
      origin: get_text_option(config, 'origin', element, 'data-e-components-origin'),
      order: get_text_option(config, 'order', element, 'data-e-components-order'),

      component: get_text_option(config, 'component', element, 'data-e-component'),
      src: get_text_option(config, 'src', element, 'data-e-component-src'),
      componentOrder: get_text_option(config, 'componentOrder', element, 'data-e-component-order', 'css,html,js'),
      id: get_text_option(config, 'id', element, 'data-e-component-id'),
      required: get_text_option(config, 'required', element, 'data-e-component-required'),
      fallback: get_text_option(config, 'fallback', element, 'data-e-component-fallback'),
      timeout: get_option(config, 'timeout', element, 'data-e-component-timeout'),

      // A copy of the global map: the options of an instance are public, and changing them must not change it
      files: (config && config.files && typeof config.files === 'object' ? config.files : copy_option(global_config.files)),

      fallbackSrc: get_text_option(config, 'fallbackSrc', element, 'data-e-component-fallback-src'),
      fallbackOrder: get_text_option(config, 'fallbackOrder', element, 'data-e-component-fallback-order')
    };

    if (options.component && !options.id) {
      options.id = options.component;
    }

    return options;
  }

  /**
   * Iteratively traverses up the DOM tree looking for the presence of an attribute.
   * @param {Element} element - Starting element.
   * @param {string} attr_name - Name of the attribute.
   * @returns {string|null}
   */
  function find_nearest_attr(element, attr_name) {
    var current = element;
    while (current) {
      var val = current.getAttribute(attr_name);
      if (val) {
        return val;
      }
      current = current.parentElement;
    }
    return null;
  }

  function find_nearest_origin(element) {
    var origin = find_nearest_attr(element, 'data-e-components-origin');
    if (origin) {
      return normalize_origin(origin);
    }
    var global_origin = global_config.origin;
    if (global_origin) {
      return normalize_origin(global_origin);
    }
    return './';
  }

  function find_nearest_fallback_origin(element) {
    var origin = find_nearest_attr(element, 'data-e-components-fallback-origin');
    return origin ? normalize_origin(origin) : null;
  }

  function find_nearest_fallback_order(element) {
    return find_nearest_attr(element, 'data-e-components-fallback-order');
  }

  function normalize_origin(url) {
    if (!url) return '';
    // The global "origin" can be a URL object
    url = String(url);
    if (url.charAt(url.length - 1) !== '/') {
      return url + '/';
    }
    return url;
  }

  /**
   * Builds a comparable origin ("protocol//host", lowercase, without default ports).
   * @param {string} protocol
   * @param {string} host
   * @returns {string}
   */
  function build_origin(protocol, host) {
    var
      _protocol = (protocol || '').toLowerCase(),
      _host = (host || '').toLowerCase();
    if ((_protocol === 'http:' && /:80$/.test(_host)) || (_protocol === 'https:' && /:443$/.test(_host))) {
      _host = _host.replace(/:\d+$/, '');
    }
    return _protocol + '//' + _host;
  }

  /**
   * Removes what URL parsers ignore before the scheme: leading control characters and spaces, and every tab
   * or line break (" data:" and "da\ta:" are read as "data:").
   * @param {string} url
   * @returns {string}
   */
  function strip_ignored_url_chars(url) {
    var
      text = String(url).replace(/[\t\n\r]/g, ''),
      i = 0;
    while (i < text.length && text.charCodeAt(i) <= 32) {
      i++;
    }
    return text.slice(i);
  }

  /**
   * Resolves the origin of a (possibly relative) URL against the document base.
   * @param {string} url
   * @returns {string}
   */
  function get_url_origin(url) {
    var base = document.baseURI || window.location.href;
    if (typeof URL === 'function') {
      try {
        var parsed = new URL(url, base);
        return build_origin(parsed.protocol, parsed.host);
      } catch (e) {}
    }
    // Without the URL constructor (IE11, where URL is an object) an <a> element resolves it. IE only fills in
    // the parts of a relative URL once its href is assigned again: until then, protocol is ":" and host is empty
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.href = anchor.href;
    var
      protocol = anchor.protocol,
      host = anchor.host,
      text = strip_ignored_url_chars(url);
    // Still unresolved: a relative URL (no scheme, and not "//host") belongs to the page. Any other URL with an
    // empty host (data:, file:, javascript:) keeps its own scheme, so it is never taken as the page's origin
    if ((!host || protocol === ':') && !/^[a-z][a-z0-9+.\-]*:/i.test(text) && !/^[\\\/]{2}/.test(text)) {
      return build_origin(window.location.protocol, window.location.host);
    }
    return build_origin(protocol, host);
  }

  function normalize_allowed_origin(origin) {
    var entry = String(origin).trim();
    if (entry === '*') return entry;
    // Parsed like the target URL, so "https://cdn.example.com:443/" equals "https://cdn.example.com"
    if (typeof URL === 'function') {
      try {
        var parsed = new URL(entry);
        return build_origin(parsed.protocol, parsed.host);
      } catch (e) {}
    }
    // Without the URL constructor (IE11): the scheme and the host, without user information, path or default port
    var parts = /^([a-z][a-z0-9+.\-]*:)\/\/(?:[^\/?#@]*@)?([^\/?#]*)/i.exec(entry);
    if (parts) {
      return build_origin(parts[1], parts[2]);
    }
    return entry.replace(/\/+$/, '').toLowerCase();
  }

  /**
   * Checks the target URL against the optional "allowedOrigins" whitelist.
   * @param {string} url
   * @returns {string|null} Rejected origin, or null when the request is allowed.
   */
  function find_disallowed_origin(url) {
    var allowed = global_config.allowedOrigins;
    if (allowed === null || allowed === undefined) return null;
    if (typeof allowed === 'string') allowed = [allowed];
    if (!Array.isArray(allowed)) allowed = [];

    var
      target_origin = get_url_origin(url),
      page_origin = build_origin(window.location.protocol, window.location.host);
    if (target_origin === page_origin) return null;

    var len = allowed.length;
    for (var i = 0; i < len; i++) {
      if (allowed[i] === null || allowed[i] === undefined) continue;
      var entry = normalize_allowed_origin(allowed[i]);
      if (entry === '*' || entry === target_origin) return null;
    }
    return target_origin;
  }

  /**
   * Removes a failed resource entry so that a later attempt retries the request.
   * Only removes it if the cache still holds that same entry.
   * @param {string} cache_key
   * @param {Object} cache_entry
   */
  function remove_failed_resource(cache_key, cache_entry) {
    if (resource_cache[cache_key] !== cache_entry) return;
    delete resource_cache[cache_key];
    var idx = resource_cache_keys.indexOf(cache_key);
    if (idx > -1) resource_cache_keys.splice(idx, 1);
  }

  /**
   * Adds an entry to the processed order strings cache under strict memory limits.
   * @param {string} key
   * @param {Array} value
   */
  function add_to_parsed_order_cache(key, value) {
    if (!parsed_order_cache[key]) {
      if (parsed_order_cache_keys.length >= MAX_CACHE_ENTRIES) {
        var oldest = parsed_order_cache_keys.shift();
        delete parsed_order_cache[oldest];
      }
      parsed_order_cache_keys.push(key);
    }
    parsed_order_cache[key] = value;
  }

  /**
   * Processes a sequential or parallel loading format.
   * @param {string} order_val
   * @returns {Array}
   */
  function parse_order_string(order_val) {
    if (!order_val) return [];
    if (parsed_order_cache[order_val]) {
      return parsed_order_cache[order_val];
    }

    var
      registered = registered_orders[order_val],
      resolved = registered ? registered : order_val,

      steps = resolved.split(','),
      parsed = [],
      s_len = steps.length;

    for (var i = 0; i < s_len; i++) {
      var step = steps[i].trim();
      if (step) {
        var
          parallel_group = step.split('+'),
          parsed_group = [],
          p_len = parallel_group.length;
        for (var j = 0; j < p_len; j++) {
          var item = parallel_group[j].trim();
          if (item) {
            parsed_group.push(item);
          }
        }
        if (parsed_group.length > 0) {
          parsed.push(parsed_group);
        }
      }
    }
    add_to_parsed_order_cache(order_val, parsed);
    return parsed;
  }

  /**
   * Hands the outcome of a shared request to the instances that were waiting for it.
   * @param {Object} cache_entry
   * @param {Error|null} err
   * @param {string|null} data
   */
  function notify_resource_waiters(cache_entry, err, data) {
    var
      list = cache_entry.callbacks,
      len = list.length;
    cache_entry.callbacks = [];
    for (var i = 0; i < len; i++) {
      try {
        list[i].cb(err, data);
      } catch (ex) {
        console.error('_components: Error processing queued resource callback:', ex);
      }
    }
  }

  /**
   * True when every instance waiting for a shared request has left the DOM.
   * @param {Array} list - Waiters ({cb, is_cancelled}).
   * @returns {boolean}
   */
  function all_waiters_cancelled(list) {
    var len = list.length;
    for (var i = 0; i < len; i++) {
      if (!(list[i].is_cancelled && list[i].is_cancelled())) {
        return false;
      }
    }
    return true;
  }

  function cancelled_error(type, url) {
    var err = new Error('_components: The ' + type.toUpperCase() + ' resource ' + url + ' was discarded because the component that requested it left the DOM.');
    err.type = 'cancelled';
    return err;
  }

  /**
   * Error given to the start() callbacks of an instance destroyed (e.g., removed from the DOM) before it finished.
   * @param {string|null} id
   * @returns {Error}
   */
  function destroyed_error(id) {
    var err = new Error('_components: The instance "' + (id || '(coordinator without ID)') + '" was destroyed before it finished loading; its pending loads were discarded.');
    err.type = 'destroyed';
    return err;
  }

  function is_destroyed_error(err) {
    return !!err && err.type === 'destroyed';
  }

  /**
   * Performs remote request and applies resource associated with a component in a coordinated manner.
   * @param {string} type - Resource type ('css', 'html', 'js').
   * @param {string} url - Destination URL.
   * @param {number} timeout - Maximum timeout duration.
   * @param {Element} element - Component container node.
   * @param {string|null} component_id - Component ID to track execution failures.
   * @param {Function} callback - Callback function.
   * @param {Function} [is_cancelled] - True once the requesting instance has left the DOM: its load is discarded.
   */
  function fetch_and_apply_resource(type, url, timeout, element, component_id, callback, is_cancelled) {
    var
      cache_key = type + ':' + url,
      valid_types = ['css', 'html', 'js'];

    if (valid_types.indexOf(type) === -1) {
      callback(new Error('_components: Unknown resource type: "' + type + '" for URL: ' + url));
      return;
    }

    // Optional whitelist: rejected before touching the cache so the normal failure/fallback flow applies
    var disallowed_origin = find_disallowed_origin(url);
    if (disallowed_origin !== null) {
      callback(new Error('_components: Origin "' + disallowed_origin + '" not allowed for URL: ' + url + '. Add it to "allowedOrigins" to enable it.'));
      return;
    }

    if (type === 'css' && applied_css[cache_key]) {
      return callback(null);
    }
    if (type === 'js' && applied_js[cache_key]) {
      return callback(null);
    }

    if (resource_cache[cache_key]) {
      var entry = resource_cache[cache_key];
      if (entry.status === 'loaded') {
        if (type === 'html') {
          apply_resource_to_dom(type, entry.data, element, component_id, callback);
        } else {
          callback(null);
        }
      } else if (entry.status === 'failed') {
        callback(entry.error);
      } else {
        entry.callbacks.push({
          cb: function(err, data) {
            if (err) return callback(err);
            if (type === 'html') {
              // An instance that left the DOM while waiting keeps its element untouched
              if (is_cancelled && is_cancelled()) return callback(cancelled_error(type, url));
              apply_resource_to_dom(type, data, element, component_id, callback);
            } else {
              callback(null);
            }
          },
          is_cancelled: is_cancelled
        });
      }
      return;
    }

    // Defensive control of maximum cached resource size (prevents duplicate entries)
    if (resource_cache_keys.indexOf(cache_key) === -1) {
      if (resource_cache_keys.length >= MAX_CACHE_ENTRIES) {
        // Evict the oldest entry that is not in flight; if all are loading, the limit is exceeded temporarily
        var keys_len = resource_cache_keys.length;
        for (var k = 0; k < keys_len; k++) {
          var
            candidate_key = resource_cache_keys[k],
            candidate = resource_cache[candidate_key];
          if (!candidate || candidate.status !== 'loading') {
            resource_cache_keys.splice(k, 1);
            delete resource_cache[candidate_key];
            break;
          }
        }
      }
      resource_cache_keys.push(cache_key);
    }

    var cache_entry = {
      status: 'loading',
      data: null,
      error: null,
      callbacks: []
    };
    resource_cache[cache_key] = cache_entry;

    var fail_entry = function(err) {
      cache_entry.status = 'failed';
      cache_entry.error = err;

      callback(err);
      notify_resource_waiters(cache_entry, err, null);
      remove_failed_resource(cache_key, cache_entry);
    };

    _http({
      method: 'GET',
      url: url,
      timeout: timeout,
      onSuccess: function(response_text, xhr) {
        // The browser follows redirects on its own: the final URL must pass the same whitelist
        var
          final_url = xhr && typeof xhr.responseURL === 'string' ? xhr.responseURL : '',
          redirected_origin = final_url ? find_disallowed_origin(final_url) : null;
        if (redirected_origin !== null) {
          fail_entry(new Error('_components: Origin "' + redirected_origin + '" (reached through a redirect) not allowed for URL: ' + url + '. Add it to "allowedOrigins" to enable it.'));
          return;
        }

        cache_entry.data = response_text;
        var initiator_cancelled = !!(is_cancelled && is_cancelled());

        if (type === 'html') {
          if (initiator_cancelled) {
            // Its element is not touched, but the HTML stays cached for the instances waiting for it
            cache_entry.status = 'loaded';
            callback(cancelled_error(type, url));
            notify_resource_waiters(cache_entry, null, response_text);
            return;
          }
          apply_resource_to_dom(type, response_text, element, component_id, function(err) {
            if (!err) {
              cache_entry.status = 'loaded';
            } else {
              cache_entry.status = 'failed';
              cache_entry.error = err;
            }
            callback(err);
            notify_resource_waiters(cache_entry, err, response_text);
            if (err) remove_failed_resource(cache_key, cache_entry);
          });
        } else {
          // CSS and JS are applied once per URL for every instance: if all the instances that asked for
          // it have left the DOM, it is not applied nor marked as applied, and it leaves the cache so
          // that a later load requests it again
          if (initiator_cancelled && all_waiters_cancelled(cache_entry.callbacks)) {
            var discarded = cancelled_error(type, url);
            cache_entry.status = 'failed';
            cache_entry.error = discarded;
            remove_failed_resource(cache_key, cache_entry);
            callback(discarded);
            notify_resource_waiters(cache_entry, discarded, null);
            return;
          }
          apply_resource_to_dom(type, response_text, element, component_id, function(err) {
            if (!err) {
              cache_entry.status = 'loaded';
              if (type === 'css') applied_css[cache_key] = true;
              if (type === 'js') applied_js[cache_key] = true;
            } else {
              cache_entry.status = 'failed';
              cache_entry.error = err;
            }
            callback(err);
            notify_resource_waiters(cache_entry, err, response_text);
            if (err) remove_failed_resource(cache_key, cache_entry);
          });
        }
      },
      onError: fail_entry
    });
  }

  function apply_resource_to_dom(type, data, element, component_id, callback) {
    var is_applied = false;
    try {
      if (type === 'css') {
        var style = document.createElement('style');
        style.textContent = data;
        document.head.appendChild(style);
        is_applied = true;
      } else if (type === 'html') {
        var template = document.createElement('template');
        if ('content' in template) {
          template.innerHTML = data;
          element.innerHTML = '';
          element.appendChild(document.importNode(template.content, true));
        } else {
          var div = document.createElement('div');
          div.innerHTML = data;
          element.innerHTML = '';
          while (div.firstChild) {
            element.appendChild(div.firstChild);
          }
        }
        is_applied = true;
      } else {
        var
          script = document.createElement('script'),
          wrapped_data = data,
          token = null;

        // Wrap JS code in a try-catch block while maintaining scope compatibility
        if (component_id) {
          token = String(++script_run_seq);
          script_runs[token] = {};
          var
            safe_component_id = component_id
              .replace(/\\/g, '\\\\')
              .replace(/'/g, "\\'")
              .replace(/\r/g, '\\r')
              .replace(/\n/g, '\\n')
              .replace(new RegExp('[' + String.fromCharCode(0x2028, 0x2029) + ']', 'g'), function (c) { return '\\u' + c.charCodeAt(0).toString(16); }),
            run_hook = "window['" + script_run_hook + "']('" + token + "',";
          // The start marker shares the line of "try {", so the component keeps its line numbers
          wrapped_data = run_hook + "0);try {\n" + data + "\n}\n" +
            "catch(e) {\n" +
            "  if (e === null || (typeof e !== 'object' && typeof e !== 'function')) { e = new Error(String(e)); }\n" +
            "  try { e." + random_errors_id + " = '" + safe_component_id + "'; e.name = '" + safe_component_id + "'; } catch (_e_tag) {}\n" +
            "  " + run_hook + "2,e);\n" +
            "  throw e;\n" +
            "}\n" + run_hook + "1);";
        }

        var finish = function() {
          if (token) {
            finish_script(token, callback);
          } else {
            callback(null);
          }
        };

        // Inline execution is synchronous: parse errors raised meanwhile belong to this script
        var run_inline = function(inline_script) {
          inline_script.textContent = wrapped_data;
          inline_script_token = token;
          try {
            document.head.appendChild(inline_script);
          } finally {
            inline_script_token = null;
          }
          if (inline_script.parentNode) {
            inline_script.parentNode.removeChild(inline_script);
          }
        };

        if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          var
            blob = new Blob([wrapped_data], { type: 'application/javascript' }),
            blob_url = URL.createObjectURL(blob);

          if (token) { pending_script_urls[blob_url] = token; }
          script.src = blob_url;

          script.onload = function() {
            URL.revokeObjectURL(blob_url);
            delete pending_script_urls[blob_url];
            if (script.parentNode) {
              script.parentNode.removeChild(script);
            }
            finish();
          };

          script.onerror = function() {
            URL.revokeObjectURL(blob_url);
            delete pending_script_urls[blob_url];
            if (script.parentNode) {
              script.parentNode.removeChild(script);
            }
            // Fallback contingency in case of Content Security Policy (CSP) blockages
            try {
              run_inline(document.createElement('script'));
              finish();
            } catch (fallback_err) {
              if (token) { delete script_runs[token]; }
              callback(new Error('_components: Failed to interpret JS resource asynchronously (even with fallback). Details: ' + fallback_err.message));
            }
          };

          document.head.appendChild(script);
        } else {
          run_inline(script);
          finish();
        }
      }
    } catch (e) {
      callback(e);
      return;
    }
    // Outside the "try": an error of what runs next is not an error of this resource
    if (is_applied) callback(null);
  }

  /**
   * Index of the orchestration step that declares a name, or -1.
   * @param {Array} parsed_order
   * @param {string} id
   * @returns {number}
   */
  function step_index_of(parsed_order, id) {
    var s_len = parsed_order.length;
    for (var i = 0; i < s_len; i++) {
      var
        group = parsed_order[i],
        g_len = group.length;
      for (var j = 0; j < g_len; j++) {
        if (group[j] === id) {
          return i;
        }
      }
    }
    return -1;
  }

  /**
   * Follows what waits for what, from "node" until the component "target" is reached: a component waits for its
   * dependencies (waiting_on), and a coordinator for the children and sub-coordinators that it has started and
   * that have not finished yet (_pending), so a cycle can go through coordinators at any depth.
   * @param {string|Object} node - ID of a component or coordinator, or a coordinator instance (also without ID).
   * @param {string} target - ID of the component that would wait.
   * @param {Array} seen - Nodes already visited.
   * @returns {Array|null} Nodes from "node" to "target", or null when "target" is not reached.
   */
  function find_wait_path(node, target, seen) {
    if (node === target) {
      return [node];
    }
    var
      is_id = typeof node === 'string',
      inst = is_id ? instances[node] : node,
      edges = [];
    if (seen.indexOf(inst || node) !== -1) {
      return null;
    }
    seen.push(inst || node);
    if (is_id && waiting_on[node]) {
      for (var dep in waiting_on[node].deps) {
        edges.push(dep);
      }
    }
    if (inst && !inst.emitter && inst._pending) {
      edges = edges.concat(inst._pending);
    }
    for (var i = 0; i < edges.length; i++) {
      var path = find_wait_path(edges[i], target, seen);
      if (path) {
        path.unshift(is_id ? node : (node.id || '(coordinator without ID)'));
        return path;
      }
    }
    return null;
  }

  function remove_pending(coordinator, item) {
    var idx = coordinator._pending.indexOf(item);
    if (idx > -1) {
      coordinator._pending.splice(idx, 1);
    }
  }

  /**
   * Makes the components that are waiting for a dependency fail when it leaves the registry.
   * @param {string} id
   */
  function fail_waiters_of(id) {
    var waiting = [];
    for (var key in waiting_on) {
      if (has_own.call(waiting_on[key].deps, id)) {
        waiting.push(waiting_on[key]);
      }
    }
    for (var i = 0; i < waiting.length; i++) {
      try {
        waiting[i].on_gone(id);
      } catch (e) {
        console.error('_components: Error failing a component that required "' + id + '":', e);
      }
    }
  }

  /**
   * Makes the components whose wait has become circular fail. A component looks for cycles when it starts waiting,
   * but a coordinator that reuses an instance that already exists starts waiting for it later, without that
   * instance evaluating its dependencies again: a cycle closed by that wait is only found here.
   */
  function fail_circular_waits() {
    var ids = [];
    for (var key in waiting_on) {
      ids.push(key);
    }
    for (var i = 0; i < ids.length; i++) {
      var entry = waiting_on[ids[i]];
      // It may have stopped waiting because an earlier one failed
      if (!entry) continue;
      for (var dep in entry.deps) {
        var cycle = find_wait_path(dep, ids[i], []);
        if (cycle) {
          cycle.unshift(ids[i]);
          try {
            entry.on_cycle(cycle);
          } catch (e) {
            console.error('_components: Error failing the circular wait of "' + ids[i] + '":', e);
          }
          break;
        }
      }
    }
  }

  /**
   * Waits until the required components are ready.
   * @param {string} required_str - IDs separated by commas or spaces.
   * @param {Object} [parent_coordinator] - Coordinator that created the component.
   * @param {string} own_id - ID of the waiting component.
   * @param {Function} on_ready
   * @param {Function} on_failure
   * @returns {Function|null} Cancels the wait.
   */
  function evaluate_dependencies(required_str, parent_coordinator, own_id, on_ready, on_failure) {
    if (!required_str || required_str === 'true' || required_str === 'false') {
      on_ready();
      return null;
    }

    var
      dep_ids = required_str.split(/[\s,]+/),
      pending_set = Object.create(null),
      has_active_deps = false,
      len = dep_ids.length,
      // The order lists component names and "required" lists IDs (the same unless data-e-component-id is set);
      // the coordinator knows in which step each of those IDs will be created
      parsed_order = parent_coordinator && parent_coordinator.options && parent_coordinator.options.order ? parse_order_string(parent_coordinator.options.order) : null,
      step_of_id = parsed_order && parent_coordinator._step_of_id ? parent_coordinator._step_of_id : null,
      current_step = parsed_order && typeof parent_coordinator._current_step === 'number' ? parent_coordinator._current_step : null;

    for (var i = 0; i < len; i++) {
      var clean_id = dep_ids[i].trim();
      if (clean_id) {
        var
          exists_globally = !!(instances[clean_id] || component_states[clean_id]),
          id_step = step_of_id && has_own.call(step_of_id, clean_id) ? step_of_id[clean_id] : -1,
          step = id_step !== -1 ? id_step : (parsed_order ? step_index_of(parsed_order, clean_id) : -1);

        if (!exists_globally) {
          if (step === -1) {
            on_failure(new Error('_components: Invalid configuration: Dependency "' + clean_id + '" has not been registered or declared in the orchestration.'));
            return null;
          }
          // Its step only starts after this component's step has finished
          if (current_step !== null && step > current_step) {
            on_failure(new Error('_components: Invalid configuration: Dependency "' + clean_id + '" is declared in a later step of the orchestration and can never be ready.'));
            return null;
          }
          // Its step has finished, and no component has that ID (no element with that name, an element with
          // another data-e-component-id, or a component that was destroyed)
          if (current_step !== null && step < current_step) {
            on_failure(new Error('_components: Dependency "' + clean_id + '" is declared in an earlier step of the orchestration, but no component has that ID (the order uses names; "required" uses IDs), so it can never be ready.'));
            return null;
          }
          // Same step, but none of its elements will have that ID: the name has no element, or its element
          // sets another data-e-component-id
          if (current_step !== null && step_of_id && id_step === -1) {
            on_failure(new Error('_components: Invalid configuration: Dependency "' + clean_id + '" is declared in the same step of the orchestration, ' +
              'but no element of that step has that ID (the element is missing, or it sets another data-e-component-id; "required" uses IDs), so it can never be ready.'));
            return null;
          }
        }

        pending_set[clean_id] = true;
        has_active_deps = true;
      }
    }

    if (!has_active_deps) {
      on_ready();
      return null;
    }

    // A dependency that waits, directly or through others, for this component can never be ready. That includes
    // the coordinators that wait for it: its own one, and the ones above it
    if (own_id) {
      for (var dep in pending_set) {
        var cycle = find_wait_path(dep, own_id, []);
        if (cycle) {
          cycle.unshift(own_id);
          on_failure(new Error('_components: Invalid configuration: Circular dependency: ' + cycle.join(' -> ') + '.'));
          return null;
        }
      }
    }

    var
      settled = false,
      entry = { deps: pending_set, on_gone: on_gone, on_cycle: on_cycle };

    // The wait ends before on_ready/on_failure run: they change states synchronously, and this observer
    // must not receive the notifications of its own component
    function settle() {
      settled = true;
      cleanup();
    }

    function check_states() {
      if (settled) return;
      var still_waiting = false;
      for (var id in pending_set) {
        if (has_own.call(pending_set, id)) {
          var state = component_states[id];
          if (state === 'failed') {
            settle();
            on_failure(new Error('_components: Critical failure propagated from required dependency: ' + id));
            return;
          }
          // A dependency that has been ready is satisfied, even if it later leaves the registry
          if (state === 'ready') {
            delete pending_set[id];
          } else {
            still_waiting = true;
          }
        }
      }
      if (!still_waiting) {
        settle();
        on_ready();
      }
    }

    function on_gone(id) {
      if (settled) return;
      settle();
      on_failure(new Error('_components: Required dependency "' + id + '" was destroyed before it was ready.'));
    }

    // The wait became circular after it started (see fail_circular_waits)
    function on_cycle(cycle) {
      if (settled) return;
      settle();
      on_failure(new Error('_components: Invalid configuration: Circular dependency: ' + cycle.join(' -> ') + '.'));
    }

    function on_state_update() {
      check_states();
    }

    function cleanup() {
      main._unregisterStateObserver(on_state_update);
      if (own_id && waiting_on[own_id] === entry) {
        delete waiting_on[own_id];
      }
    }

    if (own_id) {
      waiting_on[own_id] = entry;
    }
    main._registerStateObserver(on_state_update);
    check_states();

    return settle;
  }

  function EventEmitter() {
    this.listeners = Object.create(null);
  }
  EventEmitter.prototype.on = function(event, callback) {
    if (typeof callback !== 'function') {
      console.error('_components: The listener of "' + event + '" is not a function; it was not added:', callback);
      return;
    }
    if (!this.listeners[event]) {
      this.listeners[event] = [];
    }
    this.listeners[event].push(callback);
  };
  // Without a callback, every listener of the event is removed
  EventEmitter.prototype.off = function(event, callback) {
    var list = this.listeners[event];
    if (!list) return;
    if (callback === undefined) {
      delete this.listeners[event];
      return;
    }
    for (var i = list.length - 1; i >= 0; i--) {
      var cb = list[i];
      if (cb === callback || cb._original_callback === callback) {
        list.splice(i, 1);
      }
    }
  };
  EventEmitter.prototype.once = function(event, callback) {
    if (typeof callback !== 'function') {
      this.on(event, callback);
      return;
    }
    var
      self = this,
      wrapper = function (data) {
        self.off(event, wrapper);
        callback(data);
      };
    wrapper._is_once = true;
    wrapper._original_callback = callback;
    this.on(event, wrapper);
  };
  // A listener that throws stops neither the others nor who emits: its error goes to the console
  EventEmitter.prototype.emit = function(event, data) {
    var list = this.listeners[event];
    if (list) {
      var
        snapshot = list.slice(0),
        len = snapshot.length;
      for (var i = 0; i < len; i++) {
        try {
          snapshot[i](data);
        } catch (e) {
          console.error('_components: Error in a listener of "' + event + '":', e);
        }
      }
    }
  };

  function resolve_unique_id(id) {
    var resolved_id = id;
    if (instances[resolved_id]) {
      if (!component_counters[id]) {
        component_counters[id] = 0;
      }
      // Deterministic loop to guarantee uniqueness and full integrity of the instance tree
      while (instances[resolved_id]) {
        component_counters[id]++;
        resolved_id = id + '_' + component_counters[id];
      }
      console.warn('_components: Duplicate ID detected for "' + id + '". Automatically registered as "' + resolved_id + '". Events sent to the original ID "' + id + '" will not reach this instance.');
    }
    return resolved_id;
  }

  // Instances registered for an element: kept in the element itself, so that finding them does not go through the
  // whole registry (WeakMap is missing in IE10)
  function registered_instances_of(element) {
    return (element[element_instances_key] || []).filter(function(instance) {
      return instances[instance.id] === instance;
    });
  }

  function has_registered_instance(element) {
    return registered_instances_of(element).length > 0;
  }

  function register_instance(resolved_id, instance) {
    var others = registered_instances_of(instance.element);
    for (var i = 0; i < others.length; i++) {
      var
        other = others[i],
        key = other.id;
      // Only an instance of the same kind is replaced: a node that is both a component and a coordinator
      // keeps its loaded component when its coordinator is registered (coordinators have no emitter)
      if (!!other.emitter === !!instance.emitter) {
        if (component_states[key] === 'loading' || component_states[key] === 'pending' || component_states[key] === 'loading-fallback') {
          report_failure(key, new Error('Its element was initialized again before it finished loading.'));
          component_states[key] = 'failed';
          main._notifyStateChange(key, 'failed');
        }
        other._destroy(true);
      }
    }

    Object.defineProperty(instance.element, element_instances_key, {
      value: registered_instances_of(instance.element).concat(instance),
      configurable: true
    });
    instances[resolved_id] = instance;
    component_states[resolved_id] = 'pending';
  }

  /**
   * The text of a failure, for a message. The JS of a component can throw any value, also one that has no text or that
   * fails when it is read (a revoked Proxy): this function never throws.
   * @param {*} err
   * @returns {string}
   */
  function error_message(err) {
    try { return String((err && err.message) || err); }
    catch (no_text) {
      try { return Object.prototype.toString.call(err); }
      catch (no_type) { return '[unknown error]'; }
    }
  }

  /**
   * Every component or coordinator that fails says it in the console, with or without "error" listeners.
   * @param {string} id
   * @param {Error} err
   * @param {string} [url] - Resource that caused it.
   * @param {string} [fallback] - Component that will replace it.
   */
  function report_failure(id, err, url, fallback) {
    var message = error_message(err).replace(/^_components: /, '');
    if (url && message.indexOf(url) === -1) {
      message = url + ': ' + message;
    }
    if (fallback) {
      console.warn('_components: "' + id + '" failed, loading its fallback "' + fallback + '". ' + message);
    } else {
      console.error('_components: "' + id + '" failed. ' + message);
    }
  }

  function flush_queue(target_id, instance) {
    // The queue belongs to the registered instance: one that has left the registry must not empty it
    if (instances[target_id] !== instance) return;
    var queue = event_queues[target_id];
    if (!queue || queue.length === 0) return;

    var temp_queue = queue.slice(0);
    delete event_queues[target_id];

    var len = temp_queue.length;
    for (var i = 0; i < len; i++) {
      if (!instances[target_id] || instances[target_id] !== instance) {
        console.warn('_components: flushQueue aborted for "' + target_id + '": the instance was destroyed during dispatch.');
        break;
      }
      instance.emitter.emit(temp_queue[i].event, temp_queue[i].data);
    }
  }

  // --- CENTRALIZED DOM AND MUTATION OBSERVER HANDLING ---

  function ensure_global_observer_started() {
    if (global_observer) return;

    var target = document.body || document.documentElement;
    if (!target) return;

    global_observer = new MutationObserver(function() {
      var
        snapshot = observed_instances.slice(0),
        len = snapshot.length,
        detached = [];
      for (var i = 0; i < len; i++) {
        var item = snapshot[i];
        if (item && item.element) {
          var connected = typeof item.element.isConnected !== 'undefined'
            ? item.element.isConnected
            : document.documentElement.contains(item.element);
          if (!connected) {
            detached.push(item.instance);
          }
        }
      }
      destroy_all(detached);
    });

    global_observer.observe(target, { childList: true, subtree: true });
  }

  /**
   * Destroys several instances. All of them count as destroyed before the first one is: destroying one runs
   * callbacks (components that waited for it fail, abandoned loads notify their callers) that must not start
   * new loads in the others, such as the next step of a coordinator that is leaving the DOM too.
   * @param {Array} list
   * @param {boolean} [is_reset]
   */
  function destroy_all(list, is_reset) {
    var len = list.length, i;
    for (i = 0; i < len; i++) {
      if (list[i]) {
        list[i]._destroyed = true;
      }
    }
    for (i = 0; i < len; i++) {
      if (list[i] && typeof list[i]._destroy === 'function') {
        try {
          list[i]._destroy(is_reset);
        } catch (e) {
          console.error('_components: Error destroying an instance:', e);
        }
      }
    }
  }

  function stop_global_observer() {
    if (global_observer) {
      global_observer.disconnect();
      global_observer = null;
    }
    observed_instances = []; // Clear references to allow Garbage Collection (GC)
  }

  function setup_observer(element, instance) {
    if (typeof MutationObserver === 'undefined') return;

    observed_instances.push({
      element: element,
      instance: instance
    });

    ensure_global_observer_started();
  }

  function remove_observer(instance) {
    var len = observed_instances.length;
    for (var i = 0; i < len; i++) {
      if (observed_instances[i].instance === instance) {
        observed_instances.splice(i, 1);
        break;
      }
    }
    if (observed_instances.length === 0) {
      stop_global_observer();
    }
  }

  // --- COMPONENT INSTANTIATION ---

  function create_component_instance(element, config, parent_coordinator) {
    var
      options = resolve_config(element, config),
      id = options.id,
      component_name = options.component,
      final_id = resolve_unique_id(id),
    instance = {
      id: final_id,
      element: element,
      options: options,
      emitter: new EventEmitter(),
      _cleanups: [],
      on: function(event, callback) {
        if (is_destroyed()) {
          console.warn('_components: Attempt to call "on" on a destroyed or unmounted instance with ID: "' + final_id + '".');
          return;
        }
        this.emitter.on(event, callback);
      },
      off: function(event, callback) {
        if (is_destroyed()) {
          console.warn('_components: Attempt to call "off" on a destroyed or unmounted instance with ID: "' + final_id + '".');
          return;
        }
        this.emitter.off(event, callback);
      },
      once: function(event, callback) {
        if (is_destroyed()) {
          console.warn('_components: Attempt to call "once" on a destroyed or unmounted instance with ID: "' + final_id + '".');
          return;
        }
        this.emitter.once(event, callback);
      },
      emit: function(event, data) {
        if (is_destroyed()) {
          console.warn('_components: Attempt to call "emit" on a destroyed or unmounted instance with ID: "' + final_id + '".');
          return;
        }
        this.emitter.emit(event, data);
      },
      status: function() {
        // A destroyed instance has no state, even if a new instance has taken its ID
        return (!instance._destroyed && component_states[final_id]) || 'pending';
      },
      _destroy: function(is_reset) {
        if (instances[final_id] !== this) {
          remove_observer(this);
          return;
        }
        if (!is_reset && document.documentElement.contains(element)) {
          console.warn('_components: Internal unmount cycle (_destroy) invoked for ID "' + final_id + '" while the node remains attached to the DOM tree.');
        }
        remove_observer(this);

        if (this._cleanups) {
          for (var i = 0; i < this._cleanups.length; i++) {
            try {
              this._cleanups[i]();
            } catch (e) {
              console.error('_components: Error processing component cleanup during destruction:', e);
            }
          }
          this._cleanups = [];
        }

        // Marked before leaving the registry: a load still in progress is discarded (its JS does not run and
        // neither the DOM nor its state change) and the callbacks given to start() receive a "destroyed" error
        this._destroyed = true;
        main._unregisterInstance(final_id);
        if (abandon_load) {
          abandon_load();
        }
      }
    };

    register_instance(final_id, instance);

    var is_destroyed = function() {
      return !instances[final_id] || instances[final_id] !== instance;
    };

    var
      // Set while a load started by start() is in progress: discards it (see _destroy)
      abandon_load = null,
      // Callbacks ({on_ready, on_failure}) of the start() calls made while the load was already in progress. They are
      // not listeners of the emitter: .off() must not remove them, nor a "ready" listener delay them.
      load_waiters = [],
      is_cancelled = function() {
        return !!instance._destroyed;
      };

    // Returns the callbacks that were waiting
    function end_load() {
      var waiters = load_waiters;
      abandon_load = null;
      load_waiters = [];
      return waiters;
    }

    function notify_load_waiters(waiters, name, err) {
      for (var i = 0; i < waiters.length; i++) {
        if (!waiters[i][name]) continue;
        try {
          waiters[i][name](err);
        } catch (e) {
          console.error('_components: Error in a callback of the component "' + final_id + '":', e);
        }
      }
    }

    setup_observer(element, instance);

    instance.start = function(on_ready, on_failure) {
      if (instance._destroyed) {
        if (on_failure) on_failure(destroyed_error(final_id));
        return;
      }
      var state = component_states[final_id];
      if (state === 'ready') {
        if (on_ready) on_ready();
        return;
      }
      if (state === 'loading' || state === 'loading-fallback') {
        load_waiters.push({ on_ready: on_ready, on_failure: on_failure });
        return;
      }
      if (state === 'failed') {
        if (on_failure) {
          on_failure(new Error('_components: The component with ID "' + final_id + '" is in a failed state.'));
        }
        return;
      }

      var
        original_placeholder = element.cloneNode(true),
        timeout = parse_timeout(options.timeout, global_config.timeout),
        // Before the first request nothing can have touched the element
        has_requested = false;

      // Ends the load of an instance that has been destroyed without touching its state, the DOM or its
      // emitter: only the callbacks given to start() are told, once, with a "destroyed" error
      function abandon() {
        if (abandon_load !== abandon) return;
        notify_load_waiters([{ on_failure: on_failure }].concat(end_load()), 'on_failure', destroyed_error(final_id));
      }
      abandon_load = abandon;

      component_states[final_id] = 'loading';
      main._notifyStateChange(final_id, 'loading');
      // A state observer may have destroyed it meanwhile
      if (instance._destroyed) {
        abandon();
        return;
      }

      var resolved_src = options.src;
      if (!resolved_src) {
        var comp_path = component_name || options.id || '';
        resolved_src = (options.origin ? normalize_origin(options.origin) : find_nearest_origin(element)) + comp_path + '/';
      }
      resolved_src = normalize_origin(resolved_src);

      var
        steps = parse_order_string(options.componentOrder),
        current_step = 0;

      function run_step() {
        if (instance._destroyed) {
          abandon();
          return;
        }
        if (current_step >= steps.length) {
          var waiters = end_load();
          component_states[final_id] = 'ready';
          main._notifyStateChange(final_id, 'ready');

          flush_queue(final_id, instance);

          instance.emit('ready');
          notify_load_waiters(waiters, 'on_ready');
          if (on_ready) on_ready();
          return;
        }

        var
          group = steps[current_step],
          count = group.length,
          finished = 0,
          failed = false,
          step_error = null,
          step_error_url = null;

        has_requested = true;

        function next(err, resource_type, resolved_url) {
          finished++;
          // Destroyed meanwhile: the rest of its resources are discarded without warnings
          if (instance._destroyed) {
            abandon();
            return;
          }
          if (err) {
            if (resource_type === 'js') {
              failed = true;
              step_error = err;
              step_error_url = resolved_url;
            } else {
              console.warn('_components: Non-critical resource "' + resource_type + '" failed at ' + resolved_url + '. Initiating UI degradation: ' + error_message(err));
            }
          }
          if (finished === count) {
            if (failed) {
              handle_failure(step_error, step_error_url);
            } else {
              current_step++;
              run_step();
            }
          }
        }

        for (var i = 0; i < count; i++) {
          var
            type = group[i].toLowerCase(),
            url = resolved_src + (options.files && typeof options.files[type] === 'string' ? options.files[type] : '.' + type);

          (function(t, u) {
            fetch_and_apply_resource(t, u, timeout, element, final_id, function(err) {
              next(err, t, u);
            }, is_cancelled);
          })(type, url);
        }
      }

      function handle_failure(err, url) {
        if (instance._destroyed) {
          abandon();
          return;
        }
        if (options.fallback) {
          report_failure(final_id, err, url, options.fallback);
          component_states[final_id] = 'loading-fallback';
          main._notifyStateChange(final_id, 'loading-fallback');

          var
            inherited_listeners = instance.emitter ? instance.emitter.listeners : null,
            saved_event_queue = event_queues[final_id] ? event_queues[final_id].slice(0) : null;

          remove_observer(instance);
          // Hand-over: the fallback takes the same ID, so the components waiting for it keep waiting
          main._unregisterInstance(final_id, true);

          // "fallbackSrc" is the fallback's own folder (like "src"); a coordinator's fallback origin is a base
          // folder (like "origin"), so the fallback component name is appended to it.
          var
            nearest_fallback_origin = options.fallbackSrc ? null : find_nearest_fallback_origin(element),
            resolved_fallback_src = options.fallbackSrc || (nearest_fallback_origin ? nearest_fallback_origin + options.fallback + '/' : null),
            resolved_fallback_order = options.fallbackOrder || find_nearest_fallback_order(element) || 'css,html,js',
            fallback_config = {
              component: options.fallback,
              id: final_id,
              componentOrder: resolved_fallback_order,
              src: resolved_fallback_src,
              // null (not undefined) stops the fallback from reading the element's fallback attributes again,
              // which would retry the same fallback endlessly if it also fails
              fallback: null,
              fallbackSrc: null,
              fallbackOrder: null,
              // Options passed to _components(el, options) also apply to the fallback
              files: options.files,
              timeout: options.timeout,
              origin: options.origin
            },
            fallback_inst = create_component_instance(element, fallback_config, parent_coordinator);

          if (saved_event_queue && saved_event_queue.length > 0) {
            event_queues[final_id] = saved_event_queue;
          }

          var lifecycle_events = Object.create(null);
          lifecycle_events.ready = true;
          lifecycle_events.error = true;
          if (inherited_listeners) {
            for (var ev in inherited_listeners) {
              if (has_own.call(inherited_listeners, ev) && !lifecycle_events[ev]) {
                var fns = inherited_listeners[ev];
                for (var k = 0; k < fns.length; k++) {
                  var fn = fns[k];
                  if (fn && fn._is_once) {
                    fallback_inst.emitter.once(ev, fn._original_callback);
                  } else {
                    fallback_inst.emitter.on(ev, fn);
                  }
                }
              }
            }
          }

          fallback_inst.start(function() {
            var waiters = end_load();
            instance.emitter.emit('ready', { replacedBy: fallback_inst });
            notify_load_waiters(waiters, 'on_ready');
            if (on_ready) on_ready();
          }, function(fallback_err) {
            // The fallback was destroyed before it finished: this load is discarded with it
            if (fallback_inst._destroyed) {
              abandon();
              return;
            }
            // The fallback instance already set "failed" and emitted its own "error"
            terminate_with_error(fallback_err, null, true);
          });
        } else {
          terminate_with_error(err, url);
        }
      }

      function terminate_with_error(err, url, reported_by_fallback) {
        if (instance._destroyed) {
          abandon();
          return;
        }
        var waiters = end_load();
        if (!reported_by_fallback) {
          report_failure(final_id, err, url);
          component_states[final_id] = 'failed';
          main._notifyStateChange(final_id, 'failed');
        }

        if (event_queues[final_id]) {
          delete event_queues[final_id];
        }

        // An element that is still as it was keeps its nodes, with their listeners, their focus and what the
        // user has typed
        if (has_requested && !element.isEqualNode(original_placeholder)) {
          element.innerHTML = '';

          var
            attrs_to_remove = [],
            current_attrs = element.attributes;
          for (var idx = 0; idx < current_attrs.length; idx++) {
            attrs_to_remove.push(current_attrs[idx].name);
          }
          for (var idx = 0; idx < attrs_to_remove.length; idx++) {
            element.removeAttribute(attrs_to_remove[idx]);
          }

          var orig_attrs = original_placeholder.attributes;
          for (var a = 0; a < orig_attrs.length; a++) {
            element.setAttribute(orig_attrs[a].name, orig_attrs[a].value);
          }

          while (original_placeholder.firstChild) {
            element.appendChild(original_placeholder.firstChild);
          }
        }

        // Dual error notification (ensures both fallback and original listeners receive it)
        var active_inst = instances[final_id];
        if (!reported_by_fallback && active_inst && active_inst !== instance) {
          active_inst.emitter.emit('error', err);
        }
        instance.emitter.emit('error', err);

        notify_load_waiters(waiters, 'on_failure', err);
        if (on_failure) on_failure(err);
      }

      var cancel_deps = evaluate_dependencies(options.required, parent_coordinator, final_id, function() {
        run_step();
      }, function(err) {
        terminate_with_error(err);
      });

      if (cancel_deps) {
        instance._cleanups.push(cancel_deps);
      }
    };

    return instance;
  }

  // --- COORDINATOR INSTANTIATION ---

  function scan_direct_subcoordinators(root) {
    var
      all_sub_coords = root.querySelectorAll('[data-e-components]'),
      direct = [],
      len = all_sub_coords.length;
    for (var i = 0; i < len; i++) {
      var
        el = all_sub_coords[i],
        current = el.parentElement;
      while (current && current !== root) {
        if (current.hasAttribute('data-e-components')) {
          break;
        }
        current = current.parentElement;
      }
      if (current === root) {
        direct.push(el);
      }
    }
    return direct;
  }

  function create_coordinator_instance(element, config) {
    var
      options = resolve_config(element, config),
      coordinator_id = options.components || null,
      final_id = coordinator_id ? resolve_unique_id(coordinator_id) : null,

      is_starting = false,
      start_callbacks = [],

    instance = {
      id: final_id,
      element: element,
      options: options,
      // Children (IDs) and sub-coordinators (instances) that it has started and is still waiting for
      _pending: [],
      _destroy: function(is_reset) {
        if (final_id && instances[final_id] !== this) {
          remove_observer(this);
          return;
        }
        remove_observer(this);
        // Its orchestration stops before the next step, and its state is not written again
        this._destroyed = true;
        if (final_id) {
          main._unregisterInstance(final_id);
        }
      },
      start: function(on_finished) {
        if (instance._destroyed) {
          if (on_finished) on_finished(destroyed_error(final_id));
          return;
        }
        if (final_id && component_states[final_id] === 'ready') {
          if (on_finished) on_finished();
          return;
        }
        if (is_starting) {
          if (on_finished) start_callbacks.push(on_finished);
          return;
        }
        is_starting = true;
        if (!final_id) { Object.defineProperty(element, element_started_key, { value: true, configurable: true }); }
        if (on_finished) start_callbacks.push(on_finished);

        if (final_id) {
          component_states[final_id] = 'loading';
          main._notifyStateChange(final_id, 'loading');
        }

        function finish_coordinator(err) {
          is_starting = false;
          instance._pending = [];
          // A destroyed coordinator has no state any more: its callers get a "destroyed" error
          if (instance._destroyed) {
            err = destroyed_error(final_id);
          } else if (final_id) {
            if (err) report_failure(final_id, err);
            component_states[final_id] = err ? 'failed' : 'ready';
            main._notifyStateChange(final_id, component_states[final_id]);
          }
          var list = start_callbacks;
          start_callbacks = [];
          var len = list.length;
          for (var i = 0; i < len; i++) {
            try {
              list[i](err);
            } catch (e) {
              console.error('_components: Error in finalized coordinator callback:', e);
            }
          }
        }

        function scan_and_init_subcoordinators(root, done) {
          var
            sub_coords = scan_direct_subcoordinators(root),
            total = sub_coords.length;
          if (total === 0) return done();

          var
            initialized = 0,
            critical_failed = null;

          for (var i = 0; i < total; i++) {
            var coordinator_inst = create_coordinator_instance(sub_coords[i], null);
            instance._pending.push(coordinator_inst);

            (function(coord) {
              coord.start(function(coord_err) {
                var settle = function(err) {
                  remove_pending(instance, coord);
                  initialized++;
                  if (err && !critical_failed) {
                    critical_failed = err;
                  }
                  if (initialized === total) {
                    done(critical_failed);
                  }
                };
                // Destroyed before it finished: not a failure, and nothing else starts inside it
                if (is_destroyed_error(coord_err)) {
                  settle(null);
                  return;
                }
                // Then its own free sub-coordinators (not inside its child components)
                start_free_subcoordinators(coord.element, function(sub_err) {
                  settle(coord_err || sub_err);
                }, instance);
              });
            })(coordinator_inst);
          }
        }

        function scan_direct_children() {
          var
            all_descendants = element.querySelectorAll('[data-e-component]'),
            direct = [],
            len = all_descendants.length;
          for (var i = 0; i < len; i++) {
            var
              el = all_descendants[i],
              current = el.parentElement;
            while (current && current !== element) {
              if (current.hasAttribute('data-e-components')) {
                break;
              }
              current = current.parentElement;
            }
            if (current === element) {
              direct.push(el);
            }
          }
          return direct;
        }

        var
          direct_children_nodes = scan_direct_children(),
          order_steps = parse_order_string(options.order),
          current_step = 0;

        // The first direct child with that name (data-e-component)
        function find_child_node(child_name) {
          var nodes_len = direct_children_nodes.length;
          for (var j = 0; j < nodes_len; j++) {
            if (direct_children_nodes[j].getAttribute('data-e-component') === child_name) {
              return direct_children_nodes[j];
            }
          }
          return null;
        }

        // Step in which each ID will be created: the order lists names, and the dependencies of its children
        // list IDs (data-e-component-id, or the name when the element does not set one)
        var step_of_id = Object.create(null);
        for (var s = 0; s < order_steps.length; s++) {
          for (var n = 0; n < order_steps[s].length; n++) {
            var child_node = find_child_node(order_steps[s][n]);
            if (child_node) {
              var expected_id = child_node.getAttribute('data-e-component-id') || order_steps[s][n];
              if (!has_own.call(step_of_id, expected_id)) {
                step_of_id[expected_id] = s;
              }
            }
          }
        }
        instance._step_of_id = step_of_id;

        function run_coordinator_step() {
          // Destroyed (e.g., removed from the DOM): the following steps do not start
          if (instance._destroyed) {
            finish_coordinator();
            return;
          }
          if (current_step >= order_steps.length) {
            finish_coordinator();
            return;
          }
          // Lets the dependencies of its children tell this step from the following ones
          instance._current_step = current_step;

          var
            group = order_steps[current_step],
            count = group.length,
            finished = 0,
            critical_failed = false;

          function check_progress(child_id, success, is_critical) {
            finished++;
            if (!success) {
              var
                child_inst = instances[child_id],
                is_required = false;
              if (is_critical) {
                is_required = true;
              } else if (child_inst && child_inst.options.required !== null && child_inst.options.required !== undefined) {
                var req_val = child_inst.options.required;
                if (req_val !== 'false' && req_val !== false) {
                  is_required = true;
                }
              }

              if (is_required) {
                critical_failed = true;
              }
            }

            if (finished === count) {
              if (critical_failed) {
                finish_coordinator(new Error('_components: Orchestration halted due to a failure in a required component.'));
              } else {
                current_step++;
                run_coordinator_step();
              }
            }
          }

          for (var i = 0; i < count; i++) {
            var
              child_name = group[i],
              matched_node = find_child_node(child_name);

            if (!matched_node) {
              console.warn('_components: "' + child_name + '" is in the order of ' + (final_id ? 'the coordinator "' + final_id + '"' : 'a coordinator without ID') + ', but none of its direct children has that data-e-component. Skipped.');
              check_progress(child_name, true);
              continue;
            }

            var
              child_id = matched_node.getAttribute('data-e-component-id') || child_name,
              existing_inst = instances[child_id],
              // An instance registered for another element with the same ID is not reused (the new one gets a unique ID)
              child_inst = (existing_inst && existing_inst.element === matched_node) ? existing_inst : create_component_instance(matched_node, null, instance);

            // Waited for until it reports back (before it starts, so that its dependencies can see it)
            instance._pending.push(child_inst.id);

            (function(c_id, c_inst) {
              var child_done = function(success, is_critical) {
                remove_pending(instance, c_id);
                check_progress(c_id, success, is_critical);
              };
              c_inst.start(function() {
                var on_children_done = function(err) {
                  if (err) {
                    child_done(false, true); // Added isCritical flag for correct propagation
                  } else {
                    child_done(true);
                  }
                };
                // A child that is also a coordinator (component + coordinator on the same node) starts its own
                // coordinator, also when data-e-components has no value (it is then not registered)
                if (c_inst.element.hasAttribute('data-e-components')) {
                  var own_coordinator = create_coordinator_instance(c_inst.element, null);
                  instance._pending.push(own_coordinator);
                  own_coordinator.start(function(coord_err) {
                    // Destroyed before it finished: not a failure, and nothing else starts inside it
                    if (is_destroyed_error(coord_err)) {
                      remove_pending(instance, own_coordinator);
                      on_children_done(null);
                      return;
                    }
                    start_free_subcoordinators(c_inst.element, function(sub_err) {
                      remove_pending(instance, own_coordinator);
                      on_children_done(coord_err || sub_err);
                    }, instance);
                  });
                } else {
                  scan_and_init_subcoordinators(c_inst.element, on_children_done);
                }
              }, function() {
                child_done(false);
              });
            })(child_inst.id, child_inst);

            // A reused instance evaluated its dependencies before this coordinator waited for it
            if (child_inst === existing_inst) {
              fail_circular_waits();
            }
          }
        }

        run_coordinator_step();
      }
    };

    if (final_id) {
      register_instance(final_id, instance);
    }
    setup_observer(element, instance);

    return instance;
  }

  // True when the element is a coordinator with an empty "data-e-components" that the coordinator above it has started,
  // or will start when it finishes. It has no ID, so it is not registered: scan() cannot start it.
  function is_unnamed_subcoordinator(element) {
    if (element.getAttribute('data-e-components') || element.hasAttribute('data-e-component')) return false;
    if (element[element_started_key]) return true;
    var above = element.parentElement;
    while (above && !above.hasAttribute('data-e-components')) { above = above.parentElement; }
    return !!above && !!above.getAttribute('data-e-components') && registered_instances_of(above).some(function(instance) {
      return component_states[instance.id] !== 'ready' && component_states[instance.id] !== 'failed';
    });
  }

  // True when the element is (or is inside) a component that has a coordinator above it: that coordinator
  // starts it after loading the component, so scan() must not start it too.
  function is_started_by_parent_coordinator(element, search_root) {
    var current = element;
    while (current && current !== search_root) {
      if (current.hasAttribute && current.hasAttribute('data-e-component')) {
        // An ancestor component that is also a coordinator starts it too (after loading)
        var above = current === element ? current.parentElement : current;
        while (above) {
          if (above.hasAttribute('data-e-components')) return true;
          above = above.parentElement;
        }
        return false;
      }
      current = current.parentElement;
    }
    return false;
  }

  // Starts the direct sub-coordinators of "root" that are not inside one of its child components
  // (those are started by the coordinator itself after loading each child). Used for nodes that are
  // both a component and a coordinator. "owner" is the coordinator that waits for them, if any.
  function start_free_subcoordinators(root, done, owner) {
    var
      sub_coords = scan_direct_subcoordinators(root),
      pending = [],
      failed = null;
    for (var i = 0; i < sub_coords.length; i++) {
      var current = sub_coords[i].parentElement, inside_component = false;
      while (current && current !== root) {
        if (current.hasAttribute('data-e-component')) { inside_component = true; break; }
        current = current.parentElement;
      }
      if (!inside_component && !has_registered_instance(sub_coords[i])) pending.push(sub_coords[i]);
    }
    var remaining = pending.length;
    if (!remaining) { if (done) done(null); return; }
    for (var j = 0; j < pending.length; j++) {
      (function(coord) {
        if (owner) owner._pending.push(coord);
        coord.start(function(err) {
          if (owner) remove_pending(owner, coord);
          // One destroyed before it finished is not a failure
          if (err && !is_destroyed_error(err) && !failed) failed = err;
          if (--remaining === 0 && done) done(failed);
        });
      })(create_coordinator_instance(pending[j], null));
    }
  }

  function initialize(element, config) {
    if (!element || element.nodeType !== 1) {
      console.error('_components: Expected an element or a plain object with options; nothing was started. For a list of nodes, call it with each element. Received:', element);
      return;
    }
    var
      options = resolve_config(element, config),
      is_coordinator = !!options.components,
      is_component = !!options.component;

    // Nothing else starts inside a coordinator destroyed before it finished
    if (is_component) {
      var comp_instance = create_component_instance(element, config);
      comp_instance.start(function() {
        if (is_coordinator) {
          var coord_instance = create_coordinator_instance(element, config);
          coord_instance.start(function(err) {
            if (!is_destroyed_error(err)) start_free_subcoordinators(element);
          });
        }
      });
      return comp_instance;
    } else if (is_coordinator) {
      var coord_instance = create_coordinator_instance(element, config);
      coord_instance.start(function(err) {
        if (!is_destroyed_error(err)) start_free_subcoordinators(element);
      });
      return coord_instance;
    }
    console.warn('_components: The element has no "data-e-component" attribute and no non-empty "data-e-components" attribute (nor the "component" or "components" option); nothing was started:', element);
  }

  /**
   * Main entry point for module initialization or configuration.
   * @param {Element|Object} element_or_config - DOM element to initialize or global configuration.
   * @param {Object} [config] - Instance-specific configuration.
   * @returns {Object|undefined} Global configuration or created instance.
   */
  _components.fn(function (element_or_config, config) {
    if (is_plain_object(element_or_config)) {
      configure(element_or_config);
      return { config: copy_config };
    }

    var _ref = initialize(element_or_config, config);
    return { ref: function () { return _ref; } };
  });

  _components.get = main.get;
  _components.emit = main.emit;
  _components.order = main.order;
  _components.scan = main.scan;
  _components.autoScan = main.autoScan;
  _components.resetCache = main.resetCache;
  _components._registerStateObserver = main._registerStateObserver;
  _components._unregisterStateObserver = main._unregisterStateObserver;

  return _components;
}));
