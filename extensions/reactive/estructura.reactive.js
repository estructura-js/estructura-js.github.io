/*
Estructura / Reactive extension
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
        throw new Error('_reactive: load the Estructura core first as a global ("_e"): UMD <script>, or assign globalThis._e = _e after importing it.');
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

    // The lookup tables have no prototype: a name such as "constructor" or "toString" is not in them
    var
    boolean_attrs = _lookup({ disabled: true, checked: true, readonly: true, required: true, selected: true }),
    private_fns = _lookup({ on: true, off: true, stop: true, event: true }),
    re_vars = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/,
    url_attrs = _lookup({ href: true, src: true, action: true, formaction: true, 'xlink:href': true, poster: true, cite: true, background: true }),
    data_url_attrs = _lookup({ src: true, poster: true }),
    // These elements load their URL as a full document (an SVG image runs its scripts there): no "data:" URL is safe.
    frame_tags = _lookup({ iframe: true, frame: true, embed: true, object: true }),
    // Their text is code or raw markup, never a template. Upper case: SVG names its <script> in lower case.
    uncompiled_text_tags = _lookup({ SCRIPT: true, NOSCRIPT: true });

    function _lookup(entries) {
        return Object.assign(Object.create(null), entries);
    }

    function _error(message) {
        var e = new Error(message);
        e.name = '';
        throw e;
    }

    function _sanitize(value, ctx) {
        if(value === null || value === undefined || !ctx || typeof ctx.name !== 'string'){ return value; }

        var name = ctx.name.toLowerCase();

        // Any interpolated attribute whose name starts with "on" (event handlers), except boolean element properties.
        if(ctx.type === 'attribute' && name.indexOf('on') === 0 && !(ctx.element && typeof ctx.element[name] === 'boolean')){
            console.warn('Estructura Reactive: interpolated "' + ctx.name + '" attribute blocked.', ctx.element);
            return '';
        }

        var tag = ctx.element && typeof ctx.element.tagName === 'string' ? ctx.element.tagName.toLowerCase() : '';
        // "data" is a URL only in <object>; elsewhere it is a free attribute.
        if(!url_attrs[name] && !(name === 'data' && tag === 'object')){ return value; }

        // Browsers ignore spaces and control characters inside the scheme ("java\tscript:").
        var url = String(value).replace(/[\x00-\x20\x7f-\x9f]+/g, '').toLowerCase();
        var media_data_url = data_url_attrs[name] && !frame_tags[tag] && /^data:(image|video|audio)\//.test(url);
        if(/^(javascript|vbscript):/.test(url) || (/^data:/.test(url) && !media_data_url)){
            console.warn('Estructura Reactive: unsafe URL blocked in "' + ctx.name + '".', ctx.element);
            return '';
        }
        return value;
    }

    var _reactive = _e.instance('reactive');
    _lock_options(_reactive, 'reactive', { args: 'array', handlers: 'hidden', collision: 'general' });
    _reactive.subtype('browser-dom');
    // Any element is a "Node", also those missing from the core map (<time>, custom elements, SVG children...)
    _reactive.subtype({
        'Object': function (input) {
            return input && input.nodeType === 1 && typeof input.tagName === 'string' ? 'Node' : false;
        }
    });
    _reactive.sanitize = _sanitize;

    _reactive.fn(function (_reactive_node, _reactive_config) {
        var _reactive_node_type = _reactive.type(_reactive_node);
        if(!_reactive_node_type['Node'] && !_reactive_node_type['Document']){
            _error('"' + _reactive_node_type.join(', ') + '" not a Node.');
        }

        function _extract_variable_fn(callback) {
            return function (text, last_position) {
                var end = last_position || 0;
                while(true){
                    var prefix = text.indexOf(re_prefix, end);
                    if(prefix === -1){ return; }

                    var postfix = text.indexOf(re_postfix, prefix + re_prefix.length);
                    if(postfix === -1){ return; }

                    var name = text.slice(prefix + re_prefix.length, postfix).trim();
                    var is_var = re_vars.test(name);

                    postfix = postfix + re_postfix.length;

                    if(callback){
                        try { name = callback(name, { expr: !is_var, start: prefix, end: postfix }); }
                        catch(e){ _error('Variables processor error: ' + e.message); }
                    }

                    if(name){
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

        if(_reactive_config){
            if(typeof _reactive_config !== 'object'){
                _error('Reactive config. must be an object.');
            }

            if(_reactive_config.variables_prefix && typeof _reactive_config.variables_prefix === 'string'){
                re_prefix = _reactive_config.variables_prefix;
            }

            if(_reactive_config.variables_postfix && typeof _reactive_config.variables_postfix === 'string'){
                re_postfix = _reactive_config.variables_postfix;
            }

            if(_reactive_config.variables_preprocessor && typeof _reactive_config.variables_preprocessor === 'function'){
                extract_variables_fn = _extract_variable_fn(_reactive_config.variables_preprocessor);
            }

            if(_reactive_config.variables_processor && typeof _reactive_config.variables_processor === 'function'){
                extract_variables_processor = _reactive_config.variables_processor;
            }

            if(_reactive_config.sanitizer === false || typeof _reactive_config.sanitizer === 'function'){
                sanitizer = _reactive_config.sanitizer;
            }
        }

        if(_reactive_node.nodeType === 9){
            _reactive_node = _reactive_node.documentElement;
        }

        var
        _reactive_exposed_object = Object.create(null),
        _reactive_render_element;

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
            if(!eventName || typeof eventName !== 'string' || typeof events[eventName] === 'undefined'){
                _error('Unrecognized event: ' + eventName);
            }

            if(typeof fn !== 'function'){
                _error('Cannot use with event: ' + String(fn));
            }

            events[eventName] = function () {
                try { fn.apply(null, arguments); }
                catch(e){ _error(eventName + ' event error: ' + e.message); }
            }
        }

        var _reactive_exposed_state = new Proxy(_reactive_exposed_object, {
            set: function (target, property, value) {
                if(typeof property !== 'string'){
                  _error('Cannot use symbol as property name: ' + String(property));
                }

                if(private_fns[property]){
                    _error('Cannot use private method name: ' + property);
                }

                if(target[property] !== value){
                    target[property] = value;
                    // Only the control whose event made this assignment is left out of the render. A later assignment
                    // before the render (e.g. another listener that normalizes the value) must reach that control too.
                    var element = _reactive_render_element || undefined;

                    render_pending_updates.set(property, element);
                    if(!render_is_flush_scheduled){
                        render_is_flush_scheduled = true;
                        Promise.resolve().then(_render_flush_updates);
                    }
                }
                return true;
            }
        });

        function _render_flush_updates() {
            var pending_updates = new Map(render_pending_updates).entries();
            render_pending_updates.clear();
            render_is_flush_scheduled = false;
            for(var variable of pending_updates){ _reactive_state_render_variable(variable[0], variable[1]); }
        }

        var
        variables,
        variables_nodes,
        attribute_registry,
        expr_registry,
        reactive_templates,
        ignored_mutations,
        attr_owners,
        // True while the MutationObserver is connected
        observing = false,
        // While the observer processes a batch: the variables that lost all their bindings (see the observer)
        deleted_in_batch = null,
        // Expression text -> virtual key. Kept across off()/on() so a key never changes its expression.
        expr_keys = new Map(),
        expr_used_keys = new Set();

        function _reactive_registries() {
            variables = new Map();
            variables_nodes = new WeakMap();
            attribute_registry = new WeakMap();
            expr_registry = new Map();
            reactive_templates = new WeakMap();
            ignored_mutations = new WeakMap();
            // A removed attribute (e.g. a boolean set to false) loses its ownerElement; keep it to set it again later
            attr_owners = new WeakMap();
        }

        _reactive_registries();

        var _node_types = {
            'add': {
                '3': function (node) {
                    // Already bound (moved inside the root): its text is a rendered value, not a template
                    if(variables_nodes.has(node)){ return; }

                    var parent = node.parentNode;
                    if(parent && uncompiled_text_tags[parent.nodeName.toUpperCase()]){ return; }

                    var parsed = _parse_template(node.textContent);
                    if(!parsed){ return; }

                    var template = parsed.template;
                    var extracted = parsed.variables;

                    if(parent && parent.nodeName === 'TEXTAREA'){
                        if(extracted.length > 1){
                            _error('Only "' + extracted[0] + '" will be available.');
                        }

                        var registry = attribute_registry.get(parent) || Object.create(null);
                        var previous = registry['value'];

                        if(previous && previous !== node){
                            // Two bound text nodes inside the same <textarea>
                            if(previous.parentNode === parent && variables_nodes.has(previous)){
                                var boundVars = variables_nodes.get(previous);
                                var firstVar = boundVars[0] ? boundVars[0] : extracted[0];
                                _error('Only "' + firstVar + '" will be available.');
                            }
                            // The bound node left the <textarea> (e.g. "textContent" replaced it). Once removed it has no
                            // parent, so _delete_variable() could not clear this entry: release it here.
                            if(!_reactive_node.contains(previous)){ _delete_variable(previous); }
                        }

                        registry['value'] = node;
                        attribute_registry.set(parent, registry);
                    }

                    if(!reactive_templates.has(node)){
                        reactive_templates.set(node, template);
                    }

                    for(var i = 0; i < extracted.length; i++){
                        _add_variable(node, extracted[i]);
                    }
                },

                '2': function (node) {
                    // Already bound (its element moved inside the root). A changed attribute is released first
                    // by the observer, so it is compiled again.
                    if(variables_nodes.has(node)){ return; }

                    if(typeof node.value !== 'string' || node.value.indexOf(re_prefix) === -1){
                        return;
                    }

                    var parsed = _parse_template(node.value);
                    if(!parsed){ return; }

                    var template = parsed.template;
                    var extracted = parsed.variables;

                    if((node.name === 'value' || node.name === 'checked') && extracted.length > 1){
                        _error('Only "' + extracted[0] + '" will be available.');
                    }

                    // A boolean attribute takes the value of a single variable: with several, the last one to change
                    // would decide, and the text around the template is never written.
                    if(boolean_attrs[node.name] && (template.length > 3 || /\S/.test(template[0] + template[2]))){
                        console.warn('Estructura Reactive: boolean attribute "' + node.name + '" takes a single variable or expression; only "' + extracted[0] + '" is bound.', node.ownerElement);
                        extracted = extracted.slice(0, 1);
                    }

                    if(!reactive_templates.has(node)){
                        reactive_templates.set(node, template);
                    }

                    for(var i = 0; i < extracted.length; i++){
                        _add_variable(node, extracted[i], node.name);
                    }

                    var owner = node.ownerElement;
                    if(owner){
                        // Without a prototype: an attribute named "__proto__" is an entry like any other
                        var registry = attribute_registry.get(owner) || Object.create(null);
                        registry[node.name] = node;
                        attribute_registry.set(owner, registry);
                        attr_owners.set(node, owner);
                    }
                },

                '1': function (node) {
                    if(node !== _reactive_node && node.outerHTML && node.outerHTML.indexOf(re_prefix) === -1){
                        return;
                    }

                    if(node.hasAttributes()){
                        var i = 0, attrs = node.attributes;
                        while(i < attrs.length){
                            if(typeof attrs[i].value === 'string'){
                                _node_types.add['2'](attrs[i]);
                            }
                            i++;
                        }
                    }

                    _mutations_iterator('add', node.childNodes);
                }
            },
            'del': {
                '3': function (node) {
                    _delete_variable(node);
                },

                '2': function (node) {
                    if(node.ownerElement){
                        _delete_attr_variable(node.ownerElement, node.nodeName);
                    }
                    else {
                        _delete_variable(node);
                    }
                },

                '1': function (node) {
                    var walker = document.createTreeWalker(
                        node,
                        NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
                        null,
                        false
                    );

                    var currentNode = walker.currentNode;
                    while(currentNode){
                        if(currentNode.nodeType === 3){
                            if(variables_nodes.has(currentNode)){
                                _delete_variable(currentNode);
                            }
                        }
                        else if(currentNode.nodeType === 1){
                            if(currentNode.hasAttributes()){
                                var attrs = currentNode.attributes;
                                for(var i = 0; i < attrs.length; i++){
                                    var attrNode = attrs[i];
                                    if(variables_nodes.has(attrNode)){
                                        _delete_attr_variable(currentNode, attrNode.nodeName);
                                    }
                                }
                            }
                        }
                        currentNode = walker.nextNode();
                    }
                }
            }
        };

        function _parse_template(text) {
            var template = _compile_template(text);
            if(template.length <= 1){ return; }

            var extracted = [];
            for(var i = 1; i < template.length; i += 2){
                var variable = template[i];
                if(extracted.indexOf(variable) === -1){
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
            if(key){ return key; }

            var base = '_e_' + result.start + '_' + result.end, suffix = 1;
            key = base;
            while(expr_used_keys.has(key)){ key = base + '_' + (++suffix); }

            expr_keys.set(result.variable, key);
            expr_used_keys.add(key);
            return key;
        }

        function _compile_template(text) {
            var segments = [];
            var last_position = 0;
            var result;

            while((result = extract_variables_fn(text, last_position)) !== undefined){
                var varName = result.expr ? _expression_key(result) : result.variable;
                if(result.expr && !expr_registry.has(varName)){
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
            for(var i = 1; i < compiled.length; i += 2){
                var val = _reactive_exposed_state[compiled[i]];
                renderedText += (val !== undefined ? val : '') + compiled[i + 1];
            }
            return renderedText;
        }

        function _ignore_mutation(target, type, attrName) {
            // With the observer disconnected (initial render, after stop()) no record is produced;
            // registering one would make the next real mutation be ignored.
            if(!observing){ return; }

            var record = ignored_mutations.get(target);
            if(!record){
                // Counters per attribute: one attribute can change several times before the observer runs
                record = { characterData: 0, attributes: new Map() };
                ignored_mutations.set(target, record);
            }

            if(type === 'characterData'){
                record.characterData++;
            }
            else if(type === 'attributes'){
                record.attributes.set(attrName, (record.attributes.get(attrName) || 0) + 1);
            }
        }

        function _should_delete_ignored(record, target) {
            if(record.characterData === 0 && record.attributes.size === 0){
                ignored_mutations.delete(target);
            }
        }

        function _should_ignore_and_consume(mutation) {
            var record = ignored_mutations.get(mutation.target);
            if(!record){ return false; }

            if(mutation.type === 'characterData'){
                if(record.characterData > 0){
                    record.characterData--;
                    _should_delete_ignored(record, mutation.target);
                    return true;
                }
            }
            else if(mutation.type === 'attributes'){
                var pending = record.attributes.get(mutation.attributeName);
                if(pending){
                    if(pending > 1){ record.attributes.set(mutation.attributeName, pending - 1); }
                    else { record.attributes.delete(mutation.attributeName); }
                    _should_delete_ignored(record, mutation.target);
                    return true;
                }
            }
            return false;
        }

        // An attribute is in the DOM through its element: Attr.isConnected is always false.
        function _is_bound_node_connected(node) {
            if(node.nodeType === 2){
                var owner = node.ownerElement || attr_owners.get(node);
                return !!owner && owner.isConnected;
            }
            return node.isConnected;
        }

        function _delete_variable(node) {
            var varsInNode = variables_nodes.get(node);
            if(!varsInNode){ return; }

            if(node.nodeType === 3 && node.parentNode && node.parentNode.nodeName === 'TEXTAREA'){
                var registry = attribute_registry.get(node.parentNode);
                if(registry && registry['value'] === node){
                    delete registry['value'];
                }
            }

            for(var i = 0; i < varsInNode.length; i++){
                var variableName = varsInNode[i];
                var nodesArray = variables.get(variableName);

                if(nodesArray){
                    var newNodesArray = nodesArray.filter(function (item) {
                        return item.node !== node && _is_bound_node_connected(item.node);
                    });

                    if(newNodesArray.length === 0){
                        variables.delete(variableName);
                        _reactive_state_on_variable_del(variableName);
                    }
                    else {
                        variables.set(variableName, newNodesArray);
                    }
                }
            }

            variables_nodes.delete(node);
            reactive_templates.delete(node);
        }

        function _delete_attr_variable(element, attrName) {
            var registry = attribute_registry.get(element);
            if(registry && registry[attrName]){
                var attrNode = registry[attrName];
                var boundVariables = variables_nodes.get(attrNode);

                if(boundVariables){
                    for(var i = 0; i < boundVariables.length; i++){
                        var variableName = boundVariables[i];
                        var nodesArray = variables.get(variableName);

                        if(nodesArray){
                            var newArray = nodesArray.filter(function (item) {
                                return item.node !== attrNode;
                            });

                            if(newArray.length === 0){
                                variables.delete(variableName);
                                _reactive_state_on_variable_del(variableName);
                            }
                            else {
                                variables.set(variableName, newArray);
                            }
                        }
                    }
                }

                variables_nodes.delete(attrNode);
                reactive_templates.delete(attrNode);
                delete registry[attrName];
            }
        }

        function _add_variable(node, variableName, attrName) {
            var is_new_variable = !variables.has(variableName);

            if(is_new_variable){
                variables.set(variableName, [{ node: node, attr: attrName }]);
            }
            else {
                var nodesArray = variables.get(variableName);
                var isDuplicated = false;

                for(var i = 0; i < nodesArray.length; i++){
                    if(nodesArray[i].node === node){
                        isDuplicated = true;
                        break;
                    }
                }

                if(!isDuplicated){
                    nodesArray.push({ node: node, attr: attrName });
                }
            }

            if(!variables_nodes.has(node)){
                variables_nodes.set(node, []);
            }

            if(variables_nodes.get(node).indexOf(variableName) === -1){
                variables_nodes.get(node).push(variableName);
            }

            if(is_new_variable){
                _reactive_state_on_variable_add(variableName);
            }
        }

        function _mutations_iterator(mode, nodes) {
            if(!nodes.length){ return; }
            var j = nodes.length;
            while(j--){
                // The observer runs once all the mutations have happened: a removed node that is inside the root
                // again was moved there, and keeps its bindings (its templates are already rendered).
                if(mode === 'del' && _reactive_node.contains(nodes[j])){ continue; }
                var node_type = nodes[j].nodeType + '';
                if(_node_types[mode][node_type]){
                    _node_types[mode][node_type](nodes[j]);
                }
            }
        }

        function _process_mutation(mutation) {
            if(_should_ignore_and_consume(mutation)){ return; }

            var node_type = mutation.target.nodeType + '';
            switch(mutation.type){
                case 'childList':
                    // Removed nodes first: a node replaced in the same mutation (e.g. through "textContent")
                    // is released before its replacement is registered.
                    _mutations_iterator('del', mutation.removedNodes);
                    _mutations_iterator('add', mutation.addedNodes);
                break;
                case 'attributes':
                    var element = mutation.target;
                    var attrName = mutation.attributeName;

                    var attrNode = element.attributes.getNamedItem(attrName);

                    _delete_attr_variable(element, attrName);
                    if(attrNode){
                        _node_types.add['2'](attrNode);
                    }
                break;
                case 'characterData':
                    // Comments also produce "characterData" records
                    if(_node_types.del[node_type]){
                        _node_types.del[node_type](mutation.target);
                        _node_types.add[node_type](mutation.target);
                    }
                break;
            }
        }

        var _dom_reactive = new MutationObserver(function (list) {
            var errors = [];
            deleted_in_batch = new Set();

            for(var l = 0; l < list.length; l++){
                // A failing record (e.g. an invalid template) does not drop the rest of the batch
                try { _process_mutation(list[l]); }
                catch(e){ errors.push(e); }
            }

            var deleted = deleted_in_batch;
            deleted_in_batch = null;
            deleted.forEach(function (variableName) {
                // Bound again in the same batch (e.g. a template replaced by another one with the same variable)
                if(variables.has(variableName)){ return; }
                try { _reactive_state_on_variable_del(variableName); }
                catch(e){ errors.push(e); }
            });

            if(errors.length === 1){ throw errors[0]; }
            if(errors.length > 1){
                _error(errors.map(function (e) { return e && typeof e.message === 'string' ? e.message : String(e); }).join('\n'));
            }
        });

        function _reactive_state_on() {
            if(_reactive_node.nodeType === 1 || _reactive_node.nodeType === 3){
                _node_types.add[_reactive_node.nodeType](_reactive_node);
            }

            for(var variableName of variables.keys()){
                _reactive_state_render_variable(variableName);
            }

            _reactive_state_start();

            if(typeof events.reactiveOn === 'function'){
                events.reactiveOn();
            }
        }

        function _reactive_state_start() {
            _reactive_node.addEventListener('input', _reactive_state_input_handler);
            _reactive_node.addEventListener('change', _reactive_state_input_handler);

            _dom_reactive.observe(_reactive_node, {
                attributes: true,
                attributeOldValue: true,
                childList: true,
                subtree: true,
                characterData: true
            });
            observing = true;
        }

        function _reactive_state_stop() {
            _reactive_node.removeEventListener('input', _reactive_state_input_handler);
            _reactive_node.removeEventListener('change', _reactive_state_input_handler);

            _dom_reactive.disconnect();
            observing = false;
            // disconnect() drops pending records, so pending "ignore" marks would swallow later real mutations
            ignored_mutations = new WeakMap();

            render_pending_updates.clear();
            render_is_flush_scheduled = false;

            if(typeof events.reactiveStop === 'function'){
                events.reactiveStop();
            }
        }

        function _reactive_state_off() {
            _reactive_state_stop();

            if(typeof events.reactiveOff === 'function'){
                events.reactiveOff();
            }

            _reactive_registries();
        }

        function _reactive_state_input_handler(event) {
            if(!event || !event.target){ return; }
            var element = event.target;

            var isCheckboxOrRadio = element.type === 'checkbox' || element.type === 'radio';
            var bindingKey = isCheckboxOrRadio ? 'checked' : 'value';

            var variableName = _bound_variable(element, bindingKey);
            if(variableName){
                var newValue = isCheckboxOrRadio ? element.checked : element.value;

                if(_reactive_exposed_state[variableName] !== newValue){
                    _reactive_render_element = element;
                    _reactive_exposed_state[variableName] = newValue;
                    _reactive_render_element = null;
                }
            }

            // Checking a radio button unchecks the rest of its group without any event on them
            if(element.type === 'radio' && element.checked && element.name){
                _reactive_state_radio_group(element, variableName);
            }
        }

        // The variable bound to an element's two-way attribute ("value" or "checked")
        function _bound_variable(element, bindingKey) {
            var registry = attribute_registry.get(element);
            var boundVariables = registry && registry[bindingKey] ? variables_nodes.get(registry[bindingKey]) : null;
            return boundVariables && boundVariables.length > 0 ? boundVariables[0] : null;
        }

        // Sets to false the variables of the other radio buttons of the group (same name and form) inside the root
        function _reactive_state_radio_group(element, variableName) {
            var inputs = _reactive_node.getElementsByTagName('input');
            for(var i = 0; i < inputs.length; i++){
                var radio = inputs[i];
                if(radio === element || radio.type !== 'radio' || radio.name !== element.name || radio.form !== element.form){
                    continue;
                }

                var radioVariable = _bound_variable(radio, 'checked');
                if(radioVariable && radioVariable !== variableName && _reactive_exposed_state[radioVariable] !== false){
                    _reactive_exposed_state[radioVariable] = false;
                }
            }
        }

        function _reactive_state_render_variable(variableName, excludeElement) {
            var boundNodes = variables.get(variableName);
            if(!boundNodes){ return; }

            try {
                for(var i = 0; i < boundNodes.length; i++){
                    var item = boundNodes[i];
                    var node = item.node;

                    var attr_owner = node.nodeType === 2 ? (node.ownerElement || attr_owners.get(node) || null) : null;

                    if(node.nodeType === 2 && attr_owner && !attr_owner.isConnected){
                        _delete_attr_variable(attr_owner, node.nodeName);
                        continue;
                    }
                    else if(node.nodeType === 3 && !node.isConnected){
                        _delete_variable(node);
                        continue;
                    }

                    var associatedElement = node.nodeType === 2 ? attr_owner : node.parentNode;
                    if(associatedElement && associatedElement === excludeElement){
                        continue;
                    }

                    var template = reactive_templates.get(node);
                    if(!template){ continue; }

                    if(node.nodeType === 2 && boolean_attrs[node.name]){
                        var stateValue = _reactive_exposed_state[variableName];
                        var owner = attr_owner;
                        if(owner){
                            var newValue;

                            if(!stateValue || stateValue === 'false' || stateValue === false){
                                newValue = false;

                                if(typeof events.beforeMutateVariable === 'function' && owner.isConnected){
                                    events.beforeMutateVariable(variableName, newValue, owner, node, node.name);
                                }

                                // removeAttribute() on a missing attribute produces no mutation record to ignore
                                if(owner.hasAttribute(node.name)){
                                    _ignore_mutation(owner, 'attributes', node.name);
                                }

                                owner.removeAttribute(node.name);
                                // Reflected properties (e.g. "disabled") already match the attribute; setting them again
                                // would produce a second mutation record that is not ignored and would unbind the attribute
                                if(owner[node.name] !== newValue){ owner[node.name] = newValue; }

                                if(typeof events.afterMutateVariable === 'function' && owner.isConnected){
                                    events.afterMutateVariable(variableName, newValue, owner, node, node.name);
                                }
                            }
                            else {
                                newValue = true;

                                if(typeof events.beforeMutateVariable === 'function' && owner.isConnected){
                                    events.beforeMutateVariable(variableName, newValue, owner, node, node.name);
                                }

                                _ignore_mutation(owner, 'attributes', node.name);

                                owner.setAttribute(node.name, '');
                                if(owner[node.name] !== newValue){ owner[node.name] = newValue; }

                                if(typeof events.afterMutateVariable === 'function' && owner.isConnected){
                                    events.afterMutateVariable(variableName, newValue, owner, node, node.name);
                                }
                            }
                        }
                        continue;
                    }

                    var renderedText = _execute_template(template);
                    var owner = node.ownerElement;
                    var name;

                    if(node.nodeType === 3){
                        name = 'textContent';

                        if(typeof events.beforeMutateVariable === 'function' && node.isConnected){
                            events.beforeMutateVariable(variableName, renderedText, node.parentNode, node, name);
                        }

                        _ignore_mutation(node, 'characterData');

                        node.textContent = renderedText;

                        // Once the user edits a <textarea>, its text node no longer drives what it shows
                        if(node.parentNode && node.parentNode.nodeName === 'TEXTAREA' && node.parentNode.value !== renderedText){
                            node.parentNode.value = renderedText;
                        }

                        if(typeof events.afterMutateVariable === 'function' && node.isConnected){
                            events.afterMutateVariable(variableName, renderedText, node.parentNode, node, name);
                        }
                    }
                    else if(node.nodeType === 2){
                        name = node.name;

                        var sanitize_fn = sanitizer === null ? _reactive.sanitize : sanitizer;
                        if(typeof sanitize_fn === 'function'){
                            renderedText = sanitize_fn(renderedText, { type: 'attribute', name: name, element: owner, variable: variableName });
                            if(renderedText === null || renderedText === undefined){ renderedText = ''; }
                        }

                        if(typeof events.beforeMutateVariable === 'function' && owner && owner.isConnected){
                            events.beforeMutateVariable(variableName, renderedText, owner, node, name);
                        }

                        if(owner){
                            _ignore_mutation(owner, 'attributes', node.name);
                        }

                        node.value = renderedText;
                        if(node.name === 'value' && owner){
                            owner.value = renderedText;
                        }

                        if(typeof events.afterMutateVariable === 'function' && owner && owner.isConnected){
                            events.afterMutateVariable(variableName, renderedText, owner, node, name);
                        }
                    }
                }
            }
            catch(e){
                _error('Variable render error: ' + e.message);
            }
        }

        function _reactive_state_on_variable_add(variableName) {
            if(!(variableName in _reactive_exposed_object)){
                if(typeof extract_variables_processor === 'function' && expr_registry.has(variableName)){
                    _reactive_exposed_object[variableName] = extract_variables_processor(variableName, expr_registry.get(variableName), _reactive_exposed_object);
                }
                else {
                    _reactive_exposed_object[variableName] = '';
                }

                if(typeof events.createdVariable === 'function'){
                    events.createdVariable(variableName);
                }
            }
        }

        function _reactive_state_on_variable_del(variableName) {
            if(deleted_in_batch){
                deleted_in_batch.add(variableName);
                return;
            }

            if(variableName in _reactive_exposed_object){
                if(typeof events.deletedVariable === 'function'){
                    events.deletedVariable(variableName);
                }
            }
        }

        try { _reactive_state_on(); }
        catch(e){ _error('Reactive cannot initialize: ' + e.message); }
        return { state: function(){ return _reactive_exposed_state } };
    });

    return _reactive;
}));
