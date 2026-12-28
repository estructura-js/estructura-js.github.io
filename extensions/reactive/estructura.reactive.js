/*!
Estructura / Reactive extension v1.24.2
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
  root._reactive = api;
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
    throw new Error('_reactive: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
  }

  // Loaded again with the same core (a repeated <script>, two bundles that share it): the first load stays as it is.
  // This one would give the same instance another internal state, without what is already registered in the first.
  if (_e.instance('reactive').config.locked) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('_reactive: this extension was already loaded. The second load was ignored.');
    }
    return _e.instance('reactive');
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

  // The lookup tables have no prototype: a name such as "constructor" or "toString" is not in them
  var
  boolean_attrs = _lookup({ disabled: true, checked: true, readonly: true, required: true, selected: true }),
  // Properties whose name is not the one of the attribute
  boolean_properties = _lookup({ readonly: 'readOnly' }),
  // Their "value" property is a number that reflects the attribute
  numeric_value_tags = _lookup({ LI: true, METER: true, PROGRESS: true }),
  // <input> types whose value the user cannot type or choose: their "value" is written as it is, with the text and
  // the spaces around the variable (see _check_two_way)
  fixed_value_types = _lookup({ hidden: true, submit: true, button: true, reset: true, image: true, checkbox: true, radio: true }),
  private_fns = _lookup({ on: true, off: true, stop: true, event: true }),
  re_vars = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/,
  url_attrs = _lookup({ href: true, src: true, action: true, formaction: true, 'xlink:href': true, poster: true, cite: true, background: true }),
  data_url_attrs = _lookup({ src: true, poster: true }),
  // These elements load their URL as a full document (an SVG image runs its scripts there): no "data:" URL is safe.
  frame_tags = _lookup({ iframe: true, frame: true, embed: true, object: true }),
  // SVG animations write the attribute named in "attributeName" with the values of these attributes
  animation_tags = _lookup({ animate: true, set: true, animatetransform: true, animatemotion: true }),
  animation_values = _lookup({ values: true, to: true, from: true, by: true }),
  // Their text is code or raw markup, never a template. Upper case: SVG names its <script> in lower case.
  uncompiled_text_tags = _lookup({ SCRIPT: true, NOSCRIPT: true }),
  // Node (text or attribute) -> { text, template, owners, typed }: the last text written in it, its template, the marks
  // of the instances that gave it that text (not their state, which would stay in memory as long as the node) and, if the
  // user has changed the control since then, the value that those instances read from it. It is shared by all the
  // instances and outlives off(): a value of the state that contains the delimiters is data, never a template (see
  // _is_written_text).
  written_values = new WeakMap(),
  // Root -> what its instances know, until off(): { expressions, texts }, the expressions that the page uses there, and
  // the texts with the delimiters that came from the state (see _is_state_expression)
  known_by_root = new WeakMap(),
  // The number of assignments to all the states and, for each "input" or "change" event, the ones that there were when
  // it began in its window, before the listeners of the page ran (see _note_event)
  assignment_count = 0,
  event_assignments = new WeakMap();

  // The handlers of an ancestor can run before the root gets the event (the ones of Handlers are in <html>, in the
  // capture phase). It is one listener per window, for all the instances: adding it again does nothing (and it is needed
  // after document.open(), which removes it), and it keeps none of them in memory.
  function _note_event(event) {
    event_assignments.set(event, assignment_count);
  }

  function _lookup(entries) {
    return Object.assign(Object.create(null), entries);
  }

  function _error(message) {
    var e = new Error(message);
    e.name = '';
    throw e;
  }

  // Text of anything that can be thrown: an Error, a String, null, and also objects that have no text or that fail when
  // they are read (a revoked Proxy). This function never throws.
  function _error_message(e) {
    try { return e && typeof e.message === 'string' ? e.message : String(e); }
    catch (no_text) {
      try { return Object.prototype.toString.call(e); }
      catch (no_type) { return '[unknown error]'; }
    }
  }

  // Name of an element or attribute in lower case and without its prefix: "svg:set" is "set", and "x:href" is "href".
  // The prefix is free in a DOM built with createElementNS(), setAttributeNS() or an XML parser.
  function _local_name(name) {
    return typeof name === 'string' ? name.toLowerCase().replace(/^.*:/, '') : '';
  }

  // Whether an SVG animation writes a URL attribute ("href", "xlink:href" or with another prefix)
  function _is_animated_url(attribute_name) {
    return !!url_attrs[_local_name(String(attribute_name || '').trim())];
  }

  function _sanitize(value, ctx) {
    if (value === null || value === undefined || !ctx || typeof ctx.name !== 'string') { return value; }

    var name = ctx.name.toLowerCase();

    // Any interpolated attribute whose name starts with "on" (event handlers), except boolean element properties.
    if (ctx.type === 'attribute' && name.indexOf('on') === 0 && !(ctx.element && typeof ctx.element[name] === 'boolean')) {
      console.warn('Estructura Reactive: interpolated "' + ctx.name + '" attribute blocked.', ctx.element);
      return '';
    }

    var tag = _local_name(ctx.element && (typeof ctx.element.localName === 'string' ? ctx.element.localName : ctx.element.tagName));
    var urls;

    if (animation_tags[tag] && name === 'attributename') {
      // The animated attribute is part of the template: a variable cannot turn the animation into one of a URL
      if (!_is_animated_url(value)) { return value; }
      console.warn('Estructura Reactive: interpolated "' + ctx.name + '" of a URL blocked.', ctx.element);
      return '';
    }

    if (animation_tags[tag] && animation_values[name] && typeof ctx.element.getAttribute === 'function' && _is_animated_url(ctx.element.getAttribute('attributeName'))) {
      // "values" is a list separated by ";". No "data:" URL is allowed, as in "href".
      urls = String(value).split(';');
    }
    // "data" is a URL only in <object>; elsewhere it is a free attribute.
    else if (url_attrs[name] || url_attrs[_local_name(name)] || (name === 'data' && tag === 'object')) {
      urls = [value];
    }
    else { return value; }

    for (var i = 0; i < urls.length; i++) {
      // Browsers ignore spaces and control characters inside the scheme ("java\tscript:").
      var url = String(urls[i]).replace(/[\x00-\x20\x7f-\x9f]+/g, '').toLowerCase();
      var media_data_url = data_url_attrs[name] && !frame_tags[tag] && /^data:(image|video|audio)\//.test(url);
      if (/^(javascript|vbscript):/.test(url) || (/^data:/.test(url) && !media_data_url)) {
        console.warn('Estructura Reactive: unsafe URL blocked in "' + ctx.name + '".', ctx.element);
        return '';
      }
    }
    return value;
  }

  var _reactive = _e.instance('reactive');
  _lock_options(_reactive, 'reactive', { args: 'array', handlers: 'hidden', collision: 'general' });
  _reactive.subtype('browser-dom');
  // Any element is a "Node", also those missing from the core map (SVG children, the newest elements of the browsers...)
  _reactive.subtype({
    'Object': function (input) {
      return input && input.nodeType === 1 && typeof input.tagName === 'string' ? 'Node' : false;
    }
  });
  _reactive.sanitize = _sanitize;

  _reactive.fn(function (_reactive_node, _reactive_config) {
    var _reactive_node_type = _reactive.type(_reactive_node), _reactive_root_type = _reactive_node && _reactive_node.nodeType;
    // A comment, an attribute or a DocumentFragment (except a ShadowRoot, which has a "host") are a "Node" for the core,
    // but there is nothing to follow in them
    if ((!_reactive_node_type['Node'] && !_reactive_node_type['Document']) ||
      (_reactive_root_type !== 1 && _reactive_root_type !== 3 && _reactive_root_type !== 9 && !(_reactive_root_type === 11 && _reactive_node.host))) {
      _error('The root must be an element, a text node, a ShadowRoot or a document, not "' + _reactive_node_type.join(', ') + '".');
    }
    // A node outside the document is never rendered, and inserting it later does not bind it (see _is_bound_node_connected)
    if (_reactive_node.isConnected === false) {
      _error('The root must be connected to a document: insert it before creating the instance.');
    }

    function _extract_variable_fn(callback) {
      return function (text, last_position) {
        var end = last_position || 0;
        while (true) {
          var prefix = text.indexOf(re_prefix, end);
          if (prefix === -1) { return; }

          var postfix = text.indexOf(re_postfix, prefix + re_prefix.length);
          if (postfix === -1) { return; }

          var name = text.slice(prefix + re_prefix.length, postfix).trim();
          var is_var = re_vars.test(name);

          postfix = postfix + re_postfix.length;

          if (callback) {
            try { name = callback(name, { expr: !is_var, start: prefix, end: postfix }); }
            catch (e) { _error('Variables processor error: ' + _error_message(e)); }
          }

          if (name) {
            return {
              variable: name,
              start: prefix,
              end: postfix,
              expr: !is_var
            };
          }

          end = postfix;
        }
      }
    }

    var
    re_prefix = '{{',
    re_postfix = '}}',
    extract_variables_fn = _extract_variable_fn(),
    extract_variables_processor = null,
    sanitizer = null;

    if (_reactive_config) {
      if (typeof _reactive_config !== 'object') {
        _error('Reactive config. must be an object.');
      }

      if (_reactive_config.variables_prefix && typeof _reactive_config.variables_prefix === 'string') {
        re_prefix = _reactive_config.variables_prefix;
      }

      if (_reactive_config.variables_postfix && typeof _reactive_config.variables_postfix === 'string') {
        re_postfix = _reactive_config.variables_postfix;
      }

      if (_reactive_config.variables_preprocessor && typeof _reactive_config.variables_preprocessor === 'function') {
        extract_variables_fn = _extract_variable_fn(_reactive_config.variables_preprocessor);
      }

      if (_reactive_config.variables_processor && typeof _reactive_config.variables_processor === 'function') {
        extract_variables_processor = _reactive_config.variables_processor;
      }

      if (_reactive_config.sanitizer === false || typeof _reactive_config.sanitizer === 'function') {
        sanitizer = _reactive_config.sanitizer;
      }
    }

    if (_reactive_node.nodeType === 9) {
      _reactive_node = _reactive_node.documentElement;
    }

    var
    _reactive_exposed_object = Object.create(null),
    // While an "input" or "change" event is handled: the node of the two-way binding of its control
    _reactive_input_node,
    // To know whether a variable was assigned during an event: the number of the last assignment of each one, and the
    // assignments that there were when each event began (see _reactive_state_input_start)
    last_assignments = new Map(),
    root_assignments = new WeakMap(),
    created_at = ++assignment_count,
    // While the observer is active, it compiles the templates that other code writes
    is_observing = false;

    var
    render_pending_updates = new Map(),
    render_is_flush_scheduled = false,
    events = _lookup({
      createdVariable: false,
      deletedVariable: false,
      beforeMutateVariable: false,
      afterMutateVariable: false,
      reactiveOn: false,
      reactiveOff: false,
      reactiveStop: false,
    });

    _reactive_exposed_object.on = _reactive_state_on;
    _reactive_exposed_object.stop = _reactive_state_stop;
    _reactive_exposed_object.off = _reactive_state_off;
    _reactive_exposed_object.event = function (eventName, fn) {
      if (!eventName || typeof eventName !== 'string' || typeof events[eventName] === 'undefined') {
        _error('Unrecognized event: ' + eventName);
      }

      if (typeof fn !== 'function') {
        _error('Cannot use with event: ' + String(fn));
      }

      events[eventName] = function () {
        try { fn.apply(null, arguments); }
        catch (e) { _error(eventName + ' event error: ' + _error_message(e)); }
      }
    }

    var _reactive_exposed_state = new Proxy(_reactive_exposed_object, {
      set: function (target, property, value) {
        if (typeof property !== 'string') {
          _error('Cannot use symbol as property name: ' + String(property));
        }

        if (private_fns[property]) {
          _error('Cannot use private method name: ' + property);
        }

        last_assignments.set(property, ++assignment_count);
        // NaN is not equal to itself: assigning it again is not a change either
        if (target[property] !== value && (value === value || target[property] === target[property])) {
          target[property] = value;
          if (typeof value === 'string') { _note_state_text(property, value, []); }
          _schedule_render(property, _reactive_input_node);
        }
        return true;
      },
      // Its nodes are still bound: they show the variable without a value, until it is assigned again
      deleteProperty: function (target, property) {
        if (private_fns[property]) {
          _error('Cannot use private method name: ' + property);
        }

        if (typeof property === 'string' && property in target) {
          last_assignments.set(property, ++assignment_count);
          delete target[property];
          _schedule_render(property);
        }
        return true;
      }
    });

    // Only the binding of the control whose event made the assignment (excluded_node) is left out of the render. A later
    // assignment before the render (e.g. another listener that normalizes the value) must reach that control too.
    function _schedule_render(variableName, excluded_node) {
      render_pending_updates.set(variableName, excluded_node || undefined);
      if (!render_is_flush_scheduled) {
        render_is_flush_scheduled = true;
        Promise.resolve().then(_render_flush_updates);
      }
    }

    function _render_flush_updates() {
      var updates = render_pending_updates;
      render_pending_updates = new Map();
      render_is_flush_scheduled = false;
      _throw_errors(_reactive_state_render(updates));
    }

    var
    variables,
    variables_nodes,
    attribute_registry,
    expr_registry,
    reactive_templates,
    rendered_values,
    attr_owners,
    waiting_selects,
    changed_selects,
    checked_radios,
    shown_values,
    added_options,
    removed_options,
    // While the observer processes a batch: the variables that lost all their bindings (see the observer)
    deleted_in_batch = null,
    // Identifies this instance in written_values
    owner_mark = {},
    // Expression text -> virtual key, and position -> number of keys. Kept across off()/on() so a key never changes
    // its expression.
    expr_keys = new Map(),
    expr_key_counts = new Map(),
    known = { expressions: expr_keys, texts: new Map() },
    last_warned_expression = null;

    function _reactive_registries() {
      variables = new Map(); // variable name -> Set of the nodes bound to it
      variables_nodes = new WeakMap();
      attribute_registry = new WeakMap();
      expr_registry = new Map();
      reactive_templates = new WeakMap();
      // Last value written in each node, to tell the mutations of the library from the ones of other code
      rendered_values = new WeakMap();
      // A removed attribute (e.g. a boolean set to false) loses its ownerElement; keep it to set it again later
      attr_owners = new WeakMap();
      // The <select> elements without the option for the value of the state (see _select_state_option), each one with the
      // option that had that value until it got another one (or null), and the ones of them whose options have just changed
      waiting_selects = new Map();
      changed_selects = new Set();
      // The radio buttons that a render has checked (see _reactive_state_radio_group)
      checked_radios = new Set();
      // What each <input> showed once the state wrote its value, or the user typed it
      shown_values = new WeakMap();
      // The new options of the changes that the observer is processing (option -> number of its change), and the ones that
      // have been taken out of their <select> (see _is_shown_by_browser)
      added_options = new Map();
      removed_options = new WeakSet();
    }

    _reactive_registries();

    var _node_types = {
      'add': {
        '3': function (node) {
          // Already bound (moved inside the root): its text is a rendered value, not a template
          if (variables_nodes.has(node) || _is_written_text(node)) { return; }

          var parent = node.parentNode;
          if (parent && uncompiled_text_tags[parent.nodeName.toUpperCase()]) { return; }

          var parsed = _parse_template(node);
          if (!parsed) { return; }

          if (parent && parent.nodeName === 'TEXTAREA') {
            _check_two_way(parent, 'a <textarea>', parsed);

            var registry = attribute_registry.get(parent) || Object.create(null);
            var previous = registry['value'];

            if (previous && previous !== node) {
              // Two bound text nodes inside the same <textarea>
              if (previous.parentNode === parent && variables_nodes.has(previous)) {
                var boundVars = variables_nodes.get(previous);
                _error('a <textarea> takes a single variable, and it is already bound to "' + boundVars[0] + '".');
              }
              // The bound node left the <textarea> (e.g. "textContent" replaced it). Once removed it has no
              // parent, so _delete_variable() could not clear this entry: release it here.
              if (!_reactive_node.contains(previous)) { _delete_variable(previous); }
            }

            registry['value'] = node;
            attribute_registry.set(parent, registry);
          }

          _bind(node, parsed.template, parsed.variables);
        },

        '2': function (node) {
          // Already bound (its element moved inside the root). A changed attribute is released first
          // by the observer, so it is compiled again.
          if (variables_nodes.has(node)) { return; }

          if (typeof node.value !== 'string' || node.value.indexOf(re_prefix) === -1 || _is_written_text(node)) {
            return;
          }

          var parsed = _parse_template(node);
          if (!parsed) { return; }

          var template = parsed.template;
          var extracted = parsed.variables;

          if (node.name === 'value' || node.name === 'checked') {
            _check_two_way(node.ownerElement, '"' + node.name + '"', parsed);
          }

          // A boolean attribute takes the value of a single variable: with several, the last one to change
          // would decide, and the text around the template is never written.
          if (boolean_attrs[node.name] && (template.length > 3 || /\S/.test(template[0] + template[2]))) {
            console.warn('Estructura Reactive: boolean attribute "' + node.name + '" takes a single variable or expression; only "' + extracted[0] + '" is bound.', node.ownerElement);
            extracted = extracted.slice(0, 1);
          }

          var owner = node.ownerElement;
          if (owner) {
            // Without a prototype: an attribute named "__proto__" is an entry like any other
            var registry = attribute_registry.get(owner) || Object.create(null);
            registry[node.name] = node;
            attribute_registry.set(owner, registry);
            attr_owners.set(node, owner);
          }

          _bind(node, template, extracted);

          // Added later, it is not rendered now: if the option of the state is not there either, it waits for it
          if (deleted_in_batch && node.name === 'value' && owner && owner.nodeName === 'SELECT') {
            try { if (!_has_option(owner.options, _execute_template(template))) { waiting_selects.set(owner, null); } }
            catch (e) { /* A value without text: the error is the one of its render */ }
          }
        },

        // An element, or a ShadowRoot
        '1': function (node) {
          var walker = _node_walker(node), errors = [];
          for (var current = node; current; current = walker.nextNode()) {
            if (current.nodeType === 3) {
              if (current.data.indexOf(re_prefix) !== -1) { _compile_node(current, errors); }
              continue;
            }

            var attrs = current.nodeType === 1 ? _template_attributes(current) : [];
            for (var i = 0; i < attrs.length; i++) { _compile_node(attrs[i], errors); }
          }
          _throw_errors(errors);
        }
      },
      'del': {
        '3': function (node) {
          _delete_variable(node);
        },

        '2': function (node) {
          if (node.ownerElement) {
            _delete_attr_variable(node.ownerElement, node.nodeName);
          }
          else {
            _delete_variable(node);
          }
        },

        '1': function (node) {
          var walker = _node_walker(node);
          for (var current = node; current; current = walker.nextNode()) {
            if (current.nodeType === 3) {
              _delete_variable(current);
              continue;
            }

            // From the registry, not from the attributes present: a boolean attribute set to false is not there
            for (var name in attribute_registry.get(current)) { _delete_attr_variable(current, name); }
          }
        }
      }
    };

    // An incorrect template does not leave the other nodes that are added with it without compiling
    function _compile_node(node, errors) {
      try { _node_types.add[node.nodeType](node); }
      catch (e) { errors.push(e); }
    }

    function _node_walker(node) {
      return document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, null, false);
    }

    // The attributes of an element. In a <form>, a control named "attributes" takes the place of the property.
    function _attributes(element) {
      var attributes = element.attributes;
      if (!attributes || typeof attributes.getNamedItem !== 'function') {
        attributes = Object.getOwnPropertyDescriptor(Element.prototype, 'attributes').get.call(element);
      }
      return attributes;
    }

    // The attributes of an element with the delimiters. The browser takes long to create the object of every attribute
    // of a page, so they are looked at by name first.
    function _template_attributes(element) {
      if (!Element.prototype.hasAttributes.call(element) || _has_only_plain_attributes(element)) { return []; }
      return Array.prototype.filter.call(_attributes(element), function (attr) { return attr.value.indexOf(re_prefix) !== -1; });
    }

    // false also if the name does not give the attribute (it has upper case letters, or another one has the same name
    // and another namespace), and in the browsers without getAttributeNames()
    function _has_only_plain_attributes(element) {
      var proto = Element.prototype, names = proto.getAttributeNames ? proto.getAttributeNames.call(element) : [''];
      for (var i = 0; i < names.length; i++) {
        var value = proto.getAttribute.call(element, names[i]);
        if (value === null || value.indexOf(re_prefix) !== -1 || names.indexOf(names[i]) !== i) { return false; }
      }
      return true;
    }

    // Whether the library wrote in this node a value with the delimiter in it: a value of the state, shown as it is.
    // That text is not compiled as a template when the node comes back to the root, when other code changes it, or
    // after off() and on(). The delimiters of the text around the variables do not count (a template that
    // variables_preprocessor ignores, or the one of an instance with other delimiters).
    function _is_written_text(node) {
      var written = written_values.get(node);
      return !!written && _has_state_delimiter(written.text, written.template);
    }

    function _has_state_delimiter(text, template) {
      if (text.indexOf(re_prefix) === -1) { return false; }
      var count = text.split(re_prefix).length - 1;
      for (var i = 0; count > 0 && i < template.length; i += 2) { count -= template[i].split(re_prefix).length - 1; }
      return count > 0;
    }

    // An element that shows its "value" as content (<output>) gets new text nodes with it: they are written text too
    function _mark_written_text(element, value, template) {
      var walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, null, false);
      for (var text = walker.nextNode(); text; text = walker.nextNode()) {
        if (text.data.indexOf(value) !== -1) { written_values.set(text, { text: text.data, template: template, owners: [owner_mark] }); }
      }
    }

    // Notes a text that came from the state, if it has the delimiters: the last one of each variable and, for a value
    // that is not a String and for what several values make together, the last one that each template has shown.
    // "around" is the text of the page in it.
    function _note_state_text(key, text, around) {
      if (text.indexOf(re_prefix) === -1) { return; }
      known.texts.set(key, { text: _without_spaces(text), around: around.map(_without_spaces) });
    }

    // A copy of a text can change its spaces, as innerText does
    function _without_spaces(text) {
      return text.replace(/\s+/g, '');
    }

    // Whether an expression (with its delimiters, "text") of a node came from the state of this instance or of another
    // one whose root the node is in. It is data that the browser or other code copied to a node that the library did not
    // write (a line break in a "contenteditable", cloneNode()...), and variables_processor, which can evaluate it, must
    // not get it. One that the page already uses there is not data, whoever writes it again.
    function _is_state_expression(expression, text, node) {
      var is_used = false, is_data = false;
      text = _without_spaces(text);

      function search(noted) {
        is_data = is_data || (noted.text.indexOf(text) !== -1 && !noted.around.some(function (part) { return part.indexOf(text) !== -1; }));
      }

      for (var parent = node; parent && !is_used; parent = _parent(parent)) {
        (known_by_root.get(parent) || []).forEach(function (instance) {
          is_used = is_used || instance.expressions.has(expression);
          instance.texts.forEach(search);
        });
      }
      if (is_used || !is_data) { return false; }

      if (last_warned_expression !== text) {
        last_warned_expression = text;
        console.warn('Estructura Reactive: the expression "' + expression + '" came in a value of the state, so it is not compiled as a template.');
      }
      return true;
    }

    // The element of an attribute or of a ShadowRoot, or the parent of any other node. In a <form>, a control named
    // "parentNode" takes the place of the property.
    function _parent(node) {
      if (node.nodeType === 2) { return node.ownerElement; }
      return Object.getOwnPropertyDescriptor(Node.prototype, 'parentNode').get.call(node) || (node.nodeType === 11 && node.host) || null;
    }

    // A two-way binding takes one variable. Spaces around it are dropped; with other text around it in a control that
    // the user edits, what the user types cannot be told from that text, so the binding is only from the state to the
    // control (see _bound_variable).
    function _check_two_way(element, place, parsed) {
      if (parsed.variables.length > 1) {
        _error(place + ' takes a single variable, not: ' + parsed.variables.join(', ') + '.');
      }

      var is_edited = element.nodeName === 'TEXTAREA' || element.nodeName === 'SELECT' || (element.nodeName === 'INPUT' && !fixed_value_types[element.type]);
      if (place === '"checked"' || !is_edited) { return; }

      if (parsed.template.length === 3 && !/\S/.test(parsed.template[0] + parsed.template[2])) {
        parsed.template[0] = parsed.template[2] = '';
      }
      else {
        console.warn('Estructura Reactive: ' + place + ' has text around "' + parsed.variables[0] + '": what the user types is not written to the state.', element);
      }
    }

    // The template of a text node or an attribute, and its variables
    function _parse_template(node) {
      var template = _compile_template(node);
      if (template.length <= 1) { return; }

      var extracted = [];
      for (var i = 1; i < template.length; i += 2) {
        var variable = template[i];
        if (extracted.indexOf(variable) === -1) {
          extracted.push(variable);
        }
      }

      return {
        template: template,
        variables: extracted
      };
    }

    // The same expression always maps to the same key; different expressions found at the same
    // positions of different nodes get distinct keys ("_e_7_18", "_e_7_18_2", ...).
    function _expression_key(result) {
      var key = expr_keys.get(result.variable);
      if (key) { return key; }

      var base = '_e_' + result.start + '_' + result.end, count = (expr_key_counts.get(base) || 0) + 1;
      key = count === 1 ? base : base + '_' + count;

      expr_keys.set(result.variable, key);
      expr_key_counts.set(base, count);
      return key;
    }

    function _compile_template(node) {
      var text = node.nodeValue;
      var segments = [];
      var last_position = 0;
      var position = 0;
      var result;

      while ((result = extract_variables_fn(text, position)) !== undefined) {
        position = result.end;
        // An expression that is already registered is not evaluated again
        if (result.expr && !expr_keys.has(result.variable) && _is_state_expression(result.variable, text.slice(result.start, result.end), node)) { continue; }

        var varName = result.expr ? _expression_key(result) : result.variable;
        if (private_fns[varName]) {
          _error('"' + varName + '" is a method of the state and cannot be used as a variable.');
        }
        if (result.expr && !expr_registry.has(varName)) {
          expr_registry.set(varName, result.variable);
        }
        segments.push(text.slice(last_position, result.start));
        segments.push(varName);
        last_position = result.end;
      }

      segments.push(text.slice(last_position));
      return segments;
    }

    function _execute_template(compiled) {
      var renderedText = compiled[0];
      for (var i = 1; i < compiled.length; i += 2) {
        var val = _reactive_exposed_state[compiled[i]];
        renderedText += (val !== undefined ? _value_text(val) : '') + compiled[i + 1];
      }
      return renderedText;
    }

    // String(), and not "+": an object with a text and a number (a date, for example) gives its text. One that only has
    // the number (valueOf()) gives the number: an object, also of another window, or a function.
    function _value_text(value) {
      var text = String(value);
      return (value !== null && typeof value === 'object' && text === Object.prototype.toString.call(value)) ||
        (typeof value === 'function' && value.toString === Function.prototype.toString) ? '' + value : text;
    }

    // The text for an attribute, once the sanitizer has looked at it
    function _attribute_text(template, name, element, variableName) {
      var text = _execute_template(template), sanitize_fn = sanitizer === null ? _reactive.sanitize : sanitizer;
      if (typeof sanitize_fn !== 'function') { return text; }

      text = sanitize_fn(text, { type: 'attribute', name: name, element: element, variable: variableName });
      return text === null || text === undefined ? '' : String(text);
    }

    // The element of a bound node: a removed attribute no longer has it
    function _bound_element(node) {
      return node.nodeType === 2 ? node.ownerElement || attr_owners.get(node) : node.parentNode;
    }

    // An attribute is in the DOM through its element: Attr.isConnected is always false.
    function _is_bound_node_connected(node) {
      var place = node.nodeType === 2 ? _bound_element(node) : node;
      return !!place && place.isConnected;
    }

    function _release(node) {
      var element = node.nodeType === 2 ? _bound_element(node) : null;
      if (element) { _delete_attr_variable(element, node.nodeName); }
      else { _delete_variable(node); }
    }

    function _delete_variable(node) {
      var varsInNode = variables_nodes.get(node);
      if (!varsInNode) { return; }

      if (node.nodeType === 3 && node.parentNode && node.parentNode.nodeName === 'TEXTAREA') {
        var registry = attribute_registry.get(node.parentNode);
        if (registry && registry['value'] === node) {
          delete registry['value'];
        }
      }

      _unbind(node);
    }

    // Takes a node out of the registry, and announces the variables left without nodes
    function _unbind(node) {
      var names = variables_nodes.get(node) || [], errors = [];
      variables_nodes.delete(node);
      reactive_templates.delete(node);
      rendered_values.delete(node);

      for (var i = 0; i < names.length; i++) {
        var nodes = variables.get(names[i]);
        if (!nodes || !nodes.delete(node) || nodes.size) { continue; }
        variables.delete(names[i]);
        // A callback that throws does not leave the node in the rest of its variables
        try { _reactive_state_on_variable_del(names[i]); }
        catch (e) { errors.push(e); }
      }

      _throw_errors(errors);
    }

    function _delete_attr_variable(element, attrName) {
      var registry = attribute_registry.get(element);
      if (registry && registry[attrName]) {
        var node = registry[attrName];
        delete registry[attrName];
        if (attrName === 'value') { waiting_selects.delete(element); }
        _unbind(node);
      }
    }

    function _bind(node, template, names) {
      var errors = [];
      if (!reactive_templates.has(node)) { reactive_templates.set(node, template); }

      for (var i = 0; i < names.length; i++) {
        // A callback that throws does not leave the node out of the rest of its variables
        try { _add_variable(node, names[i]); }
        catch (e) { errors.push(e); }
      }
      _throw_errors(errors);
    }

    function _add_variable(node, variableName) {
      var names = variables_nodes.get(node);
      if (!names) { variables_nodes.set(node, names = []); }
      if (names.indexOf(variableName) !== -1) { return; }
      names.push(variableName);

      var is_new_variable = !variables.has(variableName);
      if (is_new_variable) { variables.set(variableName, new Set()); }
      variables.get(variableName).add(node);

      if (is_new_variable) {
        _reactive_state_on_variable_add(variableName);
      }
    }

    function _mutations_iterator(mode, nodes, errors) {
      for (var j = 0; j < nodes.length; j++) {
        // The observer runs once all the mutations have happened. A removed node that is inside the root again was moved
        // there, and keeps its bindings (its templates are already rendered). An added one that is no longer inside is not
        // compiled: it is not shown, and out of the root it is not known if its text came from the state.
        if (_reactive_node.contains(nodes[j]) === (mode === 'del')) { continue; }
        var node_type = nodes[j].nodeType + '';
        if (_node_types[mode][node_type]) {
          try { _node_types[mode][node_type](nodes[j]); }
          catch (e) { errors.push(e); }
        }
      }
    }

    // The attribute of a record, which has the local name and the namespace: "href" for "xlink:href"
    function _mutated_attribute(mutation) {
      var attributes = _attributes(mutation.target), namespace = mutation.attributeNamespace, name = mutation.attributeName;
      var node = namespace ? attributes.getNamedItemNS(namespace, name) : attributes.getNamedItem(name);
      if (node || !namespace) { return { node: node, name: node ? node.name : name }; }

      // Removed: its name is the one of its entry in the registry
      var registry = attribute_registry.get(mutation.target);
      for (var key in registry) {
        if (registry[key].localName === name && registry[key].namespaceURI === namespace) { return { node: null, name: key }; }
      }
      return { node: null, name: name };
    }

    // Whether the browser shows an option by itself: it is the first one that is not disabled, or it was when it was
    // added, and the ones before it are new too and were added later (a page that adds its data and then puts "Choose…"
    // in front). Only for the changes of one batch of the observer: between two, the page can have chosen it.
    function _is_shown_by_browser(select, shown) {
      if (shown === select.querySelector('option:not(:disabled)')) { return true; }
      if (!added_options.has(shown) || shown.defaultSelected || select.size > 1) { return false; }

      var options = select.querySelectorAll('option:not(:disabled)');
      for (var i = 0; options[i] !== shown; i++) {
        if (!(added_options.get(options[i]) > added_options.get(shown))) { return false; }
      }
      return true;
    }

    // Notes the new options of a change, with its number. One that was already in the page and moves is not new.
    function _note_options(mutation, number) {
      _each_option(mutation.removedNodes, function (option) { removed_options.add(option); added_options.delete(option); });
      _each_option(mutation.addedNodes, function (option) { if (!removed_options.has(option)) { added_options.set(option, number); } });
    }

    // Calls callback(option) for the options of a list of nodes, also for the ones inside an <optgroup>
    function _each_option(nodes, callback) {
      Array.prototype.forEach.call(nodes, function (node) {
        if (node.nodeName === 'OPTION') { callback(node); }
        else if (node.nodeName === 'OPTGROUP') { _each_option(node.childNodes, callback); }
      });
    }

    // The option for the value of the state can arrive after that value, be taken out for a while, or have a template as
    // its value: the <select> waits for it, and shows it when it is there. Meanwhile the browser shows, by itself, none or
    // the first one, or a disabled one that only asks for a choice, or the one that had that value. Any other one was
    // chosen by the page, which does not have to emit an event, and it is not changed.
    function _select_state_option(select) {
      var value = _select_value(select), shown = select.options[select.selectedIndex], renamed = waiting_selects.get(select);
      if (value !== null && !_has_option(select.options, value)) { return; }

      waiting_selects.delete(select);
      if (value === null) { return; }
      if (!shown || (!select.multiple && (shown === renamed || shown.matches(':disabled') || _is_shown_by_browser(select, shown)))) { select.value = value; }
    }

    // An option has got another value. If it had the one of the state, the <select> looks for the option that has it now,
    // or waits for it, also if it was the selected one: nobody has chosen its new value.
    function _note_renamed_option(option, old_value, is_selected) {
      var select = option.closest('select');
      if (select && (is_selected || !waiting_selects.has(select)) && _select_value(select) === old_value) { waiting_selects.set(select, is_selected ? option : null); }
    }

    // Notes the <select> that a changed node is in, if it waits for an option
    function _note_changed_select(node) {
      if (!waiting_selects.size) { return; }
      var element = node.nodeType === 1 ? node : _parent(node);
      var select = element && element.nodeType === 1 && Element.prototype.closest.call(element, 'select');
      if (waiting_selects.has(select)) { changed_selects.add(select); }
    }

    // Once all the changes of a render or of a batch of the observer are done. The sanitizer can throw.
    function _select_state_options(errors) {
      var selects = changed_selects;
      changed_selects = new Set();
      selects.forEach(function (select) {
        try { _select_state_option(select); }
        catch (e) { errors.push(e); }
      });
    }

    // The value of the state for a <select>, or null if it has no binding
    function _select_value(select) {
      var variableName = _bound_variable(select, 'value');
      return variableName ? _attribute_text(['', variableName, ''], 'value', select, variableName) : null;
    }

    // Whether some of the nodes is an option with that value, or an <optgroup> with it
    function _has_option(nodes, value) {
      return Array.prototype.some.call(nodes, function (node) {
        return node.nodeName === 'OPTGROUP' ? _has_option(node.childNodes, value) : node.nodeName === 'OPTION' && node.value === value;
      });
    }

    function _process_mutation(mutation, number) {
      // A node that has already left the root is only released: the record of its removal does it
      if (mutation.type !== 'childList' && !_reactive_node.contains(mutation.target)) { return; }

      var node_type = mutation.target.nodeType + '';
      switch (mutation.type) {
        case 'childList':
          // Removed nodes first: a node replaced in the same mutation (e.g. through "textContent")
          // is released before its replacement is registered.
          var errors = [];
          _mutations_iterator('del', mutation.removedNodes, errors);
          _mutations_iterator('add', mutation.addedNodes, errors);

          var select = mutation.target.nodeName === 'OPTGROUP' ? mutation.target.parentNode : mutation.target;
          if (select && select.nodeName === 'SELECT') {
            _note_options(mutation, number);
            if (mutation.removedNodes.length && !waiting_selects.has(select) && _has_option(mutation.removedNodes, _select_value(select))) { waiting_selects.set(select, null); }
          }
          _throw_errors(errors);
        break;
        case 'attributes':
          var element = mutation.target;
          var attribute = _mutated_attribute(mutation), attrNode = attribute.node, attrName = attribute.name;

          var registry = attribute_registry.get(element), bound = registry && registry[attrName];
          if (bound) {
            // Written by the library, or by other code (e.g. classList): the binding stays, and the next change
            // of the variable writes the whole attribute again. It ends if the attribute is removed (except a
            // boolean one, which is removed when false), gets another template or was written by another instance: the
            // last one that writes it keeps it. A delimiter that came with a value of the state is not another template
            // (see _is_written_text).
            var is_own = attrNode === bound && attrNode.value === rendered_values.get(bound), written = written_values.get(bound);
            var has_template = !!attrNode && !is_own && attrNode.value.indexOf(re_prefix) !== -1 && !_is_written_text(attrNode) && !!_parse_template(attrNode);
            var is_ours = !written || written.owners.indexOf(owner_mark) !== -1;
            if (!has_template && is_ours && (attrNode === bound || boolean_attrs[attrName])) { return; }
          }

          _delete_attr_variable(element, attrName);
          if (attrNode) {
            _node_types.add['2'](attrNode);
          }
        break;
        case 'characterData':
          if (variables_nodes.has(mutation.target) && mutation.target.data === rendered_values.get(mutation.target)) { return; }

          // Comments also produce "characterData" records
          if (_node_types.del[node_type]) {
            _node_types.del[node_type](mutation.target);
            _node_types.add[node_type](mutation.target);
          }
        break;
      }
    }

    var _dom_reactive = new MutationObserver(function (list) {
      var errors = [];
      deleted_in_batch = new Set();

      for (var l = 0; l < list.length; l++) {
        // A failing record (e.g. an invalid template) does not drop the rest of the batch
        try { _process_mutation(list[l], l); }
        catch (e) { errors.push(e); }

        // The attributes of the <select> itself do not change its options
        if (list[l].type !== 'attributes' || list[l].target.nodeName !== 'SELECT') { _note_changed_select(list[l].target); }
      }
      _select_state_options(errors);
      added_options.clear();

      _end_batch(errors);
      _throw_errors(errors);
    });

    // Announces the variables that the changes of a batch have left without nodes
    function _end_batch(errors) {
      var deleted = deleted_in_batch;
      deleted_in_batch = null;
      deleted.forEach(function (variableName) {
        // Bound again in the same batch (e.g. a template replaced by another one with the same variable)
        if (variables.has(variableName)) { return; }
        try { _reactive_state_on_variable_del(variableName); }
        catch (e) { errors.push(e); }
      });
    }

    function _reactive_state_on() {
      var known_here = known_by_root.get(_reactive_node) || [], errors = [];
      if (known_here.indexOf(known) === -1) { known_by_root.set(_reactive_node, known_here.concat(known)); }

      // A template that other code has written in a bound node, while the instance was stopped, takes the place of the
      // previous one, as when it is observing
      var replaced = new Set();
      variables.forEach(function (nodes) {
        nodes.forEach(function (node) { if (_has_new_template(node, _bound_element(node), reactive_templates.get(node))) { replaced.add(node); } });
      });

      // Called by "createdVariable" while the observer or another on() compiles, it is a part of that batch
      var outer_batch = deleted_in_batch;
      deleted_in_batch = outer_batch || new Set();
      try {
        replaced.forEach(_release);
        _node_types.add[_reactive_node.nodeType === 3 ? '3' : '1'](_reactive_node);
      }
      finally { if (!outer_batch) { _end_batch(errors); } }

      var updates = new Map();
      variables.forEach(function (nodes, variableName) { updates.set(variableName, undefined); });
      errors = errors.concat(_reactive_state_render(updates, true));

      // A node that failed to render does not leave the instance stopped: its error is thrown at the end
      _reactive_state_start();

      if (typeof events.reactiveOn === 'function') {
        try { events.reactiveOn(); }
        catch (e) { errors.push(e); }
      }

      _throw_errors(errors);
    }

    function _reactive_state_start() {
      var view = _reactive_node.ownerDocument.defaultView;
      if (view) {
        view.addEventListener('input', _note_event, true);
        view.addEventListener('change', _note_event, true);
      }
      _reactive_node.addEventListener('input', _reactive_state_input_start, true);
      _reactive_node.addEventListener('change', _reactive_state_input_start, true);
      _reactive_node.addEventListener('input', _reactive_state_input_handler);
      _reactive_node.addEventListener('change', _reactive_state_input_handler);

      _dom_reactive.observe(_reactive_node, {
        attributes: true,
        childList: true,
        subtree: true,
        characterData: true
      });
      is_observing = true;
    }

    function _reactive_state_stop() {
      _reactive_node.removeEventListener('input', _reactive_state_input_start, true);
      _reactive_node.removeEventListener('change', _reactive_state_input_start, true);
      _reactive_node.removeEventListener('input', _reactive_state_input_handler);
      _reactive_node.removeEventListener('change', _reactive_state_input_handler);

      _dom_reactive.disconnect();
      is_observing = false;

      render_pending_updates.clear();
      render_is_flush_scheduled = false;

      if (typeof events.reactiveStop === 'function') {
        events.reactiveStop();
      }
    }

    function _reactive_state_off() {
      try {
        _reactive_state_stop();

        if (typeof events.reactiveOff === 'function') {
          events.reactiveOff();
        }
      }
      finally {
        _reactive_registries();
        known_by_root.set(_reactive_node, (known_by_root.get(_reactive_node) || []).filter(function (instance) { return instance !== known; }));
      }
    }

    // In the capture phase: the listeners of the control itself run before _reactive_state_input_handler. An event that
    // has not gone through the window (a "change" inside a ShadowRoot, for example), or that did before this instance
    // was created, begins here.
    function _reactive_state_input_start(event) {
      var is_noted = event_assignments.get(event) >= created_at && event.composedPath().indexOf(_reactive_node.ownerDocument.defaultView) !== -1;
      root_assignments.set(event, is_noted ? event_assignments.get(event) : assignment_count);
    }

    function _reactive_state_input_handler(event) {
      if (!event || !event.target) { return; }
      var element = event.target;

      var isCheckboxOrRadio = element.type === 'checkbox' || element.type === 'radio';
      var bindingKey = isCheckboxOrRadio ? 'checked' : 'value';

      // An element without the property (a custom element, for example) has nothing to read
      var variableName = bindingKey in element ? _bound_variable(element, bindingKey) : null;
      if (variableName) {
        var newValue = isCheckboxOrRadio ? element.checked : element.value;
        var node = attribute_registry.get(element)[bindingKey], written = written_values.get(node);
        if (written) { written.typed = newValue; }

        // The user has chosen an option: this <select> no longer waits for the one of the state
        if (element.selectedIndex >= 0) { waiting_selects.delete(element); }
        if (element.nodeName === 'INPUT') { shown_values.set(element, element.value); }

        if (_reactive_exposed_state[variableName] !== newValue) {
          // Another listener of this event assigned the variable (e.g. a normalized value): the control takes that
          // value, also when it is the one that the state already had
          if (last_assignments.get(variableName) > root_assignments.get(event)) { _schedule_render(variableName); }
          else {
            _reactive_input_node = node;
            try { _reactive_exposed_state[variableName] = newValue; }
            finally { _reactive_input_node = null; }
          }
        }
      }

      // Checking a radio button unchecks the rest of its group without any event on them
      if (element.type === 'radio' && element.checked && element.name) {
        _reactive_state_radio_group(element, variableName, _radio_groups(), root_assignments.get(event));
      }
    }

    // The variable bound to an element's two-way attribute ("value" or "checked")
    function _bound_variable(element, bindingKey) {
      var registry = attribute_registry.get(element);
      var node = registry && registry[bindingKey];
      var template = node && reactive_templates.get(node);
      // Text around the variable: see _check_two_way
      if (!template || (bindingKey === 'value' && (template.length > 3 || template[0] || template[2]))) { return null; }
      return variables_nodes.get(node)[0] || null;
    }

    // The radio buttons of the root by form and name: the browser keeps one of each group checked. In a <form>, a control
    // named "querySelectorAll" takes the place of the method.
    function _radio_groups() {
      var groups = new Map(), inputs = (_reactive_node.nodeType === 1 ? Element.prototype : _reactive_node).querySelectorAll.call(_reactive_node, 'input');
      for (var i = 0; i < inputs.length; i++) {
        var radio = inputs[i];
        if (radio.type !== 'radio' || !radio.name) { continue; }

        var names = groups.get(radio.form);
        if (!names) { groups.set(radio.form, names = new Map()); }
        if (names.has(radio.name)) { names.get(radio.name).push(radio); }
        else { names.set(radio.name, [radio]); }
      }
      return groups;
    }

    // The page has assigned the variable after the change that is being handled: since its event began, or, in a render,
    // since the render did
    function _is_assigned_later(variableName, event_start) {
      return event_start === undefined ? render_pending_updates.has(variableName) : last_assignments.get(variableName) > event_start;
    }

    // Sets to false the variables of the other radio buttons of the group (same name and form) inside the root. Not one
    // that the page has assigned later, which decides when it is rendered, nor one that cannot be assigned (with a getter
    // only, for example).
    function _reactive_state_radio_group(element, variableName, groups, event_start) {
      var names = groups.get(element.form), group = names && names.get(element.name) || [];
      for (var i = 0; i < group.length; i++) {
        if (group[i] === element) { continue; }

        var radioVariable = _bound_variable(group[i], 'checked');
        if (radioVariable && radioVariable !== variableName && !_is_assigned_later(radioVariable, event_start) && _reactive_exposed_state[radioVariable] !== false) {
          var descriptor = Object.getOwnPropertyDescriptor(_reactive_exposed_object, radioVariable);
          if (!descriptor || descriptor.set || descriptor.writable) { _reactive_exposed_state[radioVariable] = false; }
        }
      }
    }

    // Renders the nodes bound to the variables of "updates" (variable name -> node left out of its render: the two-way
    // binding of the control that the user has just changed), each node once even if several of its variables changed.
    // is_start: every node, for on(). A node that fails does not stop the others: returns the errors.
    function _reactive_state_render(updates, is_start) {
      var nodes = new Map(), errors = [];

      updates.forEach(function (excluded_node, variableName) {
        (variables.get(variableName) || []).forEach(function (node) {
          if (!_is_bound_node_connected(node)) {
            // Releasing a node calls "deletedVariable", which can throw
            try { _release(node); }
            catch (e) { errors.push(e); }
            return;
          }

          if (node === excluded_node) { return; }

          if (nodes.has(node)) { nodes.get(node).push(variableName); }
          else { nodes.set(node, [variableName]); }
        });
      });

      nodes.forEach(function (variable_names, node) {
        try { _render_node(node, variable_names, is_start); }
        catch (e) { errors.push(new Error('Variable render error: ' + _error_message(e))); }
      });
      _select_state_options(errors);

      // The browser has unchecked the rest of the group of each one, as when the user checks it
      if (checked_radios.size) {
        var radios = checked_radios, groups = _radio_groups();
        checked_radios = new Set();
        radios.forEach(function (radio) {
          try { if (radio.checked) { _reactive_state_radio_group(radio, _bound_variable(radio, 'checked'), groups); } }
          catch (e) { errors.push(e); }
        });
      }

      return errors;
    }

    // Whether other code has written another template in a node, which the observer has not seen. An incorrect one does not
    // take the place of the previous one, nor does any in a node that has left the root.
    function _has_new_template(node, element, template) {
      var is_attribute = node.nodeType === 2, current = is_attribute ? Element.prototype.getAttributeNode.call(element, node.name) : node, parsed;
      if (!current || current.nodeValue === rendered_values.get(node) || current.nodeValue.indexOf(re_prefix) === -1 ||
        _is_written_text(current) || !_reactive_node.contains(is_attribute ? element : node)) { return false; }

      try { parsed = _parse_template(current); }
      catch (e) { return false; }
      if (!parsed || (parsed.variables.length > 1 && (is_attribute ? node.name === 'value' || node.name === 'checked' : element && element.nodeName === 'TEXTAREA'))) { return false; }
      return _without_ends(parsed.template) !== _without_ends(template);
    }

    // The text of a template, without the spaces around a single variable (see _check_two_way)
    function _without_ends(template) {
      return template.length === 3 && !/\S/.test(template[0] + template[2]) ? template[1] : template.join('\0');
    }

    function _render_node(node, variable_names, is_start) {
      var template = reactive_templates.get(node);
      if (!template) { return; }

      var
      is_attribute = node.nodeType === 2,
      element = _bound_element(node),
      name = is_attribute ? node.name : 'textContent',
      is_boolean = is_attribute && boolean_attrs[name],
      value;

      // Written in the same task and before this render: the observer would not see it either if the value of the previous
      // one replaced it
      if (is_observing && (is_start || rendered_values.has(node)) && _has_new_template(node, element, template)) { return; }

      if (is_boolean) {
        value = _reactive_exposed_state[variable_names[0]];
        value = !!value && value !== 'false';
      }
      else {
        value = is_attribute ? _attribute_text(template, name, element, variable_names[variable_names.length - 1]) : _execute_template(template);
      }

      // With nested roots, the two instances can write the same value in an attribute: the second one does not take it
      // from the first one. It belongs to both until one of them writes another value.
      var written = is_attribute && written_values.get(node), owners = [owner_mark];
      if (written && (written.typed !== undefined ? written.typed === value : is_boolean ? element.getAttribute(name) === (value ? '' : null) : written.text === value && node.value === value)) {
        owners = written.owners;
        if (owners.indexOf(owner_mark) === -1) {
          owners.push(owner_mark);
          return;
        }
      }

      _render_event('beforeMutateVariable', variable_names, value, element, node, name);

      if (is_boolean) {
        rendered_values.set(node, '');
        written_values.set(node, { text: '', template: template, owners: owners });
        var property = boolean_properties[name] || name;
        // Also one that was already checked: the browser does it with a new view, before the state
        if (value && name === 'checked' && element.type === 'radio' && element.name) { checked_radios.add(element); }
        if (value) { element.setAttribute(name, ''); }
        else {
          // A control that the user has checked does not have the attribute: adding it before removing it tells the other
          // instances, if it belongs to several, that it was written. After its property changes, the attribute no longer
          // checks it.
          if (written && written.typed && written.owners.length > 1) {
            element[property] = false;
            element.setAttribute(name, '');
          }
          element.removeAttribute(name);
        }
        // "checked" does not follow its attribute once the user has changed the control. An element without the
        // property (<div disabled="{{x}}">) only gets the attribute.
        if (property in element && element[property] !== value) { element[property] = value; }
      }
      else {
        var
        option = element && element.nodeName === 'OPTION' ? element : null, option_value = option && option.value, is_selected = option && option.selected,
        caret = _caret(element),
        // What the control shows is still the value of the state, as the browser has fitted it
        is_shown = is_attribute && shown_values.has(element) && shown_values.get(element) === element.value;

        // Noted before writing: the observer ignores a record whose node still has this value
        rendered_values.set(node, value);
        written_values.set(node, { text: value, template: template, owners: owners });
        if (_has_state_delimiter(value, template)) {
          _note_state_text(template.join('\0'), value, template.filter(function (part, i) { return i % 2 === 0; }));
        }

        if (is_attribute) {
          // on() does not write again what an attribute already has, which would load a "src" again. The observers of the
          // other instances have to know who wrote it.
          if (!is_start || node.value !== value || (written && (written.owners.length > 1 || written.owners[0] !== owner_mark))) { node.value = value; }
          // The value of a control stops following its attribute once the user edits it, and a <select> never
          // follows it: without a selected option it is "", which can be also the value of an option. In the elements of
          // numeric_value_tags the property would rewrite the attribute.
          if (name === 'value' && 'value' in element && !numeric_value_tags[element.nodeName] && (element.value !== value || element.selectedIndex === -1)) {
            _write_control(element, value);
            if (value.indexOf(re_prefix) !== -1) { _mark_written_text(element, value, template); }
          }
          // The browser fits the value of a range in its limits, and any value in its type, when it is written: with other
          // ones, the last value of the state is written again, unless the user or the page have changed it (the reset of a
          // form, for example)
          else if (is_shown && (name === 'type' || (element.type === 'range' && (name === 'min' || name === 'max' || name === 'step')))) {
            var last = written_values.get(attribute_registry.get(element).value), last_value = last && (last.typed !== undefined ? last.typed : last.text);
            if (last && element.value !== last_value) { _write_control(element, last_value); }
          }
          if (element.nodeName === 'INPUT' && (name === 'value' || is_shown)) { shown_values.set(element, element.value); }
          if (name === 'value' && element.nodeName === 'SELECT') {
            if (element.selectedIndex === -1) { waiting_selects.set(element, null); }
            else { waiting_selects.delete(element); }
          }
        }
        else {
          node.textContent = value;
          // Once the user edits a <textarea>, its text node no longer drives what it shows
          if (element && element.nodeName === 'TEXTAREA' && element.value !== value) { _write_control(element, value); }
        }
        _restore_caret(element, caret);
        // An option without a value yet is not the one of the state, although the state has none either
        if (option_value && option.value !== option_value) { _note_renamed_option(option, option_value, is_selected); }
        if (element && element.nodeName !== 'SELECT') { _note_changed_select(node); }
      }

      _render_event('afterMutateVariable', variable_names, value, element, node, name);
    }

    function _write_control(element, value) {
      // The page can only empty a file input: writing any other value is an error
      if (element.nodeName !== 'INPUT' || element.type !== 'file' || value === '') { element.value = value; }
    }

    // Where the user is typing, or null. The browser takes the caret to one end of the control when its value is written. A
    // control that has no caret (type="number") gives null in "selectionEnd".
    function _caret(element) {
      if (!element || (element.nodeName !== 'INPUT' && element.nodeName !== 'TEXTAREA') || element.getRootNode().activeElement !== element ||
        typeof element.selectionEnd !== 'number' || element.selectionStart !== element.selectionEnd) { return null; }
      return { text: element.value, position: element.selectionEnd };
    }

    // What is typed in the middle of a text goes on there: after the text that it had before, if it has not changed, or
    // before the one that it had after. The state can also have changed its type to one without a caret.
    function _restore_caret(element, caret) {
      if (!caret || element.value === caret.text || typeof element.selectionEnd !== 'number') { return; }
      var after = caret.text.length - caret.position, position = caret.position;
      if (!after || element.value.slice(0, position) !== caret.text.slice(0, position)) { position = Math.max(0, element.value.length - after); }
      element.setSelectionRange(position, position);
    }

    // Once per variable that changed, although the node is written only once
    function _render_event(event_name, variable_names, value, element, node, name) {
      for (var i = 0; i < variable_names.length; i++) {
        if (typeof events[event_name] === 'function' && _is_bound_node_connected(node)) {
          events[event_name](variable_names[i], value, element, node, name);
        }
      }
    }

    function _throw_errors(errors) {
      if (errors.length === 1) { throw errors[0]; }
      if (errors.length > 1) { _error(errors.map(_error_message).join('\n')); }
    }

    function _reactive_state_on_variable_add(variableName) {
      if (!(variableName in _reactive_exposed_object)) {
        if (typeof extract_variables_processor === 'function' && expr_registry.has(variableName)) {
          _reactive_exposed_object[variableName] = extract_variables_processor(variableName, expr_registry.get(variableName), _reactive_exposed_object);
        }
        else {
          _reactive_exposed_object[variableName] = '';
        }

        if (typeof events.createdVariable === 'function') {
          events.createdVariable(variableName);
        }
      }
    }

    function _reactive_state_on_variable_del(variableName) {
      if (deleted_in_batch) {
        deleted_in_batch.add(variableName);
        return;
      }

      if (variableName in _reactive_exposed_object) {
        if (typeof events.deletedVariable === 'function') {
          events.deletedVariable(variableName);
        }
      }
    }

    try { _reactive_state_on(); }
    catch (e) {
      // on() starts the listeners and the observer before it throws the error of a node: nothing is left running
      _reactive_state_off();
      _error('Reactive cannot initialize, and no instance was created: ' + _error_message(e));
    }
    return { state: function() { return _reactive_exposed_state } };
  });

  return _reactive;
}));
