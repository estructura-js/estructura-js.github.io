/**
 * Estructura v1.24.3
 * A lightweight dependency-free JavaScript framework that lets you assign functions to be automatically attached to custom or extended data types, based on one or multiple arguments.
 * 2025 (c) OKZGN
 * @license MIT
 */

(function(global, factory){
	'use strict';
	if(typeof exports === 'object' && typeof module !== 'undefined'){
		module.exports = factory();
	}
	else if(typeof define === 'function' && define.amd){
		define(factory);
	}
	else {
		global._e = factory();
	}
// `this` comes last: it is undefined in an ES module or a strict function.
}(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : this, function(){
	'use strict';
	// The state of an instance, which is the `this` of most of these functions:
	// - name: '' for the default instance.
	// - messages: the time at which each message was written (see deliver_message).
	// - fns: the tree of assignments. Its nodes are objects, or functions where there is a handler (see merge_type_fns_node).
	// - subtypes: the list of definitions of each type.
	// - options: see valid_options. `epoch` changes with them.
	// - plan: a tree parallel to `fns` with a record for each node that a dispatch has reached (see update_record).

	var
	messages = {},
	instances = {},
	get_primitive_type_fn = Object.prototype.toString,
	verify_own_property_fn = Object.prototype.hasOwnProperty,
	primitive_types_map = { 'function': 'Function', 'string': 'String', 'bigint': 'BigInt', 'symbol': 'Symbol', 'object': 'Object', 'boolean': 'Boolean' },
	settimeout_is_on = typeof setTimeout === 'function',
	flush_timer = null,
	flush_timer_time = 0,
	flush_timer_count = 0,
	predefined_subtypes = {
		'object-constructors': { 'Object': constructor_name },
		'browser-dom': {
			'HTMLDocument': 'Document', 'XMLDocument': 'Document', 'HTMLCollection': 'Nodes', 'HTMLAllCollection': 'Nodes', 'HTMLFormControlsCollection': 'Nodes', 'HTMLOptionsCollection': 'Nodes', 'NodeList': 'Nodes', 'RadioNodeList': 'Nodes', 'HTMLHtmlElement': 'Node', 'HTMLHeadElement': 'Node', 'HTMLTitleElement': 'Node', 'HTMLBaseElement': 'Node', 'HTMLLinkElement': 'Node', 'HTMLMetaElement': 'Node', 'HTMLStyleElement': 'Node', 'HTMLScriptElement': 'Node', 'HTMLModElement': 'Node', 'HTMLBodyElement': 'Node', 'HTMLHeadingElement': 'Node', 'HTMLDivElement': 'Node', 'HTMLElement': 'Node', 'HTMLParagraphElement': 'Node', 'HTMLAnchorElement': 'Node', 'HTMLSpanElement': 'Node', 'HTMLBRElement': 'Node', 'HTMLHRElement': 'Node', 'HTMLPreElement': 'Node', 'HTMLQuoteElement': 'Node', 'HTMLOListElement': 'Node', 'HTMLUListElement': 'Node', 'HTMLLIElement': 'Node', 'HTMLDListElement': 'Node', 'HTMLMenuElement': 'Node', 'HTMLImageElement': 'Node', 'HTMLIFrameElement': 'Node', 'HTMLEmbedElement': 'Node', 'HTMLObjectElement': 'Node', 'HTMLParamElement': 'Node', 'HTMLVideoElement': 'Node', 'HTMLAudioElement': 'Node', 'HTMLSourceElement': 'Node', 'HTMLTrackElement': 'Node', 'HTMLCanvasElement': 'Node', 'HTMLMapElement': 'Node', 'HTMLAreaElement': 'Node', 'HTMLPictureElement': 'Node', 'HTMLTableElement': 'Node', 'HTMLTableCaptionElement': 'Node', 'HTMLTableColElement': 'Node', 'HTMLTableSectionElement': 'Node', 'HTMLTableRowElement': 'Node', 'HTMLTableCellElement': 'Node', 'HTMLFormElement': 'Node', 'HTMLLabelElement': 'Node', 'HTMLInputElement': 'Node', 'HTMLButtonElement': 'Node', 'HTMLSelectElement': 'Node', 'HTMLSelectedContentElement': 'Node', 'HTMLDataListElement': 'Node', 'HTMLOptGroupElement': 'Node', 'HTMLOptionElement': 'Node', 'HTMLTextAreaElement': 'Node', 'HTMLOutputElement': 'Node', 'HTMLProgressElement': 'Node', 'HTMLMeterElement': 'Node', 'HTMLFieldSetElement': 'Node', 'HTMLLegendElement': 'Node', 'HTMLKeygenElement': 'Node', 'HTMLDetailsElement': 'Node', 'HTMLDialogElement': 'Node', 'HTMLSummaryElement': 'Node', 'HTMLSlotElement': 'Node', 'HTMLTemplateElement': 'Node', 'HTMLTimeElement': 'Node', 'HTMLDataElement': 'Node', 'HTMLMarqueeElement': 'Node', 'HTMLFrameSetElement': 'Node', 'HTMLFrameElement': 'Node', 'HTMLDirectoryElement': 'Node', 'HTMLFontElement': 'Node', 'SVGSVGElement': 'Node', 'SVGElement': 'Node', 'MathMLMathElement': 'Node', 'MathMLElement': 'Node', 'HTMLUnknownElement': 'Node', 'Text': 'Node', 'Comment': 'Node', 'CDATASection': 'Node', 'DocumentFragment': 'Node', 'ShadowRoot': 'Node', 'Attr': 'Node',
			// An element also gets the subtype of its tag, such as 'Node.DIV'. The other nodes have no `tagName`.
			'Node': function(input, subtype){ var tag_name = input.tagName; return (typeof tag_name === 'string' && tag_name ? subtype + '.' + tag_name : null); },
			'Window': 'Browser', 'Navigator': 'Browser', 'Screen': 'Browser', 'Location': 'Browser', 'History': 'Browser',
			// In some old browsers, `typeof` gives 'function' for nodes and collections.
			'Function': function(input){ return typeof input.nodeType === 'number' || typeof input.item === 'function' ? 'Object' : null; }
		}
	},
	incorrect_fns_and_subtypes_names = {
		// Object/Function prototype properties
		'hasOwnProperty': true, 'toString': true, 'valueOf': true, 'constructor': true, 'isPrototypeOf': true, 'propertyIsEnumerable': true, 'toLocaleString': true, 'name': true, 'arguments': true, 'caller': true, 'apply': true, 'bind': true, 'call': true, '__defineGetter__': true, '__defineSetter__': true, '__lookupGetter__': true, '__lookupSetter__': true, 'prototype': true, 'length': true,
		// JavaScript reserved keywords
		'await': true, 'break': true, 'case': true, 'catch': true, 'class': true, 'const': true, 'continue': true, 'debugger': true, 'default': true, 'delete': true, 'do': true, 'else': true, 'enum': true, 'export': true, 'extends': true, 'false': true, 'finally': true, 'for': true, 'function': true, 'if': true, 'implements': true, 'import': true, 'in': true, 'instanceof': true, 'interface': true, 'let': true, 'new': true, 'null': true, 'package': true, 'private': true, 'protected': true, 'public': true, 'return': true, 'static': true, 'super': true, 'switch': true, 'this': true, 'throw': true, 'true': true, 'try': true, 'typeof': true, 'var': true, 'void': true, 'while': true, 'with': true, 'yield': true,
		// Internal framework properties
		'fns': true, 'subtypes': true, 'fn': true, 'subtype': true, 'Default': true,
		// Special methods
		'toJSON': true
	},
	// The first value of each option is its default one.
	// - collision: which type prevails when several assign the same name.
	// - args: a method receives ([dispatcher args], ...method args), or (...dispatcher args, [method args]).
	// - handlers: whether a function assigned to a type name (one that starts with an uppercase letter) is also attached as a method.
	// - errors: what happens with an error of the user's functions.
	valid_options = { 'collision': ['general', 'specific'], 'args': ['array', 'spread'], 'handlers': ['hidden', 'exposed'], 'errors': ['console', 'throw'] };

	function full_text(text){
		return 'Estructura (' + (this.name || 'Default') + '): ' + text;
	}

	function message(message_type, text){
		deliver_message.call(this, message_type, full_text.call(this, text));
	}

	// Writes a complete message at once. Where `setTimeout` exists, the same one is written at most once per second. Its time
	// decides it, not the timer, which only frees memory: one that never fires silences nothing.
	function deliver_message(message_type, text){
		if(typeof console === 'undefined' || !console[message_type]){
			if(message_type === 'error'){ throw new Error(text); }
			return;
		}
		if(!settimeout_is_on){
			console[message_type](text);
			return;
		}
		var now = new Date().getTime(), elapsed = (verify_own_property_fn.call(this.messages, text) ? now - this.messages[text] : -1);
		// A negative time is a clock that was set back.
		if(elapsed >= 0 && elapsed < 1000){ return; }
		this.messages[text] = now;
		try {
			// A timer that is a second late was cleared by other code, or the page was asleep.
			elapsed = now - flush_timer_time;
			if(flush_timer === null || elapsed < 0 || elapsed >= 2000){ flush_messages(); }
			console[message_type](text);
		}
		catch(error){
			// It was not written (e.g., no stack was left), so the next one is not a repetition.
			delete this.messages[text];
			throw error;
		}
	}

	// Forgets the messages written a second ago or more, and sets a timer to forget the others.
	function flush_messages(by_timer){
		var now = new Date().getTime(), count = ++flush_timer_count, is_any_left = false, elapsed;
		flush_timer = null;
		// A timer that fires long before its second is simulated by a test, which may run each new one at once: it would never end.
		if(by_timer && now - flush_timer_time < 500){ return; }
		for(var instance_name in messages){
			if(!verify_own_property_fn.call(messages, instance_name)){ continue; }
			for(var text in messages[instance_name]){
				if(!verify_own_property_fn.call(messages[instance_name], text)){ continue; }
				elapsed = now - messages[instance_name][text];
				if(elapsed >= 0 && elapsed < 1000){ is_any_left = true; }
				else { delete messages[instance_name][text]; }
			}
		}
		if(!is_any_left){ return; }
		flush_timer_time = now;
		// Some runtimes forbid timers while the modules load (e.g., Cloudflare Workers): the next message tries again.
		try { flush_timer = setTimeout(function(){ if(count === flush_timer_count){ flush_messages(true); } }, 1000); }
		catch(no_timer){}
		// In Node.js, the timer does not keep the process alive.
		if(flush_timer && flush_timer.unref){ flush_timer.unref(); }
	}

	// Warns that several types assign the same name. The record of a node keeps the text, for the conflicts that repeat on
	// every call. What a handler returns has no record: its names are not bounded.
	function conflict_warning(record, fn_name, type_name, specific){
		var texts = null, text;
		if(record){
			texts = record.texts || (record.texts = { general: {}, specific: {} });
			texts = specific ? texts.specific : texts.general;
			text = texts[fn_name];
		}
		if(typeof text !== 'string'){
			text = full_text.call(this, 'Conflict for "' + fn_name + '". A definition from type "' + type_name + '" ' + (specific
				? 'was ignored because a more specific definition with the same name already exists (collision: "specific"). This occurs when an input matches multiple types.'
				: 'is overwriting another same name method or handler. This occurs when an input matches multiple types.'));
			if(texts){ texts[fn_name] = text; }
		}
		deliver_message.call(this, 'warn', text);
	}

	// A stack overflow is always rethrown: if every pending call went on, an endless recursion would practically never end.
	function handle_user_error(error, origin){
		if(this.options.errors === 'throw' || is_stack_overflow(error)){ throw error; }
		message.call(this, 'error', origin + ' error: ' + text_of_error(error));
	}

	// Engines only tell it apart by its text: V8 and JavaScriptCore, SpiderMonkey, and the old ones of Microsoft. It uses as
	// little stack as possible, because almost none is left.
	function is_stack_overflow(error){
		var text;
		try { text = error && error.message; }
		catch(no_text){ return false; }
		return typeof text === 'string' && (text.indexOf('Maximum call stack') === 0 || text.indexOf('too much recursion') === 0 || text.indexOf('Out of stack space') === 0);
	}

	// Some values have no text (an object without prototype), and some fail on any use (a revoked Proxy).
	function text_of_error(error){
		try { return String(error); }
		catch(no_text){
			try { return get_primitive_type_fn.call(error); }
			catch(no_type){ return '[unknown error]'; }
		}
	}

	// Only null, undefined and `document.all`, an object that `typeof` reports as 'undefined', are equal to null.
	function primitive_name(input){
		return (input == null ? (input === null ? 'Null' : (input === undefined ? 'Undefined' : 'Object')) : (primitive_types_map[typeof input] || (isNaN(input) ? 'NaN' : 'Number')));
	}

	function constructor_name(input){
		return get_primitive_type_fn.call(input).slice(8, -1);
	}

	function is_correct_definition(definition, also_accepted_type, method_name, accepted_text){
		if(definition && (typeof definition === 'object' || typeof definition === also_accepted_type)){ return true; }
		message.call(this, 'warn', '"' + method_name + '" expects ' + accepted_text + '. The given value (' + primitive_name(definition) + ') was ignored.');
		return false;
	}

	// '__proto__' cannot be in the table: in an object literal, that key sets the prototype.
	function is_reserved_name(name){
		return name === '__proto__' || verify_own_property_fn.call(incorrect_fns_and_subtypes_names, name);
	}

	function is_correct_name(name){
		if(!is_reserved_name(name)){ return true; }
		message.call(this, 'warn', 'Name "' + name + '" is a reserved word and cannot be used.');
		return false;
	}

	function simple_object_extend(destination_object, source_object){
		for(var field in source_object){
			if(verify_own_property_fn.call(source_object, field)){ destination_object[field] = source_object[field]; }
		}
	}

	function new_record(){
		return { epoch: -1, node: null, names: null, sources: null, self: null, kids: {}, texts: null };
	}

	function plan_child(record, type_name){
		return (verify_own_property_fn.call(record.kids, type_name) ? record.kids[type_name] : (record.kids[type_name] = new_record()));
	}

	// The names of the functions that an object attaches as methods.
	function method_names(fns){
		var names = [], hidden_handlers = this.options.handlers === 'hidden', first_char;
		for(var fn_name in fns){
			if(!verify_own_property_fn.call(fns, fn_name) || typeof fns[fn_name] !== 'function'){ continue; }
			if(hidden_handlers && (first_char = fn_name.charAt(0)) !== first_char.toLowerCase()){ continue; }
			names.push(fn_name);
		}
		return names;
	}

	// The record of a node has the names of its methods, the user's functions behind them (`sources`), and the user's handler
	// (`self`). It is out of date after a registration in the node, a change of options, or if another node has taken its place.
	function update_record(record, node){
		if(record.epoch === this.epoch && record.node === node){ return; }
		var names = method_names.call(this, node), sources = {};
		for(var i = 0; i < names.length; i++){ sources[names[i]] = node[names[i]](); }
		record.names = names;
		record.sources = sources;
		record.self = (typeof node === 'function' ? node() : null);
		record.node = node;
		record.epoch = this.epoch;
	}

	// Runs the handler of a node, if it has one, and attaches its methods to the result. The nodes come from the most specific
	// to the most general, so with 'general' the last definition prevails, and with 'specific', the first one.
	// `may_collide` is false while the result is empty, to skip the search of a conflict.
	function attach_resolved_methods(result_object, node, type_name, main_fn_args, record, may_collide){
		var specific = this.options.collision === 'specific', returned_fns = null, names, methods, fn_name;
		if(typeof node === 'function'){
			// The handler can add properties to the result, its `this`.
			may_collide = true;
			try {
				update_record.call(this, record, node);
				returned_fns = record.self.apply(result_object, main_fn_args);
			}
			catch(error){ handle_user_error.call(this, error, 'Type handler function "' + type_name + '"'); }
		}
		// An object or a function that the handler returns takes the place of the methods of the node, unless it is the result.
		if(returned_fns && returned_fns !== result_object && (typeof returned_fns === 'object' || typeof returned_fns === 'function')){
			names = method_names.call(this, returned_fns);
			methods = returned_fns;
			record = null;
		}
		else {
			// Again, because the handler may have registered something.
			update_record.call(this, record, node);
			names = record.names;
			methods = record.sources;
		}
		for(var i = 0, names_length = names.length; i < names_length; i++){
			fn_name = names[i];
			if(may_collide && result_object[fn_name] !== undefined && verify_own_property_fn.call(result_object, fn_name)){
				conflict_warning.call(this, record, fn_name, type_name, specific);
				if(specific){ continue; }
			}
			result_object[fn_name] = adjust_method(this, fn_name, methods, main_fn_args);
		}
	}

	// The function that is attached to the result, for each value of options.args. The usual numbers of arguments go apart, to
	// build their array with its final size.
	function adjust_method(instance_context, method_name, methods, main_fn_args){
		if(instance_context.options.args === 'spread'){
			return function(){
				var dispatcher_length = main_fn_args.length, method_args;
				if(dispatcher_length === 1){ method_args = [main_fn_args[0], Array.prototype.slice.call(arguments)]; }
				else if(dispatcher_length === 2){ method_args = [main_fn_args[0], main_fn_args[1], Array.prototype.slice.call(arguments)]; }
				else {
					method_args = Array.prototype.slice.call(main_fn_args);
					method_args.push(Array.prototype.slice.call(arguments));
				}
				try { return methods[method_name].apply(this, method_args); }
				catch(error){ handle_user_error.call(instance_context, error, 'Method "' + method_name + '"'); }
				return this;
			};
		}
		return function(){
			var args_length = arguments.length, dispatcher_args = Array.prototype.slice.call(main_fn_args), method_args;
			if(args_length === 0){ method_args = [dispatcher_args]; }
			else if(args_length === 1){ method_args = [dispatcher_args, arguments[0]]; }
			else if(args_length === 2){ method_args = [dispatcher_args, arguments[0], arguments[1]]; }
			else {
				method_args = [dispatcher_args];
				for(var i = 0; i < args_length; i++){ method_args.push(arguments[i]); }
			}
			try { return methods[method_name].apply(this, method_args); }
			catch(error){ handle_user_error.call(instance_context, error, 'Method "' + method_name + '"'); }
			return this;
		};
	}

	function types_getter(matched_subtypes){
		return function(){
			var types_copy = [];
			simple_object_extend(types_copy, matched_subtypes);
			return types_copy;
		};
	}

	function subtype_definition_execution(definition, input, primitive_type, matched_subtypes){
		var evaluator = definition.fn;
		try { return (evaluator === constructor_name ? constructor_name(input) : evaluator(input, primitive_type, types_getter(matched_subtypes))); }
		catch(error){ handle_user_error.call(this, error, 'Subtype definition "' + definition.name + '" function'); }
		return false;
	}

	function is_array_index(name){
		var code = name.charCodeAt(0);
		return code < 58 && code > 47 && String(name >>> 0) === name;
	}

	// Whether a name that the array of types already holds is a native member of it, or was added to Object.prototype.
	function is_native_type_name(types, name){
		return verify_own_property_fn.call(types, name) || verify_own_property_fn.call(Array.prototype, name) || is_reserved_name(name);
	}

	// Adds to the detected types the ones that derive from the last of them, and then the ones that derive from each of those.
	function subtypes_recognition(input, matched_subtypes){
		var primitive_type = matched_subtypes[matched_subtypes.length - 1], definitions = this.subtypes[primitive_type], iterator = definitions.length;
		var definition, subtype_found, flag;
		while(iterator--){
			definition = definitions[iterator];
			subtype_found = definition.value || subtype_definition_execution.call(this, definition, input, primitive_type, matched_subtypes);
			if(!subtype_found){ continue; }
			if(typeof subtype_found !== 'string'){
				if(subtype_found !== true){ message.call(this, 'warn', 'Subtype definition "' + definition.name + '" should return a string or `true`. The definition name was used as the subtype name.'); }
				subtype_found = definition.name;
			}
			flag = matched_subtypes[subtype_found];
			if(flag === true){ continue; }
			if(flag === undefined ? is_array_index(subtype_found) : is_native_type_name(matched_subtypes, subtype_found)){
				message.call(this, 'warn', 'Subtype name "' + subtype_found + '" cannot be used because it is a native property of the array of types. It was ignored.');
				continue;
			}
			matched_subtypes.push(subtype_found);
			matched_subtypes[subtype_found] = true;
			if(verify_own_property_fn.call(this.subtypes, subtype_found)){ subtypes_recognition.call(this, input, matched_subtypes); }
		}
		return matched_subtypes;
	}

	// The array of types also works as a map: each name is a property with the value `true`.
	function type(input){
		var name = primitive_name(input), types = [name];
		types[name] = true;
		// The own property is checked last: a primitive type without subtypes, the usual case, costs a single read.
		return (this.subtypes[name] && verify_own_property_fn.call(this.subtypes, name) ? subtypes_recognition.call(this, input, types) : types);
	}

	// Places a function in the tree. The node is another function, which returns it, with the methods of the type: the user's
	// one may be the handler of several types. The first registered function is kept.
	function merge_type_fns_node(target_object, property_name, new_function){
		var existent_node = (verify_own_property_fn.call(target_object, property_name) ? target_object[property_name] : null);
		if(typeof existent_node === 'function'){
			if(existent_node() !== new_function){ message.call(this, 'warn', 'A method or handler is already registered for "' + (target_object === this ? 'Any' : property_name) + '", so the new one was ignored. The first registered function is kept.'); }
			return;
		}
		var node = function(){ return new_function; };
		simple_object_extend(node, existent_node);
		target_object[property_name] = node;
	}

	// Registers an object of assignments in a node, by default the root, or the root handler. `record` is the one of that node,
	// or null if no dispatch has reached it.
	function fn(new_type_fns, existent_type_fns, record){
		if(typeof new_type_fns === 'function'){
			merge_type_fns_node.call(this, this, 'fns', new_type_fns);
			return;
		}
		if(!existent_type_fns){
			existent_type_fns = this.fns;
			record = this.plan;
		}
		for(var type_name in new_type_fns){
			if(!verify_own_property_fn.call(new_type_fns, type_name) || !is_correct_name.call(this, type_name)){ continue; }
			var new_field = new_type_fns[type_name];
			switch(primitive_name(new_field)){
				case 'Function':
					merge_type_fns_node.call(this, existent_type_fns, type_name, new_field);
					if(record){ record.epoch = -1; }
				break;
				case 'Object':
					if(!verify_own_property_fn.call(existent_type_fns, type_name)){ existent_type_fns[type_name] = {}; }
					fn.call(this, new_field, existent_type_fns[type_name], (record && verify_own_property_fn.call(record.kids, type_name) ? record.kids[type_name] : null));
				break;
				default: message.call(this, 'warn', 'Invalid definition for "fn.' + type_name + '". Only Function or Object are allowed.');
			}
		}
	}

	// One that the list already has (e.g., a predefined set that two modules register) is moved to the end, which gives the
	// same types as a second copy. An evaluator function that can call getTypes() keeps its place too: there it finds other types.
	function add_subtype_definition(definitions, definition_name, kind, content){
		var last = -1, places = 0, definition;
		for(var i = 0; i < definitions.length; i++){
			if(definitions[i].name === definition_name && definitions[i][kind] === content){ last = i; places++; }
		}
		if(places){
			if(last === definitions.length - 1){ return; }
			definition = definitions[last];
			// getTypes() is the third parameter. A function that declares none can read it from `arguments`.
			if(places > 1 || kind !== 'fn' || content.length === 1 || content.length === 2){ definitions.splice(last, 1); }
		}
		else {
			definition = { name: definition_name };
			definition[kind] = content;
		}
		definitions.push(definition);
	}

	function definitions_of(type_name){
		return (verify_own_property_fn.call(this.subtypes, type_name) ? this.subtypes[type_name] : (this.subtypes[type_name] = []));
	}

	// Registers subtypes and aliases: each one derives from the type of its key or, in nested definitions, from the type that
	// contains it, whose list is `parent_definitions`.
	function subtype(new_definitions, parent_definitions){
		if(typeof new_definitions === 'string'){
			if(!verify_own_property_fn.call(predefined_subtypes, new_definitions)){
				message.call(this, 'warn', 'Unknown predefined set of subtypes "' + new_definitions + '". Nothing was registered.');
				return;
			}
			new_definitions = predefined_subtypes[new_definitions];
		}
		for(var definition_name in new_definitions){
			if(!verify_own_property_fn.call(new_definitions, definition_name) || !is_correct_name.call(this, definition_name)){ continue; }
			var content = new_definitions[definition_name], content_type = primitive_name(content);
			var is_array = (content_type === 'Object' && constructor_name(content) === 'Array');
			var definitions = parent_definitions || definitions_of.call(this, definition_name);
			switch(is_array ? 'Array' : content_type){
				case 'Object':
					subtype.call(this, content, definitions_of.call(this, definition_name));
				break;
				case 'Function':
					add_subtype_definition(definitions, definition_name, 'fn', content);
				break;
				case 'Array': case 'String':
					var aliases = (is_array ? content : [content]);
					for(var i = 0; i < aliases.length; i++){
						if(!aliases[i] || typeof aliases[i] !== 'string'){ message.call(this, 'warn', 'Subtype definition "' + definition_name + '" contains an invalid value which has been ignored.'); }
						else if(is_correct_name.call(this, aliases[i])){ add_subtype_definition(definitions, definition_name, 'value', aliases[i]); }
					}
				break;
				default: message.call(this, 'warn', 'Invalid definition for "subtype.' + definition_name + '". Only Object, Function, Array, or String are allowed.');
			}
		}
	}

	// Walks down the tree with the types of each argument. The nodes that the last one reaches, and at the end the root, attach
	// their methods to the result.
	function main_dispatcher(){
		var args_length = arguments.length, result_object = {}, attached = false, nodes = [this.fns], records = [this.plan];
		// With 'specific', the types of the first argument are compared first. 'general' keeps the order of the first versions.
		var specific_first = this.options.collision === 'specific';
		for(var args_iterator = 0; args_iterator < args_length && nodes.length; args_iterator++){
			var is_last = (args_iterator === args_length - 1), arg_types = type.call(this, arguments[args_iterator]);
			var next_nodes = [], next_records = [], nodes_length = nodes.length;
			for(var i = 0; i < nodes_length; i++){
				var index = (specific_first ? i : nodes_length - 1 - i), node = nodes[index], record = records[index], type_iterator = arg_types.length;
				while(type_iterator--){
					var type_name = arg_types[type_iterator];
					// The own property goes first: reading some names of a function throws ('caller', 'arguments').
					if(!verify_own_property_fn.call(node, type_name)){ continue; }
					if(is_last){
						attach_resolved_methods.call(this, result_object, node[type_name], type_name, arguments, plan_child(record, type_name), attached);
						attached = true;
					}
					else {
						next_nodes.push(node[type_name]);
						next_records.push(plan_child(record, type_name));
					}
				}
			}
			nodes = next_nodes;
			records = next_records;
		}
		attach_resolved_methods.call(this, result_object, this.fns, 'Any', arguments, this.plan, attached);
		return result_object;
	}

	function configure(options){
		if(options === undefined){ return; }
		if(get_primitive_type_fn.call(options) !== '[object Object]'){ message.call(this, 'warn', 'Options must be an object. The given value was ignored.'); return; }
		for(var option_name in options){
			if(!verify_own_property_fn.call(options, option_name)){ continue; }
			if(!verify_own_property_fn.call(valid_options, option_name)){ message.call(this, 'warn', 'Unknown option "' + option_name + '" ignored.'); continue; }
			var accepted_values = valid_options[option_name], value = options[option_name], is_valid = false;
			for(var i = 0; i < accepted_values.length; i++){ if(accepted_values[i] === value){ is_valid = true; break; } }
			if(!is_valid){ message.call(this, 'warn', 'Invalid value for option "' + option_name + '". Accepted values: "' + accepted_values.join('", "') + '". The current value "' + this.options[option_name] + '" was kept.'); continue; }
			this.options[option_name] = value;
			this.epoch++;
		}
	}

	function create_instance(name, options){
		messages[name] = {};
		var instance = { name: name, messages: messages[name], fns: {}, subtypes: {}, options: {}, epoch: 0, plan: new_record() };
		for(var option_name in valid_options){
			if(verify_own_property_fn.call(valid_options, option_name)){ instance.options[option_name] = valid_options[option_name][0]; }
		}
		configure.call(instance, options);
		var public_interface = function(){ return main_dispatcher.apply(instance, arguments); };
		public_interface.type = function(input){ return type.call(instance, input); };
		public_interface.fn = function(new_fns){
			if(is_correct_definition.call(instance, new_fns, 'function', 'fn', 'an Object or a Function')){ fn.call(instance, new_fns); }
			return public_interface;
		};
		public_interface.subtype = function(new_subtypes){
			if(is_correct_definition.call(instance, new_subtypes, 'string', 'subtype', 'an Object, or a String with the name of a predefined set')){ subtype.call(instance, new_subtypes); }
			return public_interface;
		};
		public_interface.config = function(new_options){
			if(arguments.length === 0){ var options_copy = {}; simple_object_extend(options_copy, instance.options); return options_copy; }
			configure.call(instance, new_options);
			return public_interface;
		};
		public_interface.instance = get_instance;
		subtype.call(instance, 'object-constructors');
		return public_interface;
	}

	// The messages about a wrong name keep their time with those of the default instance.
	function get_instance(name, options){
		if(typeof name !== 'string'){
			message.call({ name: '', messages: messages[''] }, 'warn', 'The name of an instance must be a String (' + primitive_name(name) + ' given). No instance was returned.');
			return;
		}
		if(is_reserved_name(name)){
			message.call({ name: name, messages: messages[''] }, 'error', 'Name "' + name + '" is a reserved word. Using default instance instead.');
			return get_instance('');
		}
		if(!verify_own_property_fn.call(instances, name)){ instances[name] = create_instance(name, options); }
		else if(options !== undefined){ message.call({ name: name, messages: messages[name] }, 'warn', 'The instance already exists, so the options passed to "instance" were ignored. Use "config" to change them.'); }
		return instances[name];
	}

	var _e = get_instance('');

	return _e;
}));
