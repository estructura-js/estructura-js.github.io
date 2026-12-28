/*!
Estructura / Components extension v1.24.3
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
  root._components = api;
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = api;
  }
  else if (typeof define === 'function' && define.amd) {
    define(function () { return api; });
  }
}(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : this, function (root) {
  "use strict";

  // require(), AMD and ES modules do not see the global core and HTTP as variables
  var _e = root._e;
  if (typeof _e !== 'function') {
    throw new Error('_components: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
  }

  // A second load (a repeated <script>, two bundles) would lose what is already registered: the first one stays
  if (_e.instance('components').config.locked) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_components: this extension was already loaded. The second load was ignored.');
    }
    return _e.instance('components');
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

  var _http = root._http;
  if (typeof _http !== 'function') {
    throw new Error('"_http" extension required before "_components".');
  }

  var MAX_CACHE_ENTRIES = 100;

  // Milliseconds, for each request
  var DEFAULT_TIMEOUT = 10000;

  var global_config = {
    origin: './',
    timeout: DEFAULT_TIMEOUT,
    autoScan: false,
    files: { css: '.css', html: '.html', js: '.js' },
    // null: unrestricted. An array: the origins allowed besides the page's own one ("*": any)
    allowedOrigins: null
  };

  // The maps by ID, name or URL have no prototype: "toString" or "constructor" are keys like any other
  var
    _components = _e.instance('components'),
    registered_orders = Object.create(null),
    instances = Object.create(null),
    resource_cache = Object.create(null),
    component_states = Object.create(null),
    global_state_observers = [],

    resource_cache_keys = [],
    // The CSS and JS already in the page
    applied_resources = Object.create(null);

  _lock_options(_components, 'components', { args: 'array', handlers: 'hidden', collision: 'general' });

  var
    component_counters = Object.create(null),
    event_queues = Object.create(null),
    // The queues of IDs without a component, oldest first, as { id, order }
    unknown_queues = [],
    last_queue_order = 0,
    MAX_QUEUE_SIZE = 50,
    MAX_QUEUED_IDS = 1000;

  // Waits for dependencies (see evaluate_dependencies): by the key of who waits, and lists by the key waited for
  var
    waiting_on = Object.create(null),
    waits_by_dependency = Object.create(null);

  var has_own = Object.prototype.hasOwnProperty;

  var
    global_observer = null,
    observed_body = null,
    observed_instances = [],
    // Nodes that have left the page in the current task (see was_in_page)
    removed_nodes = [],
    // Changing its text makes the observer run when the task ends
    wake_node = null,
    // The key of an instance in the registry is its ID, unless another one has taken it in the current task (see
    // release_id): those instances, by ID
    released_instances = Object.create(null),
    released_seq = 0,
    // IDs given back in the current task (see settle_id)
    returned_ids = [],
    // Some component waits now for another instance than the one that it had found
    has_moved_waits = false,
    // Which of two instances had an ID first
    instance_seq = 0,
    // Changes with resetCache() (see coordinator_of)
    registry_seq = 0,
    private_name = '_e_components_' + (new Date()).getTime() + '_';

  var
    element_instances_key = private_name + 'instances',
    // On the element of every coordinator, also of one without ID, which is not registered
    element_coordinator_key = private_name + 'coordinator',
    // The wrapper of each component script reports when it starts and what it throws: one that never starts has a
    // SyntaxError or was blocked
    script_run_hook = private_name + 'run',
    script_runs = Object.create(null),
    script_run_seq = 0,
    pending_script_urls = Object.create(null),
    inline_script_token = null;

  if (typeof window !== 'undefined') {
    try {
      Object.defineProperty(window, script_run_hook, {
        value: function (token, has_thrown, err) {
          var run = script_runs[token];
          run.started = true;
          if (has_thrown) {
            if (err === null || (typeof err !== 'object' && typeof err !== 'function')) { err = new Error(String(err)); }
            // For the console. It cannot be written in some of them (a frozen Error, a DOMException)
            try { err.name = run.id; } catch (e) {}
            run.threw = true;
            run.error = err;
          }
          return err;
        }
      });
    } catch (e) {}

    // A script that cannot be parsed never reaches its wrapper: the error of the browser is kept to report it
    window.addEventListener('error', function (event) {
      if (!event || typeof event !== 'object') { return; }
      var token = (event.filename && pending_script_urls[event.filename]) || inline_script_token;
      var run = token ? script_runs[token] : null;
      if (run && !run.started && !run.parse_error) {
        run.parse_error = event.error || new SyntaxError(String(event.message || 'Script error.'));
      }
    });
  }

  function finish_script(token, callback) {
    var run = script_runs[token];
    delete script_runs[token];
    if (!run.started) {
      callback(run.parse_error || new Error('_components: The JS resource could not be parsed (SyntaxError) or was blocked before running.'));
      return;
    }
    callback(run.threw ? as_error(run.error, run.id) : null);
  }

  // The "error" listeners always receive an Error: anything else that the JS of a component throws is in its "cause"
  function as_error(thrown, id) {
    try {
      if (thrown instanceof Error || Object.prototype.toString.call(thrown) === '[object Error]') return thrown;
    } catch (unreadable) {}
    var error = new Error(error_message(thrown));
    error.name = id;
    error.cause = thrown;
    return error;
  }

  // --- PUBLIC API ---

  function get_instance(id) {
    settle_id(id);
    return instances[id];
  }

  // Sends an event to a component, or queues it until the component is ready
  function emit(target_id, event, data) {
    settle_id(target_id);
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
    // A component that has just become ready can still have a queue: what is sent meanwhile goes after it
    var is_flushing = !!inst && state === 'ready' && !!event_queues[target_id];
    if (inst && state === 'ready' && !is_flushing) {
      inst.emitter.emit(event, data);
    } else {
      if (!event_queues[target_id]) {
        event_queues[target_id] = [];
        // Only the queues of unknown IDs are limited, not the one of a component that is loading
        if (!inst) {
          event_queues[target_id].order = ++last_queue_order;
          unknown_queues.push({ id: target_id, order: last_queue_order });
          limit_unknown_queues();
        }
      }
      if (is_flushing || event_queues[target_id].length < MAX_QUEUE_SIZE) {
        event_queues[target_id].push({ event: event, data: data });
      } else {
        console.warn('_components: Event queue limit (' + MAX_QUEUE_SIZE + ') exceeded for ID "' + target_id + '". Discarding event "' + event + '".');
      }
    }
  }

  // Registers an order (a text, or an array with one step in each item), or returns the registered one
  function order(name, value) {
    if (value) {
      registered_orders[name] = String(value);
    }
    return registered_orders[name];
  }

  // Starts the components and coordinators inside "root", or in the page
  function scan(root) {
    var search_root = root || document.body;
    if (!search_root) return;

    var
      roots = search_root.querySelectorAll('[data-e-components]'),
      len = roots.length;
    for (var i = 0; i < len; i++) {
      // The previous ones can have replaced it
      if (!is_connected(roots[i]) && root_of(roots[i]) !== root_of(search_root)) continue;
      // Not the ones that already have an instance, nor the ones that a coordinator above will start
      if (!has_registered_instance(roots[i]) && !is_started_by_parent_coordinator(roots[i], search_root) && !is_unnamed_subcoordinator(roots[i])) {
        initialize(roots[i]);
      }
    }
  }

  function auto_scan() {
    if (document.readyState !== 'loading') {
      scan();
    } else {
      document.addEventListener('DOMContentLoaded', function() {
        scan();
      });
    }
  }

  // Destroys every instance and empties the caches
  function reset_cache() {
    global_state_observers = [];
    // So that the ones destroyed below do not make others fail
    waiting_on = Object.create(null);
    waits_by_dependency = Object.create(null);

    // The coordinators without ID are only in the DOM observer
    var list = observed_instances.slice(0);
    for (var id in instances) {
      if (list.indexOf(instances[id]) === -1) {
        list.push(instances[id]);
      }
    }
    destroy_all(list, true);

    instances = Object.create(null);
    component_states = Object.create(null);
    applied_resources = Object.create(null);
    resource_cache = Object.create(null);
    resource_cache_keys = [];
    component_counters = Object.create(null);
    event_queues = Object.create(null);
    unknown_queues = [];
    registry_seq++;
    stop_global_observer();
  }

  function register_state_observer(fn) {
    global_state_observers.push(fn);
  }

  function unregister_state_observer(fn) {
    var index = global_state_observers.indexOf(fn);
    if (index > -1) {
      global_state_observers.splice(index, 1);
    }
  }

  // --- INTERNAL FUNCTIONS ---

  function notify_state_change(id, state) {
    // A copy: an observer can unregister itself
    global_state_observers.slice(0).forEach(function(observer) {
      try {
        observer(id, state);
      } catch (e) {
        console.error('_components: Error within the global state observer:', e);
      }
    });
  }

  // Does not tell the components that wait for it (see leave_registry)
  function unregister_instance(key) {
    delete instances[key];
    delete component_states[key];
    delete event_queues[key];
    delete component_counters[key];
  }

  // An object literal, also of another window; not a NodeList, "window" or any other host object
  function is_plain_object(obj) {
    if (Object.prototype.toString.call(obj) !== '[object Object]') return false;
    var prototype = Object.getPrototypeOf(obj);
    return prototype === null || (Object.getPrototypeOf(prototype) === null && has_own.call(prototype, 'hasOwnProperty'));
  }

  // IDs that never get a component would accumulate: at the limit, the oldest one loses its events
  function limit_unknown_queues() {
    if (unknown_queues.length <= MAX_QUEUED_IDS) return;

    // First, the ones that already have a component or were emptied
    unknown_queues = unknown_queues.filter(function (item) {
      var queue = event_queues[item.id];
      return !!queue && queue.order === item.order && !instances[item.id];
    });
    if (unknown_queues.length <= MAX_QUEUED_IDS) return;

    var oldest = unknown_queues.shift().id;
    console.warn('_components: Limit of IDs without a component that have queued events (' + MAX_QUEUED_IDS + ') exceeded. Discarding the events of the oldest one, "' + oldest + '".');
    delete event_queues[oldest];
  }

  function configure(opts) {
    for (var key in opts) {
      if (!has_own.call(opts, key)) continue;
      if (!has_own.call(global_config, key)) {
        console.warn('_components: Unknown option "' + key + '" ignored. Options: ' + Object.keys(global_config).join(', ') + '.');
        continue;
      }
      if (key === 'timeout') {
        var timeout = read_timeout(opts[key]);
        if (timeout === null) {
          console.warn('_components: Invalid global timeout "' + String(opts[key]) + '": it must be a number of milliseconds (0 for no limit). Keeping ' + global_config.timeout + '.');
        } else {
          global_config.timeout = timeout;
        }
        continue;
      }
      // A copy: what the caller changes later in its list or map does not change the configuration
      global_config[key] = copy_option(opts[key]);
    }
    if (has_own.call(opts, 'autoScan') && opts.autoScan) {
      auto_scan();
    }
  }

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

  function copy_config() {
    var copy = {};
    for (var key in global_config) {
      copy[key] = copy_option(global_config[key]);
    }
    return copy;
  }

  // Milliseconds, as a number or as the text of an attribute, or null if not valid. Rounded up: 0.5 must not become 0,
  // which means no limit
  function read_timeout(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    return /^\s*\d+(\.\d+)?\s*$/.test(String(value)) ? Math.ceil(Number(value)) : null;
  }

  // The timeout of an instance, or the default one if it is missing or, with a warning, not valid
  function parse_timeout(value, default_value) {
    if (value === undefined || value === null || value === '') return default_value;
    var timeout = read_timeout(value);
    if (timeout !== null) return timeout;
    console.warn('_components: Invalid timeout "' + String(value) + '": it must be a number of milliseconds (0 for no limit). Using ' + default_value + '.');
    return default_value;
  }


  // The options of the call go before the attributes of the element
  function get_option(config, key, element, attr_name, default_value) {
    if (config[key] !== undefined) {
      return config[key];
    }
    var attr_val = element.getAttribute(attr_name);
    return attr_val !== null ? attr_val : default_value;
  }

  // As text, like an attribute: ["a", "b"] is "a,b". undefined, null and false mean that there is no value
  function get_text_option(config, key, element, attr_name, default_value) {
    var value = get_option(config, key, element, attr_name, default_value);
    return value === undefined || value === null || value === false ? value : String(value);
  }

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

      // A copy: the options of an instance are public
      files: config.files && typeof config.files === 'object' ? config.files : copy_option(global_config.files),

      fallbackSrc: get_text_option(config, 'fallbackSrc', element, 'data-e-component-fallback-src'),
      fallbackOrder: get_text_option(config, 'fallbackOrder', element, 'data-e-component-fallback-order')
    };

    if (options.component && !options.id) {
      options.id = options.component;
    }

    return options;
  }

  // The attribute of the element, or of its nearest ancestor that has it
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
    var current = element;
    while (current) {
      // What is inside a coordinator inherits its "origin" option, as it does with the attribute
      var
        coordinator = current[element_instances_key] && registered_instances_of(current).filter(function(instance) { return !!instance._origin_option; })[0],
        origin = coordinator ? coordinator._origin_option : current.getAttribute('data-e-components-origin');
      if (origin) {
        return normalize_origin(origin);
      }
      current = current.parentElement;
    }
    return normalize_origin(global_config.origin) || './';
  }


  function normalize_origin(url) {
    if (!url) return '';
    // It can be a URL object
    url = String(url);
    if (url.charAt(url.length - 1) !== '/') {
      return url + '/';
    }
    return url;
  }

  // "protocol//host" in lower case, without the default port
  function build_origin(protocol, host) {
    var
      _protocol = (protocol || '').toLowerCase(),
      _host = (host || '').toLowerCase();
    if ((_protocol === 'http:' && /:80$/.test(_host)) || (_protocol === 'https:' && /:443$/.test(_host))) {
      _host = _host.replace(/:\d+$/, '');
    }
    return _protocol + '//' + _host;
  }

  // Browsers ignore the spaces and control characters before the scheme, and any tab or line break: "da\ta:" is "data:"
  function strip_ignored_url_chars(url) {
    var
      text = String(url).replace(/[\t\n\r]/g, ''),
      i = 0;
    while (i < text.length && text.charCodeAt(i) <= 32) {
      i++;
    }
    return text.slice(i);
  }

  function get_url_origin(url) {
    var base = document.baseURI || window.location.href;
    if (typeof URL === 'function') {
      try {
        var parsed = new URL(url, base);
        return build_origin(parsed.protocol, parsed.host);
      } catch (e) {}
    }
    // IE11 has no URL constructor: an <a> resolves the URL, once its href is assigned again
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.href = anchor.href;
    var
      protocol = anchor.protocol,
      host = anchor.host,
      text = strip_ignored_url_chars(url);
    // Still without a host, a relative URL is of the page; "data:", "file:" or "javascript:" keep their scheme
    if ((!host || protocol === ':') && !/^[a-z][a-z0-9+.\-]*:/i.test(text) && !/^[\\\/]{2}/.test(text)) {
      return build_origin(window.location.protocol, window.location.host);
    }
    return build_origin(protocol, host);
  }

  // It identifies a file: "./card/.js" and "/card/.js" can be the same one, and history.pushState() changes the first
  // one
  function get_absolute_url(url) {
    if (typeof URL === 'function') {
      try { return new URL(url, document.baseURI || window.location.href).href; } catch (e) {}
    }
    var anchor = document.createElement('a');
    anchor.href = url;
    return anchor.href;
  }


  function normalize_allowed_origin(origin) {
    var entry = String(origin).trim();
    if (entry === '*') return entry;
    // "https://cdn.example.com:443/" is "https://cdn.example.com"
    if (typeof URL === 'function') {
      try {
        var parsed = new URL(entry);
        return build_origin(parsed.protocol, parsed.host);
      } catch (e) {}
    }
    // IE11: the scheme and the host, without user, path or default port
    var parts = /^([a-z][a-z0-9+.\-]*:)\/\/(?:[^\/?#@]*@)?([^\/?#]*)/i.exec(entry);
    if (parts) {
      return build_origin(parts[1], parts[2]);
    }
    return entry.replace(/\/+$/, '').toLowerCase();
  }

  // The origin of a URL that "allowedOrigins" rejects, or null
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

  // So that a later attempt makes a new request
  function remove_failed_resource(cache_key, cache_entry) {
    if (resource_cache[cache_key] !== cache_entry) return;
    delete resource_cache[cache_key];
    var idx = resource_cache_keys.indexOf(cache_key);
    if (idx > -1) resource_cache_keys.splice(idx, 1);
  }

  // Makes room for one more resource: the oldest ones leave, except those still loading
  function limit_resource_cache() {
    var i = 0;
    while (resource_cache_keys.length >= MAX_CACHE_ENTRIES && i < resource_cache_keys.length) {
      var
        key = resource_cache_keys[i],
        entry = resource_cache[key];
      if (entry && entry.status === 'loading') {
        i++;
      } else {
        resource_cache_keys.splice(i, 1);
        delete resource_cache[key];
      }
    }
  }


  // "a, b + c", or the name of a registered order, is [["a"], ["b", "c"]]: the steps, and what loads together in each
  // one
  function parse_order_string(order_val) {
    if (!order_val) return [];
    return (registered_orders[order_val] || order_val).split(',').map(function(step) {
      return step.split('+').map(function(name) { return name.trim(); }).filter(Boolean);
    }).filter(function(step) { return step.length > 0; });
  }

  // Tells the instances that were waiting for a shared request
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

  // All of them have left the page
  function all_waiters_cancelled(list) {
    return list.every(function(waiter) { return waiter.is_cancelled(); });
  }

  function cancelled_error(type, url) {
    var err = new Error('_components: The ' + type.toUpperCase() + ' resource ' + url + ' was discarded because the component that requested it left the DOM.');
    err.type = 'cancelled';
    return err;
  }

  // For the start() callbacks of an instance destroyed before it finished
  function destroyed_error(id) {
    var err = new Error('_components: The instance "' + (id || '(coordinator without ID)') + '" was destroyed before it finished loading; its pending loads were discarded.');
    err.type = 'destroyed';
    return err;
  }

  function is_destroyed_error(err) {
    return !!err && err.type === 'destroyed';
  }

  // Requests a resource once for all the instances that need it, and applies it. With is_cancelled(), the instance has
  // left the page: its load is discarded
  function fetch_and_apply_resource(type, url, timeout, element, component_id, callback, is_cancelled) {
    var cache_key = type + ':' + get_absolute_url(url);

    if (['css', 'html', 'js'].indexOf(type) === -1) {
      callback(new Error('_components: Unknown resource type: "' + type + '" for URL: ' + url));
      return;
    }

    var disallowed_origin = find_disallowed_origin(url);
    if (disallowed_origin !== null) {
      callback(new Error('_components: Origin "' + disallowed_origin + '" not allowed for URL: ' + url + '. Add it to "allowedOrigins" to enable it.'));
      return;
    }

    if (applied_resources[cache_key]) {
      callback(null);
      return;
    }

    var entry = resource_cache[cache_key];
    if (entry && entry.status === 'loaded') {
      apply_resource(type, entry.data, element, component_id, callback);
      return;
    }
    if (entry) {
      entry.callbacks.push({
        cb: function(err, data) {
          if (err || type !== 'html') return callback(err);
          if (is_cancelled()) return callback(cancelled_error(type, url));
          apply_resource(type, data, element, component_id, callback);
        },
        is_cancelled: is_cancelled
      });
      return;
    }

    limit_resource_cache();
    resource_cache_keys.push(cache_key);
    entry = resource_cache[cache_key] = { status: 'loading', data: null, callbacks: [] };

    // Out of the cache before anyone gets the error: whoever tries again right then makes a new request
    function fail(err) {
      remove_failed_resource(cache_key, entry);
      callback(err);
      notify_resource_waiters(entry, err, null);
    }

    _http({
      method: 'GET',
      url: url,
      timeout: timeout,
      onSuccess: function(response_text, xhr) {
        // The browser follows redirects by itself: the final URL must be allowed too
        var redirected_origin = xhr && xhr.responseURL ? find_disallowed_origin(xhr.responseURL) : null;
        if (redirected_origin !== null) {
          fail(new Error('_components: Origin "' + redirected_origin + '" (reached through a redirect) not allowed for URL: ' + url + '. Add it to "allowedOrigins" to enable it.'));
          return;
        }

        entry.data = response_text;
        // The HTML is kept for the other instances that wait for it. CSS and JS are applied once per URL, for all of
        // them: not if all have left the page
        if (is_cancelled() && type === 'html') {
          entry.status = 'loaded';
          callback(cancelled_error(type, url));
          notify_resource_waiters(entry, null, response_text);
          return;
        }
        if (is_cancelled() && all_waiters_cancelled(entry.callbacks)) {
          fail(cancelled_error(type, url));
          return;
        }

        apply_resource(type, response_text, element, component_id, function(err) {
          if (err) {
            fail(err);
            return;
          }
          entry.status = 'loaded';
          if (type !== 'html') applied_resources[cache_key] = true;
          callback(null);
          notify_resource_waiters(entry, null, response_text);
        });
      },
      onError: fail,
      // By the browser: when the user stops the load of the page, for example
      onAbort: function() {
        fail(new Error('_components: The browser canceled the request of ' + url + '.'));
      }
    });
  }

  function apply_resource(type, data, element, component_id, callback) {
    try {
      if (type === 'js') {
        run_script(data, component_id, callback);
        return;
      }
      if (type === 'css') {
        var style = document.createElement('style');
        style.textContent = data;
        document.head.appendChild(style);
      } else {
        apply_html(data, element);
      }
    } catch (e) {
      callback(e);
      return;
    }
    // Outside the "try": an error of what runs next is not of this resource
    callback(null);
  }

  function apply_html(html, element) {
    var template = document.createElement('template');
    if ('content' in template) {
      template.innerHTML = html;
      element.innerHTML = '';
      element.appendChild(document.importNode(template.content, true));
      return;
    }
    var div = document.createElement('div');
    div.innerHTML = html;
    element.innerHTML = '';
    while (div.firstChild) {
      element.appendChild(div.firstChild);
    }
  }

  function run_script(data, component_id, callback) {
    var
      script = document.createElement('script'),
      token = String(++script_run_seq),
      hook = "window['" + script_run_hook + "']('" + token + "'",
      code = hook + ");try {\n" + data + "\n} catch (e) { throw " + hook + ", true, e); }";
    script_runs[token] = { id: component_id };

    function run_inline() {
      var inline_script = document.createElement('script');
      inline_script.textContent = code;
      // It runs at once: a parse error raised meanwhile is of this one
      inline_script_token = token;
      try {
        document.head.appendChild(inline_script);
      } finally {
        inline_script_token = null;
      }
      if (inline_script.parentNode) {
        inline_script.parentNode.removeChild(inline_script);
      }
    }

    if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      run_inline();
      finish_script(token, callback);
      return;
    }

    var blob_url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));

    function remove_script() {
      URL.revokeObjectURL(blob_url);
      delete pending_script_urls[blob_url];
      if (script.parentNode) {
        script.parentNode.removeChild(script);
      }
    }

    pending_script_urls[blob_url] = token;
    script.src = blob_url;
    script.onload = function() {
      remove_script();
      finish_script(token, callback);
    };
    script.onerror = function() {
      remove_script();
      // The CSP of the page can block "blob:" and allow inline scripts
      try {
        run_inline();
        finish_script(token, callback);
      } catch (fallback_err) {
        delete script_runs[token];
        callback(new Error('_components: Failed to interpret JS resource asynchronously (even with fallback). Details: ' + fallback_err.message));
      }
    };
    document.head.appendChild(script);
  }

  // The step of an order that names "id", or -1
  function step_index_of(parsed_order, id) {
    for (var i = 0; i < parsed_order.length; i++) {
      if (parsed_order[i].indexOf(id) !== -1) return i;
    }
    return -1;
  }

  // Follows what waits for what, from "node" (a key, or an instance: a coordinator can have no ID) to the key "target":
  // a component waits for its dependencies, and a coordinator for what it has started (_pending). Returns the IDs, or
  // null
  function find_wait_path(node, target, seen) {
    var
      inst = typeof node === 'string' ? instances[node] : node,
      key = inst ? inst._key : node,
      edges = [];
    if (key === target) {
      return [id_of_key(key)];
    }
    if (seen.indexOf(inst || node) !== -1) {
      return null;
    }
    seen.push(inst || node);
    if (key && waiting_on[key]) {
      for (var dep in waiting_on[key].deps) {
        edges.push(dep);
      }
    }
    // One that has finished waits for nothing, although it still starts the coordinators inside it
    if (inst && !inst.emitter && !has_finished(inst)) {
      edges = edges.concat(inst._pending);
    }
    for (var i = 0; i < edges.length; i++) {
      var path = find_wait_path(edges[i], target, seen);
      if (path) {
        path.unshift(key ? id_of_key(key) : '(coordinator without ID)');
        return path;
      }
    }
    return null;
  }

  // For the messages (see released_instances)
  function id_of_key(key) {
    return instances[key] ? instances[key].id : key;
  }

  function has_finished(coordinator) {
    return coordinator._state === 'ready' || coordinator._state === 'failed';
  }

  function remove_pending(coordinator, item) {
    var idx = coordinator._pending.indexOf(item);
    if (idx > -1) {
      coordinator._pending.splice(idx, 1);
    }
  }

  function add_dependency(wait, key) {
    wait.deps[key] = true;
    waits_by_dependency[key] = waits_by_dependency[key] || [];
    waits_by_dependency[key].push(wait);
  }

  function remove_dependency(wait, key) {
    var
      waits = waits_by_dependency[key] || [],
      idx = waits.indexOf(wait);
    delete wait.deps[key];
    if (idx > -1) {
      waits.splice(idx, 1);
      if (!waits.length) {
        delete waits_by_dependency[key];
      }
    }
  }

  // A copy: what they do changes the list
  function waits_for(key) {
    return (waits_by_dependency[key] || []).slice(0);
  }

  // The state of a dependency has changed, or another instance has its ID
  function check_waits(key) {
    waits_for(key).forEach(function(wait) {
      try {
        wait.check();
      } catch (e) {
        console.error('_components: Error in a component that required "' + id_of_key(key) + '":', e);
      }
    });
  }

  function set_registry_state(instance, state) {
    component_states[instance._key] = state;
    notify_state_change(instance.id, state);
    // The state observers can have changed its key
    check_waits(instance._key);
  }

  // The components that wait for one that leaves the registry fail. "id" is for the messages
  function fail_waiters_of(key, id) {
    waits_for(key).forEach(function(wait) {
      try {
        wait.fail('Required dependency "' + id + '" was destroyed before it was ready.');
      } catch (e) {
        console.error('_components: Error failing a component that required "' + id + '":', e);
      }
    });
  }

  // A component looks for cycles when it starts waiting, but a coordinator that waits later for an instance that
  // already existed can close one: it is only found here
  function fail_circular_waits() {
    Object.keys(waiting_on).forEach(function(key) {
      // An earlier failure can have ended it
      var wait = waiting_on[key];
      Object.keys(wait ? wait.deps : {}).some(function(dependency) {
        var problem = circular_message(key, find_wait_path(dependency, key, []));
        if (!problem) return false;
        try {
          wait.fail(problem);
        } catch (e) {
          console.error('_components: Error failing the circular wait of "' + id_of_key(key) + '":', e);
        }
        return true;
      });
    });
  }

  // Why a required ID can never be ready, or null
  function find_missing_reason(id, coordinator) {
    // An order has names, and "required" has IDs: the coordinator knows the step of each ID
    var
      is_declared = !!coordinator && id in coordinator._step_of_id,
      step = is_declared ? coordinator._step_of_id[id] : coordinator ? step_index_of(coordinator._steps, id) : -1;

    settle_id(id);
    if (is_declared && !coordinator._started_ids[id]) {
      // Its coordinator is going to start it: the one that has the ID is of the view that this one replaces
      release_id(id, coordinator.element);
    }
    if (instances[id]) return null;
    if (step === -1) {
      return 'Invalid configuration: Dependency "' + id + '" has not been registered or declared in the orchestration.';
    }
    if (step > coordinator._current_step) {
      return 'Invalid configuration: Dependency "' + id + '" is declared in a later step of the orchestration and can never be ready.';
    }
    if (step < coordinator._current_step) {
      return 'Dependency "' + id + '" is declared in an earlier step of the orchestration, but no component has that ID (the order uses names; "required" uses IDs), so it can never be ready.';
    }
    return is_declared ? null : 'Invalid configuration: Dependency "' + id + '" is declared in the same step of the orchestration, ' +
      'but no element of that step has that ID (the element is missing, or it sets another data-e-component-id; "required" uses IDs), so it can never be ready.';
  }

  function circular_message(key, path) {
    return path ? 'Invalid configuration: Circular dependency: ' + [id_of_key(key)].concat(path).join(' -> ') + '.' : null;
  }

  // Calls on_ready() once the components of "required_str" (IDs separated by commas or spaces) are ready, or
  // on_failure(error). Returns a function that cancels the wait, or null
  function evaluate_dependencies(required_str, parent_coordinator, own_key, on_ready, on_failure) {
    if (!required_str || required_str === 'true' || required_str === 'false') {
      on_ready();
      return null;
    }

    var
      settled = false,
      // The keys can change (see rename_instance and move_waits)
      wait = { own_key: own_key, deps: Object.create(null), check: check_states, fail: fail },
      required_ids = required_str.split(/[\s,]+/).filter(function(id, i, ids) { return id && ids.indexOf(id) === i; }),
      problem = null;

    // Before on_ready() or on_failure(), which change states
    function settle() {
      settled = true;
      for (var key in wait.deps) {
        remove_dependency(wait, key);
      }
      if (waiting_on[wait.own_key] === wait) {
        delete waiting_on[wait.own_key];
      }
    }

    function fail(message) {
      if (settled) return;
      settle();
      on_failure(new Error('_components: ' + message));
    }

    function check_states() {
      if (settled) return;
      for (var key in wait.deps) {
        if (component_states[key] === 'failed') {
          fail('Critical failure propagated from required dependency: ' + id_of_key(key));
          return;
        }
        // That is enough, even if it leaves the registry later
        if (component_states[key] === 'ready') {
          remove_dependency(wait, key);
        }
      }
      if (!Object.keys(wait.deps).length) {
        settle();
        on_ready();
      }
    }

    for (var i = 0; i < required_ids.length && !problem; i++) {
      problem = find_missing_reason(required_ids[i], parent_coordinator);
    }
    // A dependency that waits for this component, also through others or through a coordinator, can never be ready
    for (var d = 0; d < required_ids.length && !problem; d++) {
      problem = circular_message(own_key, find_wait_path(required_ids[d], own_key, []));
    }
    if (problem) {
      fail(problem);
      return null;
    }

    waiting_on[own_key] = wait;
    required_ids.forEach(function(id) {
      add_dependency(wait, id);
    });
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
    wrapper._original_callback = callback;
    this.on(event, wrapper);
  };
  // A listener that throws stops neither the others nor who emits: its error goes to the console
  EventEmitter.prototype.emit = function(event, data) {
    (this.listeners[event] || []).slice(0).forEach(function(listener) {
      try {
        listener(data);
      } catch (e) {
        console.error('_components: Error in a listener of "' + event + '":', e);
      }
    });
  };

  // "id", or "id" with a number if another instance has it. "element" is the one that needs it
  function resolve_unique_id(id, element) {
    release_id(id, element);
    var resolved_id = id;
    if (instances[resolved_id]) {
      if (!component_counters[id]) {
        component_counters[id] = 0;
      }
      while (instances[resolved_id]) {
        component_counters[id]++;
        resolved_id = id + '_' + component_counters[id];
        release_id(resolved_id, element);
      }
      console.warn('_components: Duplicate ID detected for "' + id + '". Automatically registered as "' + resolved_id + '". Events sent to the original ID "' + id + '" will not reach this instance.');
    }
    return resolved_id;
  }

  // The ID of the new instance of an element. If the element already has one of the same kind, that one is destroyed
  // and its ID is kept, because the other components use it
  function claim_id(wanted_id, previous, element) {
    var kept_id = null;
    if (previous) {
      settle_id(previous.id);
      var
        key = previous._key,
        state = key ? component_states[key] : null;
      if (state === 'loading' || state === 'pending' || state === 'loading-fallback') {
        // Already in the console, if it has just failed
        if (!previous._failure) {
          report_failure(previous.id, new Error('Its element was initialized again before it finished loading.'));
        }
        set_registry_state(previous, 'failed');
      }
      if (previous._wanted_id === wanted_id && key === previous.id) {
        kept_id = key;
      }
      previous._destroy(true);
    }
    if (!wanted_id) return null;

    release_id(wanted_id, element);
    return kept_id && instances[wanted_id] && !instances[kept_id] ? kept_id : resolve_unique_id(wanted_id, element);
  }

  // Kept in the element itself, so as not to go through the whole registry (IE10 has no WeakMap)
  function registered_instances_of(element) {
    return (element[element_instances_key] || []).filter(function(instance) {
      return instances[instance._key] === instance;
    });
  }

  function has_registered_instance(element) {
    return registered_instances_of(element).length > 0;
  }

  // An element can be a component and a coordinator, with an instance of each. A coordinator has no emitter
  function component_of(element) {
    return registered_instances_of(element).filter(function(instance) { return !!instance.emitter; })[0] || null;
  }

  // Also one without ID. "_registry": without MutationObserver, resetCache() cannot mark those as destroyed
  function coordinator_of(element) {
    var instance = element[element_coordinator_key];
    return instance && !instance._destroyed && instance._registry === registry_seq ? instance : null;
  }

  function register_instance(instance) {
    var key = instance._key;
    // A fallback takes the place of the instance that it replaces
    delete instances[key];
    Object.defineProperty(instance.element, element_instances_key, {
      value: registered_instances_of(instance.element).concat(instance),
      configurable: true
    });
    instances[key] = instance;
    component_states[key] = 'pending';
    if (key !== instance.id) {
      add_released(instance);
    }
  }

  // Moves an instance, with its state and its queue, to another key, which must be free. "id" is what the page sees:
  // the same, except for a provisional key. Who waits for it is not moved (see move_waits), and no code of the page
  // runs here
  function rename_instance(instance, key, id) {
    var
      old_key = instance._key,
      // Also what was sent to the new ID before any component had it
      queue = (event_queues[old_key] || []).concat(event_queues[key] || []);

    if (waiting_on[old_key]) {
      waiting_on[key] = waiting_on[old_key];
      waiting_on[key].own_key = key;
      delete waiting_on[old_key];
    }

    instances[key] = instance;
    component_states[key] = component_states[old_key];
    delete event_queues[key];
    if (queue.length) {
      event_queues[key] = queue;
    }
    unregister_instance(old_key);
    instance._set_id(key, id);
  }

  // Who waits for a key goes on waiting for another one; with a filter, only the instances for which it returns true
  function move_waits(old_key, new_key, filter) {
    waits_for(old_key).forEach(function(wait) {
      if (!filter || (instances[wait.own_key] && filter(instances[wait.own_key]))) {
        has_moved_waits = true;
        remove_dependency(wait, old_key);
        if (!wait.deps[new_key]) {
          add_dependency(wait, new_key);
        }
      }
    });
  }

  // An instance that can already be ready has this ID now: it gets the events sent to it, and who waits for it has to
  // look
  function announce_id(id) {
    var instance = instances[id];
    if (instance && instance.emitter && component_states[id] === 'ready') {
      flush_queue(instance);
    }
    check_waits(id);
  }

  // For good: who waits for it fails, except the components of the page when another instance has its ID
  function leave_registry(instance) {
    var key = instance._key, id = instance.id, is_id_taken;
    unregister_instance(key);
    is_id_taken = !!instances[id];
    if (is_id_taken) {
      move_waits(key, id, function(waiter) { return is_connected(waiter.element); });
    }
    fail_waiters_of(key, id);
    if (is_id_taken) {
      announce_id(id);
    } else if (key !== id) {
      fail_waiters_of(id, id);
    }
  }

  // The JS of a component can throw anything, even a value that fails when it is read (a revoked Proxy): this never
  // throws
  function error_message(err) {
    try { return String((err && err.message) || err); }
    catch (no_text) {
      try { return Object.prototype.toString.call(err); }
      catch (no_type) { return '[unknown error]'; }
    }
  }

  // Every failure is in the console, with or without "error" listeners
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

  function flush_queue(instance) {
    // An instance that has left the registry must not empty the queue of another one
    if (instances[instance._key] !== instance) return;
    var queue = event_queues[instance._key] || [];
    delete event_queues[instance._key];

    for (var i = 0; i < queue.length; i++) {
      if (instances[instance._key] !== instance) {
        console.warn('_components: flushQueue aborted for "' + instance.id + '": the instance was destroyed during dispatch.');
        break;
      }
      instance.emitter.emit(queue[i].event, queue[i].data);
    }
  }

  // --- DOM OBSERVER ---

  function is_connected(element) {
    return typeof element.isConnected !== 'undefined' ? element.isConnected : document.documentElement.contains(element);
  }

  // The observer will run when the task ends, even if its records have been read before
  function wake_observer() {
    if (global_observer) {
      wake_node.data = wake_node.data ? '' : '1';
    }
  }

  function read_removed_nodes(records) {
    for (var r = 0; r < records.length; r++) {
      var nodes = records[r].removedNodes;
      for (var n = 0; n < nodes.length; n++) {
        removed_nodes.push(nodes[n]);
      }
    }
  }

  // The changes that the observer has not received yet
  function read_pending_records() {
    var records = global_observer.takeRecords();
    if (records.length) {
      read_removed_nodes(records);
      wake_observer();
    }
  }

  // The element of an instance has been in the page since it started. If it was added and removed in the same task,
  // only the records of the observer know it
  function was_in_page(instance) {
    // Without MutationObserver, nothing would give the ID back nor destroy the instance
    if (!global_observer) return false;
    if (!instance._was_connected) {
      read_pending_records();
      for (var node = instance.element; node && !instance._was_connected; node = node.parentNode) {
        instance._was_connected = removed_nodes.indexOf(node, instance._first_record) !== -1;
      }
    }
    return instance._was_connected;
  }

  function has_left_page(instance) {
    return !is_connected(instance.element) && was_in_page(instance);
  }

  function root_of(node) {
    while (node.parentNode) {
      node = node.parentNode;
    }
    return node;
  }

  function add_released(instance) {
    released_instances[instance.id] = (released_instances[instance.id] || []).concat(instance);
  }

  // Another one can take its ID: it has a provisional key until the task ends
  function release_instance(instance) {
    var id = instance.id;
    rename_instance(instance, id + ' (removed ' + (++released_seq) + ')', id);
    add_released(instance);
    // The components of the page wait for the ID, not for this instance
    move_waits(id, instance._key, has_left_page);
    wake_observer();
  }

  // Frees an ID, for "element", if the one that has it has left the page. A view that is rendered again needs the same
  // IDs at once, and the observer only runs when the task ends. The instance is not destroyed yet: the page can put its
  // element back, as when it sorts a list (see settle_id)
  function release_id(id, element) {
    var holder = instances[id];
    // Both in the same tree out of the page: they are going to be added together
    if (holder && has_left_page(holder) && root_of(holder.element) !== root_of(element)) {
      release_instance(holder);
    }
  }

  // An ID is for the first instance of the page that had it: one whose ID was taken gets it back if it is in the page
  // again. Done when the task ends and when something asks for the ID; no code of the page runs before (see
  // announce_id)
  function settle_id(id) {
    if (!released_instances[id]) return;

    var
      released = released_instances[id].filter(function(instance) {
        return instance.id === id && instance._key !== id && instances[instance._key] === instance;
      }),
      returned = released.filter(function(instance) { return is_connected(instance.element); });
    // Before giving any ID, which can ask for this one again
    released_instances[id] = released.filter(function(instance) { return returned.indexOf(instance) === -1; });
    if (!returned.length) return;

    // Like any other that starts while the first one is in the page
    function rename_duplicate(instance) {
      var new_id = resolve_unique_id(instance._wanted_id, instance.element);
      rename_instance(instance, new_id, new_id);
      returned_ids.push(new_id);
    }

    returned.sort(function(a, b) { return a._seq - b._seq; }).forEach(function(instance) {
      var
        old_key = instance._key,
        holder = instances[id];
      if (holder && is_connected(holder.element) && holder._seq < instance._seq) {
        rename_duplicate(instance);
      } else {
        if (holder && is_connected(holder.element)) {
          rename_duplicate(holder);
        } else if (holder) {
          release_instance(holder);
        }
        rename_instance(instance, id, id);
      }
      // Who waits needs the one that has the ID, whichever it is
      move_waits(old_key, id);
    });
    returned_ids.push(id);
  }

  // When a task that has changed the page ends: gives IDs back, and destroys the instances whose element has left the
  // page
  function check_page(records) {
    var detached = [];
    observed_instances.forEach(function(instance) {
      if (is_connected(instance.element)) {
        instance._was_connected = true;
      } else {
        if (!instance._was_connected && records) {
          read_removed_nodes(records);
          records = null;
        }
        if (!was_in_page(instance)) {
          console.warn('_components: "' + (instance.id || '(coordinator without ID)') + '" was destroyed because its element is not in the page. Add the element before starting it, or in the same task.');
        }
        detached.push(instance);
      }
    });

    // Before any code of the page runs
    Object.keys(released_instances).forEach(settle_id);
    released_instances = Object.create(null);
    removed_nodes = [];

    destroy_all(detached);
    while (returned_ids.length) {
      announce_id(returned_ids.shift());
    }
    // The new dependency can be waiting, in turn, for the one that waits
    if (has_moved_waits) {
      has_moved_waits = false;
      fail_circular_waits();
    }
  }

  // <html> is observed because some navigation libraries replace the whole <body>
  function observe_body() {
    if (document.body && document.body !== observed_body) {
      observed_body = document.body;
      global_observer.observe(observed_body, { childList: true, subtree: true });
    }
  }

  function ensure_global_observer_started() {
    if (global_observer) return;

    global_observer = new MutationObserver(function(records) {
      observe_body();
      check_page(records);
    });
    wake_node = document.createTextNode('');
    global_observer.observe(wake_node, { characterData: true });
    global_observer.observe(document.documentElement, { childList: true });
    observe_body();
  }

  // All of them count as destroyed before the first one is: the callbacks that run meanwhile must not start new loads
  // in the others
  function destroy_all(list, is_reset) {
    list.forEach(function(instance) { instance._destroyed = true; });
    list.forEach(function(instance) {
      try {
        instance._destroy(is_reset);
      } catch (e) {
        console.error('_components: Error destroying an instance:', e);
      }
    });
  }

  function stop_global_observer() {
    if (global_observer) {
      global_observer.disconnect();
      global_observer = null;
      observed_body = null;
    }
    observed_instances = [];
    removed_nodes = [];
    released_instances = Object.create(null);
    returned_ids = [];
  }

  // "starter" is what has started it, whose element contains this one or is the same; "replaced", the instance of the
  // same element that it replaces
  function setup_observer(element, instance, starter, replaced) {
    if (typeof MutationObserver === 'undefined') return;

    instance._was_connected = is_connected(element) || !!(starter && starter._was_connected) || !!(replaced && was_in_page(replaced));
    observed_instances.push(instance);

    ensure_global_observer_started();
    // Removed before it started, it has not left the page: it can be added now
    if (!instance._was_connected) {
      read_pending_records();
    }
    instance._first_record = removed_nodes.length;
  }

  function remove_observer(instance) {
    var idx = observed_instances.indexOf(instance);
    if (idx > -1) {
      observed_instances.splice(idx, 1);
    }
    if (observed_instances.length === 0) {
      stop_global_observer();
    }
  }

  // --- COMPONENTS ---

  // "replaced" is the failed instance whose place in the registry this one, its fallback, takes
  function create_component_instance(element, config, parent_coordinator, replaced) {
    var
      options = resolve_config(element, config),
      final_id = replaced ? replaced.id : claim_id(options.id, component_of(element), element),
      // See released_instances
      key = replaced ? replaced._key : final_id,
      // While start() is loading: discards the load
      abandon_load = null,
      // { on_ready, on_failure } of the start() calls made meanwhile
      load_waiters = [],
      cancel_dependencies = null,

    instance = {
      id: final_id,
      element: element,
      options: options,
      emitter: new EventEmitter(),
      _failure: null,
      // The instance that has taken its place in the registry
      _fallback: null,
      _key: key,
      _wanted_id: replaced ? replaced._wanted_id : options.id,
      _seq: replaced ? replaced._seq : ++instance_seq,
      _set_id: function(new_key, new_id) {
        key = this._key = new_key;
        final_id = this.id = new_id;
      },
      status: function() {
        if (instance._fallback) return instance._fallback.status();
        // A destroyed one has no state, even if another instance has its ID
        return (!instance._destroyed && component_states[key]) || 'pending';
      },
      _destroy: function(is_reset) {
        remove_observer(this);
        if (instances[key] !== this) return;
        if (!is_reset && document.documentElement.contains(element)) {
          console.warn('_components: Internal unmount cycle (_destroy) invoked for ID "' + final_id + '" while the node remains attached to the DOM tree.');
        }
        if (cancel_dependencies) cancel_dependencies();

        // From here on, a load in progress is discarded, and the callbacks of start() get a "destroyed" error
        this._destroyed = true;
        leave_registry(this);
        if (abandon_load) abandon_load();
      }
    };

    ['on', 'off', 'once', 'emit'].forEach(function(method) {
      instance[method] = function(event, value) {
        if (instances[key] !== instance) {
          console.warn('_components: Attempt to call "' + method + '" on a destroyed or unmounted instance with ID: "' + final_id + '".');
          return;
        }
        instance.emitter[method](event, value);
      };
    });

    register_instance(instance);

    function is_cancelled() {
      return !!instance._destroyed;
    }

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

    setup_observer(element, instance, parent_coordinator, replaced);

    instance.start = function(on_ready, on_failure) {
      if (instance._destroyed) {
        if (on_failure) on_failure(destroyed_error(final_id));
        return;
      }
      var state = component_states[key];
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
        // Before the first request, nothing can have changed the element
        has_requested = false;

      // Only the callbacks of start() are told, once
      function abandon() {
        if (abandon_load !== abandon) return;
        notify_load_waiters([{ on_failure: on_failure }].concat(end_load()), 'on_failure', destroyed_error(final_id));
      }
      abandon_load = abandon;

      set_registry_state(instance, 'loading');
      // By a state observer
      if (instance._destroyed) {
        abandon();
        return;
      }

      var
        resolved_src = normalize_origin(options.src ||
          (options.origin ? normalize_origin(options.origin) : find_nearest_origin(element)) + options.component + '/'),
        steps = parse_order_string(options.componentOrder),
        current_step = 0;

      function run_step() {
        if (instance._destroyed) {
          abandon();
          return;
        }
        // Also in a shadow tree, whose changes the observer does not receive
        instance._was_connected = instance._was_connected || is_connected(element);
        if (current_step >= steps.length) {
          var waiters = end_load();
          set_registry_state(instance, 'ready');

          flush_queue(instance);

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

        group.forEach(function(name) {
          var
            type = name.toLowerCase(),
            url = resolved_src + (options.files && typeof options.files[type] === 'string' ? options.files[type] : '.' + type);
          fetch_and_apply_resource(type, url, timeout, element, final_id, function(err) {
            next(err, type, url);
          }, is_cancelled);
        });
      }

      function handle_failure(err, url) {
        if (instance._destroyed) {
          abandon();
          return;
        }
        if (options.fallback) {
          report_failure(final_id, err, url, options.fallback);
          set_registry_state(instance, 'loading-fallback');
          // By a state observer
          if (instance._destroyed) {
            abandon();
            return;
          }

          var
            inherited_listeners = instance.emitter.listeners,
            fallback_origin = normalize_origin(find_nearest_attr(element, 'data-e-components-fallback-origin')),
            fallback_config = {
              component: options.fallback,
              id: final_id,
              componentOrder: options.fallbackOrder || find_nearest_attr(element, 'data-e-components-fallback-order') || 'css,html,js',
              // "fallbackSrc" is the folder of the fallback; the fallback origin of a coordinator is the one that
              // contains it
              src: options.fallbackSrc || (fallback_origin ? fallback_origin + options.fallback + '/' : null),
              // null, not undefined: with the attributes of the element, a fallback that fails would load itself again
              fallback: null,
              fallbackSrc: null,
              fallbackOrder: null,
              files: options.files,
              timeout: options.timeout,
              origin: options.origin
            },
            // With the same ID: the waits and the queued events are now for the fallback
            fallback_inst = create_component_instance(element, fallback_config, parent_coordinator, instance);
          remove_observer(instance);

          Object.keys(inherited_listeners).forEach(function(event) {
            if (event === 'ready' || event === 'error') return;
            inherited_listeners[event].forEach(function(listener) {
              if (listener._original_callback) {
                fallback_inst.emitter.once(event, listener._original_callback);
              } else {
                fallback_inst.emitter.on(event, listener);
              }
            });
          });

          instance._fallback = fallback_inst;
          fallback_inst.start(function() {
            var waiters = end_load();
            instance.emitter.emit('ready', { replacedBy: fallback_inst });
            notify_load_waiters(waiters, 'on_ready');
            if (on_ready) on_ready();
          }, function(fallback_err) {
            if (fallback_inst._destroyed) {
              abandon();
              return;
            }
            // Its state is already "failed", and its own "error" was emitted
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
          instance._failure = err;
          report_failure(final_id, err, url);
        }

        // If nothing has changed, the element keeps its nodes, with their listeners, focus and what the user has typed
        if (has_requested && !element.isEqualNode(original_placeholder)) {
          element.innerHTML = '';
          [].slice.call(element.attributes).forEach(function(attr) { element.removeAttribute(attr.name); });
          [].forEach.call(original_placeholder.attributes, function(attr) { element.setAttribute(attr.name, attr.value); });
          while (original_placeholder.firstChild) {
            element.appendChild(original_placeholder.firstChild);
          }
        }

        // After restoring the element, because a state observer can start it again. A custom element can have done it
        // when it was put back: the state is then the one of the new instance
        if (!reported_by_fallback && !instance._destroyed) {
          delete event_queues[key];
          set_registry_state(instance, 'failed');
        }
        instance.emitter.emit('error', err);

        notify_load_waiters(waiters, 'on_failure', err);
        if (on_failure) on_failure(err);
      }

      // The dependencies of a fallback were ready for the main load: they can have left the page since then
      cancel_dependencies = evaluate_dependencies(replaced ? null : options.required, parent_coordinator, key, run_step, terminate_with_error);
    };

    return instance;
  }

  // --- COORDINATORS ---

  // The elements with an attribute inside "root" and not inside another coordinator
  function scan_direct(root, attr_name) {
    return [].filter.call(root.querySelectorAll('[' + attr_name + ']'), function(element) {
      var current = element.parentElement;
      while (current && current !== root && !current.hasAttribute('data-e-components')) {
        current = current.parentElement;
      }
      return current === root;
    });
  }

  // The coordinators inside another one, not inside a child component, which start after it. If the element of one is a
  // component too, that component has to be ready
  function scan_free_subcoordinators(coordinator) {
    var root = coordinator.element;
    return scan_direct(root, 'data-e-components').filter(function(element) {
      var current = element.parentElement, component = component_of(element);
      if (component ? component_states[component._key] !== 'ready' : coordinator._is_in_order(element)) return false;
      while (current && current !== root) {
        if (current.hasAttribute('data-e-component')) return false;
        current = current.parentElement;
      }
      return true;
    });
  }

  // Starts several coordinators and, when each one finishes, the free ones that it has, at any depth. One already
  // started is waited for; one that failed only starts again if "owner" has. done() receives the first failure, or null
  function run_subcoordinators(elements, owner, done) {
    var
      remaining = elements.length,
      failure = null;
    if (!remaining) {
      if (done) done(null);
      return;
    }

    elements.forEach(function(element) {
      var
        started = coordinator_of(element),
        is_reused = !!started && !(owner._is_restart && started._state === 'failed'),
        is_waiting = is_reused && !has_finished(started),
        coordinator = is_reused ? started : create_coordinator_instance(element, null, owner);
      owner._pending.push(coordinator);

      function settle(err) {
        remove_pending(owner, coordinator);
        failure = failure || err || null;
        if (--remaining === 0 && done) done(failure);
      }

      function on_finished(err) {
        // Not a failure, and nothing else starts inside it
        if (is_destroyed_error(err)) {
          settle(null);
          return;
        }
        run_subcoordinators(scan_free_subcoordinators(coordinator), owner, function(inner_err) {
          settle(err || inner_err);
        });
      }

      if (is_reused && started._state === 'failed') {
        on_finished(started._failure);
      } else {
        coordinator.start(on_finished);
      }

      if (is_waiting) {
        fail_circular_waits();
      }
    });
  }

  // "starter" is the coordinator above it, or the component of the same element
  function create_coordinator_instance(element, config, starter) {
    var
      options = resolve_config(element, config),
      previous = coordinator_of(element),
      wanted_id = options.components || null,
      final_id = claim_id(wanted_id, previous, element),
      key = final_id,

      is_starting = false,
      start_callbacks = [],

    instance = {
      id: final_id,
      element: element,
      options: options,
      // The instances that it has started and waits for
      _pending: [],
      // As in "component_states", which only has the ones with ID
      _state: 'pending',
      _failure: null,
      // Started again: what failed inside it is tried again too
      _is_restart: !!previous,
      // Only the option: the attribute is read when each component starts
      _origin_option: config && config.origin ? String(config.origin) : null,
      _registry: registry_seq,
      _key: key,
      _wanted_id: wanted_id,
      _seq: ++instance_seq,
      _set_id: function(new_key, new_id) {
        key = this._key = new_key;
        final_id = this.id = new_id;
      },
      _destroy: function() {
        remove_observer(this);
        if (key && instances[key] !== this) return;
        // Its orchestration stops before the next step
        this._destroyed = true;
        if (key) leave_registry(this);
      },
      start: function(on_finished) {
        if (instance._destroyed) {
          if (on_finished) on_finished(destroyed_error(final_id));
          return;
        }
        if (instance._state === 'ready') {
          if (on_finished) on_finished();
          return;
        }
        if (on_finished) start_callbacks.push(on_finished);
        if (is_starting) return;
        is_starting = true;
        instance._failure = null;
        set_state('loading');

        function finish_coordinator(err) {
          is_starting = false;
          instance._pending = [];
          if (instance._destroyed) {
            err = destroyed_error(final_id);
          } else {
            instance._failure = err || null;
            if (err && final_id) report_failure(final_id, err);
            set_state(err ? 'failed' : 'ready');
          }
          var callbacks = start_callbacks;
          start_callbacks = [];
          callbacks.forEach(function(callback) {
            try {
              callback(err);
            } catch (e) {
              console.error('_components: Error in finalized coordinator callback:', e);
            }
          });
        }

        // The direct children by name (data-e-component)
        function scan_direct_children() {
          var children = Object.create(null);
          scan_direct(element, 'data-e-component').forEach(function(child) {
            var name = child.getAttribute('data-e-component');
            (children[name] = children[name] || []).push(child);
          });
          return children;
        }

        var
          first_children = scan_direct_children(),
          order_steps = parse_order_string(options.order),
          current_step = 0,
          // The step of each ID (see evaluate_dependencies)
          step_of_id = Object.create(null),
          declared_ids = [],
          // The elements of each step
          declared_nodes = [];
        instance._steps = order_steps;
        instance._step_of_id = step_of_id;
        instance._started_ids = Object.create(null);
        instance._is_in_order = function(node) {
          return declared_nodes.some(function(nodes) { return nodes.indexOf(node) !== -1; });
        };

        // The element of each name of a step, or null. The previous steps can have changed the children
        function find_nodes(step) {
          var children = null;
          return order_steps[step].map(function(name) {
            var
              nodes = first_children[name] || [],
              present = nodes.filter(function(node) { return element.contains(node); });
            // Rendered again
            if (nodes.length && !present.length) {
              children = children || scan_direct_children();
              present = children[name] || [];
            }
            // Moved to another place of the page, like a dialog to the end of <body>, it is still its child
            return present[0] || nodes.filter(is_connected)[0] || null;
          });
        }

        function id_of(node, name) {
          return node.getAttribute('data-e-component-id') || name;
        }

        function declare_step(step, nodes) {
          (declared_ids[step] || []).forEach(function(id) {
            delete step_of_id[id];
          });
          declared_ids[step] = [];
          declared_nodes[step] = nodes;
          nodes.forEach(function(node, n) {
            if (!node) return;
            var id = id_of(node, order_steps[step][n]);
            if (!(id in step_of_id)) {
              step_of_id[id] = step;
              declared_ids[step].push(id);
            }
          });
        }

        // Starts a child, and then its coordinators. done(true): a failure that stops the orchestration
        function start_child(node, name, done) {
          var
            id = id_of(node, name),
            existing = component_of(node),
            // One that failed is tried again, with the same ID
            is_reused = !!existing && component_states[existing._key] !== 'failed',
            is_waiting = is_reused && component_states[existing._key] !== 'ready',
            child = is_reused ? existing : create_component_instance(node, null, instance),
            old_key = child._key;
          instance._started_ids[id] = true;
          if (is_reused && old_key !== id) {
            settle_id(id);
            release_id(id, node);
            // It has another ID because of a component that is no longer in the page
            if (!instances[id]) {
              rename_instance(child, id, id);
              move_waits(old_key, id);
              announce_id(id);
            }
          }

          // Before it starts, so that its dependencies can see it
          instance._pending.push(child);

          function settle(is_failure) {
            remove_pending(instance, child);
            done(is_failure);
          }

          child.start(function() {
            // Destroyed by a "ready" listener
            if (!component_of(node)) {
              settle(false);
              return;
            }
            // Its own coordinator, if it has one, even without a name
            run_subcoordinators(node.hasAttribute('data-e-components') ? [node] : scan_direct(node, 'data-e-components'), instance, function(err) {
              settle(!!err);
            });
          }, function(err) {
            // One that has been destroyed does not stop the orchestration
            settle(!is_destroyed_error(err) && [undefined, null, false, 'false'].indexOf(child.options.required) === -1);
          });

          if (is_waiting) {
            fail_circular_waits();
          }
        }

        function run_coordinator_step() {
          if (instance._destroyed || current_step >= order_steps.length) {
            finish_coordinator();
            return;
          }
          // For the dependencies of its children
          instance._current_step = current_step;

          var
            group = order_steps[current_step],
            // Before the first one starts: it can require another one of the same step
            nodes = find_nodes(current_step),
            remaining = group.length,
            has_failed = false;
          declare_step(current_step, nodes);
          // The ones that failed start again before the rest, which can require them
          nodes.forEach(function(node) {
            var previous = node && component_of(node);
            if (previous && component_states[previous._key] === 'failed' && !instance._destroyed) {
              create_component_instance(node, null, instance);
            }
          });

          function on_child_done(is_failure) {
            has_failed = has_failed || is_failure;
            if (--remaining > 0) return;
            if (has_failed) {
              finish_coordinator(new Error('_components: Orchestration halted due to a failure in a required component.'));
            } else {
              current_step++;
              run_coordinator_step();
            }
          }

          group.forEach(function(name, n) {
            // The previous ones can have destroyed the coordinator
            if (nodes[n] && !instance._destroyed) {
              start_child(nodes[n], name, on_child_done);
              return;
            }
            if (!nodes[n]) {
              console.warn('_components: "' + name + '" is in the order of ' + (final_id ? 'the coordinator "' + final_id + '"' : 'a coordinator without ID') + ', but none of its direct children has that data-e-component. Skipped.');
            }
            on_child_done(false);
          });
        }

        order_steps.forEach(function(group, step) {
          declare_step(step, find_nodes(step));
        });
        run_coordinator_step();
      }
    };

    function set_state(state) {
      instance._state = state;
      if (key) {
        set_registry_state(instance, state);
      }
    }

    Object.defineProperty(element, element_coordinator_key, { value: instance, configurable: true });
    if (key) {
      register_instance(instance);
    }
    setup_observer(element, instance, starter);

    return instance;
  }

  // A coordinator without a name that the one above has started, or will start when it finishes
  function is_unnamed_subcoordinator(element) {
    if (element.getAttribute('data-e-components') || element.hasAttribute('data-e-component')) return false;
    if (element[element_coordinator_key]) return true;
    var above = element.parentElement;
    while (above && !above.hasAttribute('data-e-components')) { above = above.parentElement; }
    if (!above) return false;
    // The one above has no name either
    if (!above.getAttribute('data-e-components')) {
      var coordinator = coordinator_of(above);
      return coordinator ? !has_finished(coordinator) : is_unnamed_subcoordinator(above);
    }
    return registered_instances_of(above).some(function(instance) {
      return component_states[instance._key] !== 'ready' && component_states[instance._key] !== 'failed';
    });
  }

  // The element is, or is inside, a component with a coordinator above, which starts it after loading the component
  function is_started_by_parent_coordinator(element, search_root) {
    var current = element;
    while (current && current !== search_root) {
      if (current.hasAttribute && current.hasAttribute('data-e-component')) {
        // An ancestor component that is also a coordinator starts it too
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

  function initialize(element, config) {
    if (!element || element.nodeType !== 1) {
      console.error('_components: Expected an element or a plain object with options; nothing was started. For a list of nodes, call it with each element. Received:', element);
      return;
    }
    var
      options = resolve_config(element, config),
      is_coordinator = !!options.components,
      is_component = !!options.component;

    function run_coordinator(component) {
      var coordinator = create_coordinator_instance(element, config, component);
      coordinator.start(function(err) {
        if (is_destroyed_error(err)) return;
        run_subcoordinators(scan_free_subcoordinators(coordinator).filter(function(inner) {
          // The ones that scan() has started take care of what they have
          return coordinator._is_restart || !coordinator_of(inner);
        }), coordinator);
      });
      return coordinator;
    }

    if (is_component) {
      var component = create_component_instance(element, config);
      component.start(function() {
        if (is_coordinator) run_coordinator(component);
      });
      return component;
    }
    if (is_coordinator) {
      return run_coordinator();
    }
    console.warn('_components: The element has no "data-e-component" attribute and no non-empty "data-e-components" attribute (nor the "component" or "components" option); nothing was started:', element);
  }

  // _components(options) sets the configuration and returns a copy; _components(element, options) starts the element
  // and returns its instance
  _components.fn(function (element_or_config, config) {
    if (is_plain_object(element_or_config)) {
      configure(element_or_config);
      return { config: copy_config };
    }

    var _ref = initialize(element_or_config, config);
    return { ref: function () { return _ref; } };
  });

  _components.get = get_instance;
  _components.emit = emit;
  _components.order = order;
  _components.scan = scan;
  _components.autoScan = auto_scan;
  _components.resetCache = reset_cache;
  _components._registerStateObserver = register_state_observer;
  _components._unregisterStateObserver = unregister_state_observer;

  return _components;
}));
