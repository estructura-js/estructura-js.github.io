// Reactive extension: what the MutationObserver does with replaced and moved nodes, text that is not a template
// (<script>, <noscript>), radio groups, the control left out of a render, and boolean attributes.
// Run by reactive.html. Every case mounts its own root, removed when the case ends.
(async function () {
  var errors = [];
  var roots = [];
  window.addEventListener('error', function (e) { errors.push(e.message); });

  // The observer and the render run in microtasks: a timer runs after both
  function tick() {
    return T.wait(0);
  }

  // A root with this HTML, attached to the page, with its state (null if the instance failed to start)
  // and the warnings logged while it started. config is the second argument of _reactive(); prepare(root)
  // runs before the instance is created, for what innerHTML cannot build.
  function mount(html, config, prepare, tag) {
    var root = document.createElement(tag || 'div');
    root.innerHTML = html;
    if (prepare) { prepare(root); }
    document.body.appendChild(root);
    roots.push(root);
    var warnings = [];
    var warn = console.warn;
    console.warn = function () { warnings.push([].slice.call(arguments).join(' ')); };
    var instance;
    try { instance = config ? _reactive(root, config) : _reactive(root); }
    finally { console.warn = warn; }
    return {
      root: root,
      state: instance && typeof instance.state === 'function' ? instance.state() : null,
      warnings: warnings,
      $: function (selector) { return root.querySelector(selector); }
    };
  }

  // Runs fn, waits for the observer and the render, and returns the errors thrown meanwhile
  async function errorsDuring(fn) {
    var start = errors.length;
    await fn();
    await tick();
    return errors.slice(start);
  }

  // The variables of a state, without its methods
  function variables(state) {
    return Object.keys(state).filter(function (key) { return typeof state[key] !== 'function'; }).sort();
  }

  function same(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  function track(state) {
    var log = { created: [], deleted: [] };
    state.event('createdVariable', function (name) { log.created.push(name); });
    state.event('deletedVariable', function (name) { log.deleted.push(name); });
    return log;
  }

  function type(control, value) {
    control.value = value;
    control.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // A configuration whose variables_processor notes the expressions it is asked to evaluate
  function probe() {
    var calls = [];
    return { calls: calls, config: { variables_processor: function (key, expression) { calls.push(expression); return 'EVALUATED'; } } };
  }

  // Runs fn without the warnings of the sanitizer
  async function silent(fn) {
    var warn = console.warn;
    console.warn = function () {};
    try { await fn(); }
    finally { console.warn = warn; }
  }

  // Runs one case; a case that throws counts as a failed check
  async function run(name, fn) {
    try { await fn(); }
    catch (e) { T.check(name, false, 'threw: ' + (e && e.message)); }
    roots.splice(0).forEach(function (root) { root.remove(); });
    await tick();
  }

  try {
    // H-09.2a: a <textarea> whose text node is replaced

    await run('H-09.2a: replaced <textarea> template', async function () {
      var m = mount('<textarea>{{t}}</textarea>');
      var area = m.$('textarea');
      m.state.t = 'hello';
      await tick();
      var thrown = await errorsDuring(function () { area.textContent = '{{otra}}'; });
      m.state.otra = 'second';
      await tick();
      var shown = area.value;
      type(area, 'typed');
      var result = { thrown: thrown, variables: variables(m.state), shown: shown, otra: m.state.otra };
      T.check('H-09.2a: a <textarea> whose template is replaced binds the new variable', thrown.length === 0 && shown === 'second' && m.state.otra === 'typed', result);
    });

    await run('H-09.2a: <textarea> bound again', async function () {
      var m = mount('<textarea>{{t}}</textarea>');
      var area = m.$('textarea');
      var thrown = await errorsDuring(async function () {
        area.textContent = 'plain';
        await tick();
        m.state.t = 'again';
        await tick();
        area.textContent = '{{z}}';
      });
      m.state.z = 'zeta';
      await tick();
      T.check('H-09.2a: a <textarea> emptied to plain text can be bound again', thrown.length === 0 && area.value === 'zeta', { thrown: thrown, value: area.value });
    });

    await run('H-09.2a: failing record', async function () {
      var m = mount('<textarea>{{t}}</textarea><p></p>');
      var thrown = await errorsDuring(function () {
        m.$('textarea').appendChild(document.createTextNode('{{u}}'));
        m.$('p').appendChild(document.createTextNode('{{fresh}}'));
      });
      var result = { thrown: thrown, variables: variables(m.state) };
      T.check('H-09.2a: a failing mutation record no longer drops the rest of the batch', thrown.length === 1 && 'fresh' in m.state, result);
    });

    await run('Control: two text nodes in a <textarea>', async function () {
      var m = mount('<textarea>{{t}}</textarea>');
      var thrown = await errorsDuring(function () { m.$('textarea').appendChild(document.createTextNode('{{u}}')); });
      T.check('Control: a second bound text node in a <textarea> still throws', thrown.length === 1 && /already bound to "t"/.test(thrown[0]), thrown);
    });

    // H-09.2b: nodes moved inside the root

    await run('H-09.2b: moved item', async function () {
      var m = mount('<ul><li id="m1" title="{{a}}"><span>{{a}}</span><button disabled="{{d}}">x</button></li><li>{{b}}</li></ul>');
      var log = track(m.state);
      m.state.a = 'A';
      m.state.b = 'B';
      await tick();
      var list = m.$('ul');
      var item = m.$('#m1');
      list.appendChild(item);
      await tick();
      m.state.a = 'A2';
      m.state.d = true;
      await tick();
      var result = { last: list.lastElementChild.id, text: item.querySelector('span').textContent, title: item.title, disabled: item.querySelector('button').disabled, deleted: log.deleted };
      T.check('H-09.2b: an item moved inside the root keeps its text, attribute and boolean bindings', result.last === 'm1' && result.text === 'A2' && result.title === 'A2' && result.disabled === true && log.deleted.length === 0, result);
    });

    await run('H-09.2b: reordered list', async function () {
      var m = mount('<ul><li>{{a}}</li><li title="{{b}}">{{b}}</li><li><input value="{{c}}"></li></ul>');
      var log = track(m.state);
      m.state.a = '1';
      m.state.b = '2';
      m.state.c = '3';
      await tick();
      var list = m.$('ul');
      list.append.apply(list, [].slice.call(list.children).reverse());
      await tick();
      m.state.a = 'x';
      m.state.b = 'y';
      m.state.c = 'z';
      await tick();
      var items = [].map.call(list.children, function (li) {
        var input = li.querySelector('input');
        return li.textContent + '|' + li.title + '|' + (input ? input.value : '');
      });
      type(m.$('input'), 'typed');
      var result = { items: items, c: m.state.c, deleted: log.deleted };
      T.check('H-09.2b: reordering a whole list keeps every binding', same(items, ['||z', 'y|y|', 'x||']) && m.state.c === 'typed' && log.deleted.length === 0, result);
    });

    await run('H-09.2b: moved value with a template', async function () {
      var m = mount('<ul><li id="m1" title="{{a}}">{{a}}</li><li>{{b}}</li></ul>');
      var log = track(m.state);
      m.state.a = '{{x}}';
      await tick();
      var item = m.$('#m1');
      m.$('ul').appendChild(item);
      await tick();
      m.state.a = 'A3';
      await tick();
      var result = { variables: variables(m.state), created: log.created, text: item.textContent, title: item.title };
      T.check('H-09.2b: moving an item whose value contains {{x}} does not create "x"', !('x' in m.state) && result.text === 'A3' && result.title === 'A3', result);
    });

    await run('Control: moved and removed', async function () {
      var m = mount('<ul><li id="m1" title="{{a}}">{{a}}</li><li>{{b}}</li></ul>');
      var log = track(m.state);
      m.state.a = 'A';
      m.state.b = 'B';
      await tick();
      var list = m.$('ul');
      var item = m.$('#m1');
      var thrown = await errorsDuring(function () {
        list.appendChild(item);
        item.remove();
      });
      m.state.a = 'A2';
      m.state.b = 'B2';
      await tick();
      var result = { thrown: thrown, deleted: log.deleted, text: item.textContent, title: item.title, list: list.textContent };
      T.check('Control: an item moved and removed in the same turn is unbound', thrown.length === 0 && same(result.deleted, ['a']) && result.text === 'A' && result.title === 'A' && result.list === 'B2', result);
    });

    await run('Control: same variable in the replacement', async function () {
      var m = mount('<p>{{a}}</p>');
      var log = track(m.state);
      m.state.a = 'A';
      await tick();
      m.$('p').innerHTML = '<b>{{a}}</b>';
      await tick();
      m.state.a = 'A2';
      await tick();
      var result = { deleted: log.deleted, text: m.$('b').textContent };
      T.check('Control: a template replaced by another one with the same variable keeps it bound without deletedVariable', log.deleted.length === 0 && result.text === 'A2', result);
    });

    await run('Control: changed attribute and text', async function () {
      var m = mount('<span title="{{a}}">{{a}}</span>');
      m.state.a = 'A';
      await tick();
      var span = m.$('span');
      span.setAttribute('title', '{{t2}}');
      span.firstChild.data = '{{t3}}';
      await tick();
      m.state.t2 = 'T2';
      m.state.t3 = 'T3';
      m.state.a = 'A2';
      await tick();
      var result = { title: span.title, text: span.textContent };
      T.check('Control: an attribute or a text node changed to another template is bound to it', result.title === 'T2' && result.text === 'T3', result);
    });

    // Not in the plan: found while fixing H-09.2

    await run('Extra: Attr.isConnected', async function () {
      var m = mount('<span>{{a}}</span><input value="{{a}}">');
      var log = track(m.state);
      m.state.a = 'one';
      await tick();
      m.$('span').remove();
      await tick();
      m.state.a = 'two';
      await tick();
      var result = { value: m.$('input').value, deleted: log.deleted };
      T.check('Extra: removing a text node keeps the attribute bindings of its variable', result.value === 'two' && log.deleted.length === 0, result);
    });

    await run('Extra: comment', async function () {
      var m = mount('<span>{{c}}</span><!--note-->');
      var thrown = await errorsDuring(function () { m.root.lastChild.data = 'changed'; });
      T.check('Extra: changing a comment inside the root does not throw', thrown.length === 0, thrown);
    });

    // H-09.3: text that is not a template

    await run('H-09.3: inline <script> and <noscript>', async function () {
      var root = document.getElementById('h093-static');
      var script = root.querySelector('script');
      var noscript = root.querySelector('noscript');
      var before = [script.textContent, noscript.textContent];
      var state = _reactive(root).state();
      await tick();
      var result = { before: before, after: [script.textContent, noscript.textContent], variables: variables(state) };
      T.check('H-09.3: the text of an inline <script> and of <noscript> is not compiled', same(result.after, before) && same(result.variables, ['real']), result);
    });

    await run('H-09.3: template <script> and SVG <script>', async function () {
      var m = mount('<script type="text/x-template">Hello {{name}}!</script><svg><script>var s = "{{svgx}}";</script></svg><span>{{real}}</span>');
      var scripts = m.root.querySelectorAll('script');
      var result = { texts: [scripts[0].textContent, scripts[1].textContent], variables: variables(m.state) };
      T.check('H-09.3: the text of <script type="text/x-template"> and of an SVG <script> is not compiled', same(result.texts, ['Hello {{name}}!', 'var s = "{{svgx}}";']) && same(result.variables, ['real']), result);
    });

    await run('Control: <template>', async function () {
      var m = mount('<template><p>{{tpl}}</p></template>');
      var template = m.$('template');
      var compiled = 'tpl' in m.state;
      m.root.appendChild(template.content.cloneNode(true));
      await tick();
      m.state.tpl = 'T';
      await tick();
      var result = { compiled: compiled, content: template.innerHTML, clone: m.root.lastChild.textContent };
      T.check('Control: a <template> keeps its content, and its clone inserted in the root is reactive', !compiled && result.content === '<p>{{tpl}}</p>' && result.clone === 'T', result);
    });

    await run('Control: <style>', async function () {
      var m = mount('<style>.h093-style { color: {{c}}; }</style><span class="h093-style">x</span>');
      m.state.c = 'rgb(255, 0, 0)';
      await tick();
      var result = { css: m.$('style').textContent, color: getComputedStyle(m.$('span')).color };
      T.check('Control: the text of <style> is still compiled', result.css === '.h093-style { color: rgb(255, 0, 0); }' && result.color === 'rgb(255, 0, 0)', result);
    });

    await run('Control: <script> attributes', async function () {
      var m = mount('<script type="text/x-template" data-k="{{k}}">x</script>');
      m.state.k = 'K';
      await tick();
      T.check('Control: the attributes of a <script> are still compiled', m.$('script').getAttribute('data-k') === 'K', m.$('script').outerHTML);
    });

    // H-09.4b: radio groups

    await run('H-09.4b: group', async function () {
      var m = mount('<input type="radio" name="g" id="r1" checked="{{op1}}"><input type="radio" name="g" id="r2" checked="{{op2}}"><input type="radio" name="g" id="r3" checked="{{op3}}">');
      m.state.op1 = true;
      await tick();
      var start = m.$('#r1').checked;
      m.$('#r2').click();
      await tick();
      var result = { start: start, op1: m.state.op1, op2: m.state.op2, op3: m.state.op3 };
      T.check('H-09.4b: checking a radio button sets the variables of the rest of its group to false', start && result.op1 === false && result.op2 === true && !result.op3, result);
      m.state.on();
      await tick();
      var dom = { r1: m.$('#r1').checked, r2: m.$('#r2').checked, r3: m.$('#r3').checked };
      T.check('H-09.4b: state.on() after the user checks a radio button keeps that choice', same(dom, { r1: false, r2: true, r3: false }), dom);
    });

    await run('H-09.4b: unbound radio button', async function () {
      var m = mount('<input type="radio" name="g" id="r1" checked="{{op1}}"><input type="radio" name="g" id="r2">');
      m.state.op1 = true;
      await tick();
      m.$('#r2').click();
      await tick();
      T.check('H-09.4b: checking a radio button without a binding also clears the variables of its group', m.state.op1 === false, { op1: m.state.op1 });
    });

    await run('H-09.4b: forms', async function () {
      var m = mount('<form><input type="radio" name="g" id="a1" checked="{{a1}}"><input type="radio" name="g" id="a2" checked="{{a2}}"></form>' +
        '<form><input type="radio" name="g" id="b1" checked="{{b1}}"><input type="radio" name="g" id="b2" checked="{{b2}}"></form>');
      m.state.a1 = true;
      m.state.b1 = true;
      await tick();
      m.$('#a2').click();
      await tick();
      var result = { a1: m.state.a1, a2: m.state.a2, b1: m.state.b1, b2: m.state.b2, b1Checked: m.$('#b1').checked };
      T.check('H-09.4b: the same name in another form is another group', result.a1 === false && result.a2 === true && result.b1 === true && !result.b2 && result.b1Checked, result);
    });

    // H-09.1: the control whose event changed the state

    await run('H-09.1: normalized value', async function () {
      var m = mount('<input value="{{v}}"><span>{{v}}</span>');
      var input = m.$('input');
      var normalize = function (e) {
        if (e.target === input) { m.state.v = m.state.v.trim().toUpperCase(); }
      };
      document.addEventListener('input', normalize);
      try {
        type(input, ' ab ');
        await tick();
      }
      finally { document.removeEventListener('input', normalize); }
      var result = { input: input.value, state: m.state.v, span: m.$('span').textContent };
      T.check('H-09.1: a value normalized by a later listener of the same event reaches the control', result.input === 'AB' && result.state === 'AB' && result.span === 'AB', result);
    });

    await run('Control: control not rewritten', async function () {
      var m = mount('<input value="{{v}}"><span>{{v}}</span>');
      var input = m.$('input');
      var mutated = [];
      m.state.event('beforeMutateVariable', function (name, value, element) { mutated.push(element.nodeName); });
      type(input, 'typed');
      await tick();
      var result = { state: m.state.v, input: input.value, mutated: mutated };
      T.check('Control: the control whose event changed the state is not rewritten with its own value', result.state === 'typed' && result.input === 'typed' && same(mutated, ['SPAN']), result);
    });

    // H-09.4c: boolean attributes

    await run('H-09.4c: two variables', async function () {
      var m = mount('<button disabled="{{a}}{{b}}">x</button>');
      var button = m.$('button');
      var bound = variables(m.state);
      m.state.a = true;
      await tick();
      m.state.b = false;
      await tick();
      var result = { warnings: m.warnings, bound: bound, disabled: button.disabled };
      T.check('H-09.4c: a boolean attribute with two variables warns and follows only the first', m.warnings.length === 1 && /"disabled"/.test(m.warnings[0]) && same(bound, ['a']) && result.disabled === true, result);
    });

    await run('H-09.4c: text around', async function () {
      var m = mount('<button disabled="no{{a}}">x</button>');
      var button = m.$('button');
      m.state.a = true;
      await tick();
      var on = button.disabled;
      m.state.a = false;
      await tick();
      var result = { warnings: m.warnings, on: on, off: button.disabled };
      T.check('H-09.4c: a boolean attribute with text around its variable warns', m.warnings.length === 1 && on === true && result.off === false, result);
    });

    await run('Control: single boolean template', async function () {
      var m = mount('<button id="b1" disabled="{{a}}">x</button><button id="b2" disabled="{{!x}}">y</button><button id="b3" disabled=" {{c}} ">z</button>');
      m.state.a = true;
      m.state.c = true;
      await tick();
      var keys = variables(m.state);
      var result = { warnings: m.warnings, disabled: [m.$('#b1').disabled, m.$('#b2').disabled, m.$('#b3').disabled], variables: keys };
      T.check('Control: a boolean attribute with one variable or expression does not warn', m.warnings.length === 0 && same(result.disabled, [true, false, true]) && keys.length === 3 && /^_e_/.test(keys[0]), result);
    });

    await run('Control: two variables in checked', async function () {
      var m = mount('<input type="checkbox" checked="{{a}}{{b}}">');
      T.check('Control: two variables in "checked" still make the startup fail', m.state === null && m.warnings.length === 0, { started: m.state !== null, warnings: m.warnings });
    });

    // N-23: names that exist on Object.prototype are not private methods, boolean attributes or registry entries

    await run('N-23: variables named after Object.prototype', async function () {
      var m = mount('<span id="s">{{toString}}</span><span id="c">{{constructor}}</span><span id="h">{{hasOwnProperty}}</span>');
      var thrown = [];
      ['toString', 'constructor', 'hasOwnProperty'].forEach(function (name) {
        try { m.state[name] = 'set ' + name; }
        catch (e) { thrown.push(e.message); }
      });
      await tick();
      var result = { thrown: thrown, shown: [m.$('#s').textContent, m.$('#c').textContent, m.$('#h').textContent] };
      T.check('N-23: variables named "toString", "constructor" or "hasOwnProperty" can be assigned and shown',
        thrown.length === 0 && same(result.shown, ['set toString', 'set constructor', 'set hasOwnProperty']), result);
      var privates = [];
      ['on', 'off', 'stop', 'event'].forEach(function (name) {
        try { m.state[name] = 1; }
        catch (e) { privates.push(name); }
      });
      T.check('Control: the methods of the state still cannot be overwritten', same(privates, ['on', 'off', 'stop', 'event']), privates);
      var events = [];
      ['toString', 'constructor', '__proto__'].forEach(function (name) {
        try { m.state.event(name, function () {}); events.push(name + ' accepted'); }
        catch (e) { events.push(e.message); }
      });
      T.check('N-23: an event named after Object.prototype is not recognized',
        same(events, ['Unrecognized event: toString', 'Unrecognized event: constructor', 'Unrecognized event: __proto__']), events);
    });

    await run('N-23: attribute named constructor', async function () {
      var m = mount('<input id="i" constructor="{{c}}"><button id="b" disabled="{{d}}">x</button>');
      m.state.c = 'value';
      m.state.d = true;
      await tick();
      var input = m.$('#i');
      var result = { attribute: input.getAttribute('constructor'), ownProperty: Object.prototype.hasOwnProperty.call(input, 'constructor'), disabled: m.$('#b').disabled };
      T.check('N-23: an attribute named "constructor" gets the value of its variable, like any attribute that is not boolean',
        result.attribute === 'value' && !result.ownProperty, result);
      T.check('Control: "disabled" is still a boolean attribute', result.disabled === true, result);
    });

    await run('N-23: attribute named __proto__ on a textarea', async function () {
      var m = mount('<textarea __proto__="{{p}}">{{t}}</textarea>');
      var area = m.$('textarea');
      var started = m.state !== null;
      if (started) {
        m.state.p = 'attr';
        m.state.t = 'text';
        await tick();
      }
      var result = { started: started, attribute: area.getAttribute('__proto__'), value: area.value };
      T.check('N-23: an attribute named "__proto__" does not break the binding of a <textarea>',
        started && result.attribute === 'attr' && result.value === 'text', result);
    });

    await run('REA-1: one mutation per change', async function () {
      var m = mount('<option value="{{a}}">x</option><button value="{{a}}">y</button><progress max="100" value="{{n}}"></progress><input type="number" value="{{n}}">');
      m.state.a = 'one';
      m.state.n = '7';
      await tick();
      var records = [];
      var observer = new MutationObserver(function (list) { records = records.concat(list); });
      observer.observe(m.root, { attributes: true, characterData: true, childList: true, subtree: true });
      m.state.a = 'two';
      m.state.n = '8';
      await tick();
      m.state.a = 'three';
      m.state.n = '9';
      await tick();
      observer.disconnect();
      var result = { mutations: records.length, option: m.$('option').value, button: m.$('button').value, progress: m.$('progress').value, input: m.$('input').value };
      T.check('REA-1: elements whose "value" reflects the attribute stay bound after every change',
        same(result, { mutations: 8, option: 'three', button: 'three', progress: 9, input: '9' }), result);
    });

    await run('REA-2: SVG animations of a URL', async function () {
      var m = mount('<svg><a><animate attributeName="href" values="{{list}}"></animate><set attributeName="xlink:href" to="{{to}}"></set><animate id="c" attributeName="fill" values="{{fill}}"></animate><animate id="n" attributeName="{{name}}" values="#x"></animate></a></svg>');
      var warn = console.warn;
      console.warn = function () {};
      m.state.list = '#a;java\tscript:alert(1)';
      m.state.to = 'javascript:alert(1)';
      m.state.fill = 'red;javascript:x';
      m.state.name = 'href';
      await tick();
      console.warn = warn;
      var result = [m.$('animate').getAttribute('values'), m.$('set').getAttribute('to'), m.$('#c').getAttribute('values'), m.$('#n').getAttribute('attributeName')];
      T.check('REA-2: an animation cannot write an unsafe URL', same(result, ['', '', 'red;javascript:x', '']), result);
      m.state.list = '#a;#b';
      await tick();
      T.check('Control: an animation of safe URLs is written', m.$('animate').getAttribute('values') === '#a;#b', m.$('animate').getAttribute('values'));
    });

    await run('REA-3: text around a two-way variable', async function () {
      var m = mount('<input value="Hello {{name}}!"><textarea> {{note}} </textarea>');
      m.state.name = 'Ana';
      m.state.note = 'n';
      await tick();
      type(m.$('input'), 'Hello Ana Mar!');
      type(m.$('textarea'), 'typed');
      await tick();
      var result = { name: m.state.name, note: m.state.note, input: m.$('input').value, warned: m.warnings.length };
      T.check('REA-3: with text around, what is typed does not reach the state, and it is warned; spaces do not count',
        same(result, { name: 'Ana', note: 'typed', input: 'Hello Ana Mar!', warned: 1 }), result);
    });

    await run('REA-4: classList on a bound attribute', async function () {
      var m = mount('<p class="a {{c}}"></p>');
      m.state.c = 'red';
      await tick();
      m.$('p').classList.add('open');
      await tick();
      m.state.c = 'blue';
      await tick();
      T.check('REA-4: a change made by other code does not end the binding', m.$('p').className === 'a blue', m.$('p').className);
      m.$('p').removeAttribute('class');
      await tick();
      m.state.c = 'green';
      await tick();
      T.check('Control: removing the attribute ends it', !m.$('p').hasAttribute('class'), m.$('p').className);
    });

    await run('REA-5: a listener that throws', async function () {
      var m = mount('<i>{{a}}</i><b>{{b}}</b>');
      m.state.event('afterMutateVariable', function (name) { if (name === 'a') { throw null; } });
      // The render runs in a promise
      var thrown = [], rejected = function (e) { thrown.push(String(e.reason && e.reason.message)); };
      window.addEventListener('unhandledrejection', rejected);
      m.state.a = '1';
      m.state.b = '2';
      await T.wait(20);
      window.removeEventListener('unhandledrejection', rejected);
      T.check('REA-5: an error while rendering a variable does not stop the others', m.root.textContent === '12' && thrown.length === 1, { text: m.root.textContent, thrown: thrown });
    });

    await run('REP-3: stop(), on() and off() of the state', async function () {
      var m = mount('<p>{{a}}</p><input value="{{b}}">'), events = [];
      ['reactiveOn', 'reactiveStop', 'reactiveOff'].forEach(function (name) { m.state.event(name, function () { events.push(name); }); });
      m.state.a = '1';
      await tick();
      m.state.stop();
      m.$('input').value = 'typed';
      m.$('input').dispatchEvent(new Event('input', { bubbles: true }));
      m.root.insertAdjacentHTML('beforeend', '<i>{{a}}</i>');
      await tick();
      T.check('REP-3: after stop() neither the controls nor the new nodes are followed', m.state.b !== 'typed' && m.$('i').textContent === '{{a}}', { b: m.state.b, added: m.$('i').textContent });
      m.state.on();
      await tick();
      T.check('REP-3: on() follows them again, with the nodes added meanwhile', m.$('i').textContent === '1', m.root.innerHTML);
      m.state.off();
      m.state.a = '2';
      await tick();
      T.check('REP-3: off() releases the variables: the page is not written any more', m.$('p').textContent === '1' && events.join() === 'reactiveStop,reactiveOn,reactiveStop,reactiveOff', { html: m.root.innerHTML, events: events });
    });

    await run('REA-8: a removed element with a boolean attribute', async function () {
      var m = mount('<button disabled="{{idle}}">x</button>');
      var log = track(m.state);
      m.state.idle = false;
      await tick();
      m.$('button').remove();
      await tick();
      T.check('REA-8: its variable is released although the attribute was not present', same(log.deleted, ['idle']), log.deleted);
    });

    await run('REA-9: a node with several variables', async function () {
      var m = mount('<p>{{a}} {{b}} {{a}}</p>');
      var writes = 0;
      var observer = new MutationObserver(function (list) { writes += list.length; });
      observer.observe(m.root, { characterData: true, childList: true, subtree: true });
      m.state.a = '1';
      m.state.b = '2';
      await tick();
      observer.disconnect();
      T.check('REA-9: it is written once per render', writes === 1 && m.root.textContent === '1 2 1', { writes: writes, text: m.root.textContent });
    });

    await run('REA-7, REA-10: roots and names that cannot be used', async function () {
      var error = console.error, messages = [];
      console.error = function () { messages.push([].slice.call(arguments).join(' ')); };
      try {
        _reactive(document.createDocumentFragment());
        mount('<p>{{stop}}</p>');
      }
      finally { console.error = error; }
      T.check('REA-7, REA-10: a fragment and a variable with the name of a method are reported',
        messages.length === 2 && /The root must be an element, a text node, a ShadowRoot or a document, not "[^"]*DocumentFragment[^"]*"\./.test(messages[0]) && /"stop" is a method/.test(messages[1]), messages);
    });

    await run('REA-6: delimiters with characters that HTML escapes', async function () {
      var pairs = [['<%', '%>'], ['&{', '}'], ['<<', '>>']], result = [];
      for (var i = 0; i < pairs.length; i++) {
        var open = pairs[i][0], close = pairs[i][1];
        var m = mount('<p><b></b></p>', { variables_prefix: open, variables_postfix: close }, function (root) {
          root.insertBefore(document.createTextNode(open + 'x' + close), root.firstChild);
          root.querySelector('p').setAttribute('title', 'a' + open + ' x ' + close + 'b');
          root.querySelector('b').textContent = open + 'x' + close;
        });
        m.state.x = 'X';
        await tick();
        result.push([m.root.firstChild.data, m.$('p').title, m.$('b').textContent].join());
      }
      T.check('REA-6: "<", ">" and "&" in the delimiters work in the root, in its descendants and in attributes', same(result, ['X,aXb,X', 'X,aXb,X', 'X,aXb,X']), result);
    });

    await run('REA-2: "from" and "by" of an animation', async function () {
      var m = mount('<svg><a><animate attributeName="href" from="{{u}}" by="{{u}}"></animate><animate id="x" attributeName="x" from="{{u}}" by="{{u}}"></animate></a></svg>');
      await silent(async function () {
        m.state.u = 'JavaScript:alert(1)';
        await tick();
      });
      var result = [m.$('animate').getAttribute('from'), m.$('animate').getAttribute('by'), m.$('#x').getAttribute('from'), m.$('#x').getAttribute('by')];
      T.check('REA-2: "from" and "by" are filtered like "to" and "values"', same(result, ['', '', 'JavaScript:alert(1)', 'JavaScript:alert(1)']), result);
    });

    await run('REA-10: null and undefined', async function () {
      var m = mount('<b>{{n}}</b><u>{{u}}</u><i title="{{n}}|{{u}}">i</i><input value="{{n}}">');
      m.state.u = 'value';
      await tick();
      m.state.n = null;
      m.state.u = undefined;
      await tick();
      var result = [m.$('b').textContent, m.$('u').textContent, m.$('i').title, m.$('input').value];
      T.check('REA-10: null is written as "null", and undefined as empty text', same(result, ['null', '', 'null|', 'null']), result);
    });

    // R-REA-1: a value of the state that contains the delimiters is never compiled as a template

    await run('R-REA-1: node inserted again', async function () {
      var p = probe(), m = mount('<p>{{msg}}</p>', p.config);
      m.state.msg = 'Hi {{ 1 + 1 }}';
      await tick();
      var node = m.$('p');
      node.remove();
      await tick();
      m.root.appendChild(node);
      await tick();
      var result = { text: node.textContent, calls: p.calls.slice(), variables: variables(m.state) };
      T.check('R-REA-1: a value with delimiters is not compiled when its node is inserted again', same(result, { text: 'Hi {{ 1 + 1 }}', calls: [], variables: ['msg'] }), result);
      m.root.insertAdjacentHTML('beforeend', '<i>{{ 2 + 2 }}</i>');
      await tick();
      T.check('Control: a template that other code inserts is still compiled', same(p.calls, ['2 + 2']), p.calls);
    });

    await run('R-REA-1: attribute changed by other code', async function () {
      var p = probe(), m = mount('<p class="a {{cls}}">x</p>', p.config);
      var node = m.$('p');
      // Without spaces: classList writes the attribute again as a list of words without duplicates
      m.state.cls = '{{1+1}}';
      await tick();
      node.classList.add('open');
      await tick();
      var result = { class: node.className, calls: p.calls.slice(), variables: variables(m.state) };
      T.check('R-REA-1: a value with delimiters is not compiled when other code changes its attribute', same(result, { class: 'a {{1+1}} open', calls: [], variables: ['cls'] }), result);
      m.state.cls = 'blue';
      await tick();
      var bound = node.className;
      node.setAttribute('class', 'b {{other}}');
      await tick();
      m.state.other = 'o';
      await tick();
      T.check('Control: the attribute stays bound, and once its value has no delimiters another template is compiled', bound === 'a blue' && node.className === 'b o', [bound, node.className]);
    });

    await run('R-REA-1: off() and on()', async function () {
      var p = probe(), m = mount('<p>{{msg}}</p><i title="{{msg}}">i</i>', p.config);
      m.state.msg = '{{ 1 + 1 }}';
      await tick();
      m.state.off();
      m.state.on();
      await tick();
      var again = _reactive(m.root, p.config).state();
      var result = { html: m.root.innerHTML, calls: p.calls.slice(), variables: variables(m.state), again: variables(again) };
      again.off();
      T.check('R-REA-1: a value with delimiters is not compiled by on() after off(), nor by another instance',
        same(result, { html: '<p>{{ 1 + 1 }}</p><i title="{{ 1 + 1 }}">i</i>', calls: [], variables: ['msg'], again: [] }), result);
    });

    // The name of a variable is not an expression: only what was written in the node tells that it is a value
    await run('R-REA-1: a value with the name of a variable', async function () {
      var m = mount('<p>{{msg}}</p><b class="a {{cls}}">b</b><i title="{{msg}}">i</i>');
      m.state.msg = 'Hi {{other}}';
      m.state.cls = '{{other}}';
      await tick();
      var node = m.$('p');
      node.remove();
      await tick();
      m.root.appendChild(node);
      m.$('b').classList.add('open');
      await tick();
      var result = { text: node.textContent, class: m.$('b').className, title: m.$('i').title, variables: variables(m.state) };
      T.check('R-REA-1: a value with the name of a variable is not a template when its node is inserted again or its attribute changes',
        same(result, { text: 'Hi {{other}}', class: 'a {{other}} open', title: 'Hi {{other}}', variables: ['cls', 'msg'] }), result);
      m.state.cls = 'blue';
      await tick();
      T.check('R-REA-1: and that attribute stays bound', m.$('b').className === 'a blue', m.$('b').className);

      m.state.cls = '{{other}}';
      await tick();
      m.state.off();
      m.state.on();
      await tick();
      var again = _reactive(m.root).state();
      result = { text: node.textContent, class: m.$('b').className, title: m.$('i').title, variables: variables(m.state), again: variables(again) };
      again.off();
      T.check('R-REA-1: nor is it after off() and on(), nor for another instance',
        same(result, { text: 'Hi {{other}}', class: 'a {{other}}', title: 'Hi {{other}}', variables: ['cls', 'msg'], again: [] }), result);
    });

    await run('R-REA-1: <output value>', async function () {
      var p = probe(), m = mount('<output value="{{x}}">o</output>', p.config);
      m.state.x = 'a {{ 1 + 1 }}';
      await tick();
      await tick();
      var result = { text: m.$('output').textContent, calls: p.calls.slice(), variables: variables(m.state) };
      T.check('R-REA-1: the text that <output> shows for its value is not compiled', same(result, { text: 'a {{ 1 + 1 }}', calls: [], variables: ['x'] }), result);
    });

    await run('R-REA-2: names with a prefix', async function () {
      var XLINK = 'http://www.w3.org/1999/xlink', SVG = 'http://www.w3.org/2000/svg';
      var m = mount('<svg><a></a><a></a></svg>', null, function (root) {
        var links = root.querySelectorAll('a'), animation = document.createElementNS(SVG, 'svg:set');
        links[0].setAttributeNS(XLINK, 'x:href', '{{u}}');
        animation.setAttribute('attributeName', 'href');
        animation.setAttribute('to', '{{u}}');
        links[1].appendChild(animation);
      });
      await silent(async function () {
        m.state.u = 'javascript:alert(1)';
        await tick();
      });
      var result = [m.$('a').getAttributeNS(XLINK, 'href'), m.root.querySelectorAll('a')[1].firstChild.getAttribute('to')];
      T.check('R-REA-2: "x:href" and <svg:set> are filtered like "xlink:href" and <set>', same(result, ['', '']), result);
      m.state.u = '#ok';
      await tick();
      T.check('Control: a safe URL is written in them', m.$('a').getAttributeNS(XLINK, 'href') === '#ok', m.$('a').getAttributeNS(XLINK, 'href'));
    });

    await run('R-REA-3: "deletedVariable" throws during a render', async function () {
      var m = mount('<i>{{a}} {{z}}</i><b>{{b}}</b><u>{{k}}</u>'), deleted = [];
      m.state.event('deletedVariable', function (name) { deleted.push(name); if (name === 'a') { throw new Error('boom'); } });
      var thrown = [], rejected = function (e) { thrown.push(String(e.reason && e.reason.message)); };
      window.addEventListener('unhandledrejection', rejected);
      m.state.a = '1';
      m.state.b = '2';
      m.state.k = '3';
      // In the same task: the render finds the removed node before the observer does
      m.$('i').remove();
      await T.wait(20);
      window.removeEventListener('unhandledrejection', rejected);
      var result = { text: m.root.textContent, thrown: thrown, deleted: deleted };
      T.check('R-REA-3: a callback that throws while a removed node is released does not stop the render',
        result.text === '23' && thrown.length === 1 && /boom/.test(thrown[0]) && same(deleted, ['a', 'z']), result);
    });

    await run('R-REA-4: roots that cannot be used', async function () {
      var error = console.error, messages = [], results;
      console.error = function () { messages.push([].slice.call(arguments).join(' ')); };
      try {
        var detached = document.createElement('div'), owner = document.createElement('i');
        detached.innerHTML = '<p>{{x}}</p>';
        owner.setAttribute('title', '{{x}}');
        results = [_reactive(detached), _reactive(document.createComment('{{x}}')), _reactive(owner.attributes[0])].map(function (instance) { return typeof (instance && instance.state); });
      }
      finally { console.error = error; }
      T.check('R-REA-4: an element outside the document, a comment and an attribute are rejected, each with its error',
        same(results, ['undefined', 'undefined', 'undefined']) && messages.length === 3 && /must be connected to a document/.test(messages[0]) && /not "[^"]*Comment/.test(messages[1]) && /not "[^"]*Attr/.test(messages[2]), { results: results, messages: messages });
      var parent = document.createElement('div');
      parent.textContent = 'Hi {{x}}';
      document.body.appendChild(parent);
      roots.push(parent);
      var state = _reactive(parent.firstChild).state();
      state.x = 'there';
      await tick();
      state.off();
      T.check('Control: a text node is still a root', parent.textContent === 'Hi there', parent.textContent);
    });

    await run('R-REA-8: boolean attribute without its property', async function () {
      var m = mount('<div disabled="{{r}}">d</div><span readonly="{{r}}">s</span><input readonly="{{r}}">');
      var nodes = [m.$('div'), m.$('span'), m.$('input')];
      function attributes() { return [nodes[0].hasAttribute('disabled'), nodes[1].hasAttribute('readonly'), nodes[2].hasAttribute('readonly'), nodes[2].readOnly]; }
      m.state.r = true;
      await tick();
      var on = attributes();
      m.state.r = false;
      await tick();
      var result = { on: on, off: attributes(), own: nodes.map(function (node) { return Object.keys(node); }) };
      T.check('R-REA-8: an element without the property only gets the attribute, and <input> gets "readOnly"',
        same(result, { on: [true, true, true, true], off: [false, false, false, false], own: [[], [], []] }), result);
    });

    await run('R-REA-10: other bindings of the control that the user changes', async function () {
      var m = mount('<input value="{{q}}" title="{{q}}" data-n="n {{q}}"><textarea title="{{t}}">{{t}}</textarea>');
      var input = m.$('input'), area = m.$('textarea'), writes = [];
      m.state.event('beforeMutateVariable', function (name, value, element, node, attribute) { writes.push(element.nodeName + '.' + attribute); });
      type(input, 'abc');
      type(area, 'def');
      await tick();
      var result = { title: input.title, data: input.getAttribute('data-n'), area: area.title, writes: writes, values: [input.value, area.value] };
      T.check('R-REA-10: only the binding that the user changed is left out of the render, not the rest of the control',
        same(result, { title: 'abc', data: 'n abc', area: 'def', writes: ['INPUT.title', 'INPUT.data-n', 'TEXTAREA.title'], values: ['abc', 'def'] }), result);
    });

    await run('R-REA-11: a form with a control named "attributes"', async function () {
      var m = mount('<form class="{{k}}"><input name="attributes"></form>');
      var form = m.$('form');
      m.state.k = 'K';
      await tick();
      var thrown = await errorsDuring(function () { form.setAttribute('title', '{{t}}'); });
      m.state.t = 'T';
      await tick();
      var result = { class: form.getAttribute('class'), title: form.getAttribute('title'), thrown: thrown };
      T.check('R-REA-11: the templates of the form are compiled, and a change of its attributes does not throw', same(result, { class: 'K', title: 'T', thrown: [] }), result);
    });

    await run('R-REA-12: on() with a node that fails', async function () {
      var m = mount('<i>{{a}}</i><input value="{{v}}">'), fail = false, message = '';
      m.state.event('afterMutateVariable', function () { if (fail) { fail = false; throw new Error('once'); } });
      m.state.stop();
      fail = true;
      try { m.state.on(); }
      catch (e) { message = e.message; }
      m.root.insertAdjacentHTML('beforeend', '<u>{{b}}</u>');
      type(m.$('input'), 'typed');
      await tick();
      m.state.b = 'B';
      await tick();
      var result = { message: message, added: m.$('u').textContent, typed: m.state.v };
      T.check('R-REA-12: on() throws the error of the node, and the instance is on', /once/.test(result.message) && result.added === 'B' && result.typed === 'typed', result);
    });

    await run('R-REA-12: a start that fails', async function () {
      var root = document.createElement('div'), error = console.error, messages = [];
      root.innerHTML = '<i title="{{a}}">i</i>';
      document.body.appendChild(root);
      roots.push(root);
      console.error = function () { messages.push([].slice.call(arguments).join(' ')); };
      var instance;
      try { instance = _reactive(root, { sanitizer: function () { throw new Error('refused'); } }); }
      finally { console.error = error; }
      // With the observer running, this template would be an error
      var thrown = await errorsDuring(function () { root.insertAdjacentHTML('beforeend', '<b>{{off}}</b>'); });
      T.check('Control: an instance that fails to start leaves no observer behind',
        typeof (instance && instance.state) === 'undefined' && messages.length === 1 && /no instance was created.*refused/.test(messages[0]) && thrown.length === 0, { messages: messages, thrown: thrown });
    });

    // T-REA-1: the text that came in a value of the state, once it is in nodes that the library did not write

    await run('T-REA-1: copies of a value with an expression', async function () {
      async function evaluated(name, value, change, html) {
        var p = probe(), m = mount(html || '<p>{{v}}</p>', p.config), warnings = [], warn = console.warn;
        m.state.v = value;
        await tick();
        console.warn = function (text) { warnings.push(text); };
        await change(m.$('p'), m);
        await tick();
        console.warn = warn;
        return [name, p.calls, warnings.length];
      }
      var results = [
        await evaluated('cloned', 'a {{ x(1) }} b', function (p) { p.parentNode.appendChild(p.cloneNode(true)); }),
        await evaluated('split', 'a {{ x(2) }} b', function (p) { p.firstChild.splitText(1); }),
        await evaluated('split inside', 'a {{ y {{ x(3) }} b', function (p) { p.firstChild.splitText(6); }),
        await evaluated('merged', 'a {{ x(4) }}', function (p) { p.firstElementChild.remove(); p.normalize(); }, '<p>n {{w}}<i></i>{{v}}</p>'),
        await evaluated('other spaces', 'a {{ x( 5,\n 5 ) }}', function (p) { p.parentNode.insertAdjacentHTML('beforeend', '<i>' + p.innerText + '</i>'); }),
        await evaluated('written by the page', '{{ x(6) }}', function (p, m) { p.title = m.state.v; p.textContent = m.state.v; }),
        await evaluated('not a String', ['{{ x(7) }}'], function (p) { p.parentNode.appendChild(p.cloneNode(true)); }),
        await evaluated('never shown', '{{ x(8) }}', function (p, m) { p.textContent = m.state.v; }, '<p>{{other}}</p>')
      ];
      var p = probe(), m = mount('<p>{{w}}{{v}}</p>', p.config);
      m.state.w = 'a {';
      m.state.v = '{ x(10) }}';
      await tick();
      await silent(async function () { m.root.appendChild(m.$('p').cloneNode(true)); await tick(); });
      results.push(['made by two values', p.calls, 1]);
      T.check('T-REA-1: an expression that came in a value of the state is not evaluated, wherever that text is copied, and it is warned once',
        results.every(function (result) { return result[1].length === 0 && result[2] === 1; }), results);
    });

    await run('T-REA-1: a line break in an editable element', async function () {
      var p = probe(), m = mount('<div contenteditable="true">{{v}}</div>', p.config), area = m.$('div');
      m.state.v = 'Hi {{ x(11) }} end';
      await tick();
      area.focus();
      var selection = window.getSelection(), range = document.createRange();
      range.setStart(area.firstChild, area.firstChild.data.length - 3);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      await silent(async function () { document.execCommand('insertParagraph'); await tick(); });
      T.check('T-REA-1: nor when the user splits it with a line break in an editable element', p.calls.length === 0 && area.childNodes.length === 2, { calls: p.calls, html: area.innerHTML });
    });

    await run('V-REA-1: nodes that are no longer in the root', async function () {
      var EVIL = 'a {{ steal() }} b', results = [];
      async function evaluated(name, change, html) {
        var p = probe(), m = mount(html || '<p>{{v}}</p><i></i>', p.config);
        m.state.v = EVIL;
        await tick();
        await silent(async function () { change(m.$('p'), m); await tick(); });
        results.push([name, p.calls]);
      }
      await evaluated('a copy to measure it', function (p, m) {
        var copy = p.cloneNode(true);
        m.root.appendChild(copy);
        copy.remove();
      });
      await evaluated('a list written again', function (p, m) {
        m.root.appendChild(p.cloneNode(true));
        m.root.innerHTML = '';
      });
      await evaluated('an attribute', function (p, m) {
        m.$('i').title = m.state.v;
        m.$('i').remove();
      });
      await evaluated('taken to another place of the page', function (p, m) {
        var copy = m.root.appendChild(p.cloneNode(true)), other = document.body.appendChild(document.createElement('div'));
        roots.push(other);
        other.appendChild(copy);
      });
      await evaluated('a ShadowRoot inside the root', function (p, m) {
        var shadow = m.$('i').attachShadow ? m.root.appendChild(document.createElement('div')).attachShadow({ mode: 'closed' }) : null;
        shadow.innerHTML = '<b></b>';
        _reactive(shadow, { variables_processor: function (key, expression) { results.push(['shadow', [expression]]); } });
        shadow.firstChild.textContent = m.state.v;
      });
      T.check('V-REA-1: an expression that came in a value of the state is not evaluated in a node that has left the root, nor in a ShadowRoot inside it',
        results.length === 5 && results.every(function (result) { return result[1].length === 0; }), results);
    });

    await run('W-REA-3: nodes that are no longer in the root, with an instance inside another one', async function () {
      var EVIL = 'a {{ steal() }} b', results = [];
      var ways = {
        'a copy to measure it': function (p) { var copy = p.parentNode.appendChild(p.cloneNode(true)); copy.remove(); },
        'a list written again': function (p) { p.parentNode.appendChild(p.cloneNode(true)); p.parentNode.innerHTML = ''; },
        'an attribute': function (p, value) { var other = p.parentNode.querySelector('i'); other.title = value; other.remove(); },
        'a text': function (p, value) { var other = p.parentNode.querySelector('i'); other.firstChild.data = value; other.remove(); },
        'a copy that stays': function (p) { p.parentNode.appendChild(p.cloneNode(true)); }
      };
      for (var way in ways) {
        for (var order of [[true, true], [true, false], [false, true], [false, false]]) {
          var inner_first = order[0], in_component = order[1];
          var outer = probe(), inner = probe(), page, section, state;
          var VIEW = '<p>{{message}}</p><i>-</i>';
          if (inner_first) {
            section = mount('<section>' + VIEW + '</section>', inner.config).root;
            state = _reactive(section.firstChild, inner.config).state();
          }
          page = inner_first ? { root: section, state: _reactive(section, outer.config).state() } : mount('<h1>{{title}}</h1><section></section>', outer.config);
          if (inner_first) { page.state.off(); }
          section = page.root.querySelector('section');
          if (inner_first) { section.innerHTML = VIEW; page.state.on(); }
          else { section.innerHTML = VIEW; state = _reactive(section, inner.config).state(); }
          await tick();
          (in_component ? state : page.state).message = EVIL;
          await tick();
          await silent(async function () { ways[way](section.querySelector('p'), EVIL); await tick(); });
          results.push([way, in_component, outer.calls.concat(inner.calls)]);
        }
      }
      T.check('W-REA-3: nor by the instance of the page, when it came in a value of a component inside its root, nor by that component when it came in one of the page',
        results.length === 20 && results.every(function (result) { return result[2].length === 0; }), results);
    });

    await run('T-REA-1: templates of the page', async function () {
      var p = probe(), m = mount('<p>{{ user.name }}</p><i>{{v}}</i>', p.config);
      m.state.v = '{{ user.name }} {{plain}}';
      await tick();
      m.root.insertAdjacentHTML('beforeend', '<b>{{ user.name }}</b><u>{{ user.age }}</u><s>{{plain}}</s>');
      await tick();
      m.state.plain = 'P';
      m.state.off();
      T.check('Control: an expression that the page already used, a new one and a variable are still compiled',
        same(p.calls, ['user.name', 'user.age']) && same(variables(m.state).filter(function (name) { return !/^_e_/.test(name); }), ['plain', 'v']), { calls: p.calls, variables: variables(m.state) });
      // The library does not take for data the text around the variables
      var ignored = true, config = { variables_preprocessor: function (name) { return ignored && /^t /.test(name) ? null : name; }, variables_processor: function () { return 'T'; } };
      m = mount('<p>{{t hello}} {{a}}</p>', config);
      m.state.a = '{{x}}';
      await tick();
      ignored = false;
      m.root.insertAdjacentHTML('beforeend', '<b>{{t hello}}</b>');
      await tick();
      T.check('Control: an expression that variables_preprocessor ignores is not from the state', variables(m.state).length === 2, variables(m.state));
    });

    await run('T-REA-1: a long value', async function () {
      var m = mount('<p>{{v}}</p>'), start = performance.now();
      m.state.v = new Array(200001).join('{') + ' x }}';
      m.state.v += new Array(20001).join('{{ y z }}');
      await tick();
      var time = performance.now() - start;
      T.check('T-REA-1: a long value full of delimiters does not freeze the page', time < 2000 && m.$('p').textContent.length === m.state.v.length, time);
    });

    // T-REA-2: the text around the variables is not a value of the state

    await run('T-REA-2: delimiters around the variables', async function () {
      var m = mount('<p title="{{no}} {{a}}">{{no}} {{a}}</p>', { variables_preprocessor: function (name) { return name === 'no' ? null : name; } });
      m.state.a = 'A';
      await tick();
      m.$('p').firstChild.data = 'New {{b}}';
      m.$('p').title = 'New {{b}}';
      await tick();
      m.state.b = 'B';
      await tick();
      var first = m.root.innerHTML;
      m = mount('<p title="[[hi]], {{name}}">[[hi]], {{name}}</p>');
      var other = _reactive(m.root, { variables_prefix: '[[', variables_postfix: ']]' }).state();
      other.hi = 'Hello';
      await tick();
      other.off();
      T.check('T-REA-2: a node with delimiters that are not from the state takes another template, also of another instance',
        first === '<p title="New B">New B</p>' && m.root.innerHTML === '<p title="Hello, ">Hello, </p>', [first, m.root.innerHTML]);
    });

    // T-REA-3: a listener of the control itself runs before the one of the library

    await run('T-REA-3: normalized by the control', async function () {
      var m = mount('<input value="{{digits}}"><textarea>{{upper}}</textarea><input type="checkbox" checked="{{never}}">');
      var input = m.$('input'), area = m.$('textarea'), box = m.$('[type=checkbox]');
      input.addEventListener('input', function () { m.state.digits = input.value.replace(/\D/g, ''); });
      area.addEventListener('input', function () { m.state.upper = area.value.toUpperCase(); });
      box.addEventListener('change', function () { m.state.never = false; });
      type(input, '12');
      await tick();
      type(input, '12a');
      type(area, 'ab');
      m.state.never = false;
      box.click();
      await tick();
      var result = [input.value, m.state.digits, area.value, m.state.upper, box.checked, m.state.never];
      T.check('T-REA-3: the value that a listener of the control assigns reaches it, also if the state had it already', same(result, ['12', '12', 'AB', 'AB', false, false]), result);
      type(input, '123');
      m.state.digits = '7';
      await tick();
      T.check('Control: an assignment after the event also reaches it', input.value === '7', input.value);
    });

    // T-REA-4: an incorrect template with others

    await run('T-REA-4: incorrect template added with others', async function () {
      var m = mount('<b>{{x}}</b>');
      var thrown = await errorsDuring(function () {
        m.root.insertAdjacentHTML('beforeend', '<p>{{ok}}</p><div><input value="{{a}} {{b}}" title="{{ok}}"><u>{{ok}}</u></div><p>{{off}}</p><i>{{ok}}</i>');
      });
      m.state.ok = 'OK';
      await tick();
      var result = { text: m.root.textContent, title: m.$('input').title, thrown: thrown.length };
      T.check('T-REA-4: an incorrect template does not leave the others that are added with it without compiling',
        same(result, { text: 'OKOK{{off}}OK', title: 'OK', thrown: 1 }) && /single variable/.test(thrown[0]) && /"off" is a method/.test(thrown[0]), [result, thrown]);
    });

    // T-REA-5: many expressions in the same position

    await run('T-REA-5: many expressions', async function () {
      function time(count) {
        var html = '', start;
        for (var i = 0; i < count; i++) { html += '<i>{{x+' + (100000 + i) + '}}</i>'; }
        start = performance.now();
        var m = mount(html);
        var result = performance.now() - start;
        m.state.off();
        m.root.remove();
        return result;
      }
      time(500);
      var small = time(2000), large = time(16000);
      T.check('T-REA-5: the cost of different expressions in the same position grows with their number, not with its square', large < small * 24 + 150, { small: small, large: large });
    });

    // T-REA-6: what the documentation says about the MutationObserver, the keys and the root

    await run('T-REA-6: namespaced attributes', async function () {
      var m = mount('<svg><a xlink:href="#0" href="#plain"></a></svg>'), a = m.$('a'), XLINK = 'http://www.w3.org/1999/xlink';
      a.setAttributeNS(XLINK, 'xlink:href', '#{{u}}');
      await tick();
      m.state.u = 'one';
      await tick();
      var bound = a.getAttribute('xlink:href');
      a.removeAttributeNS(XLINK, 'href');
      await tick();
      var log = track(m.state);
      a.setAttributeNS(XLINK, 'xlink:href', '#still');
      m.state.u = 'two';
      await tick();
      var result = [bound, a.getAttribute('xlink:href'), a.getAttribute('href'), log.deleted];
      T.check('T-REA-6: an attribute with a namespace gets a template after the start, and its binding ends when it is removed', same(result, ['#one', '#still', '#plain', []]), result);
    });

    await run('T-REA-6: order of the keys', async function () {
      var m = mount('', { variables_processor: function (key) { return key; } });
      m.root.innerHTML = '<p>{{a+1}}</p><p>{{b+1}}</p>';
      await tick();
      m.state.on();
      T.check('T-REA-6: the templates that are added together are registered in the order of the document', m.root.textContent === '_e_0_7_e_0_7_2', m.root.textContent);
    });

    await run('T-REA-6: a ShadowRoot', async function () {
      var host = document.createElement('div');
      document.body.appendChild(host);
      roots.push(host);
      var shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML = '<p title="{{t}}">{{x}}</p><input value="{{x}}"><input type="radio" name="g" checked="{{r1}}"><input type="radio" name="g" checked="{{r2}}">';
      var state = _reactive(shadow).state(), radios = shadow.querySelectorAll('[type=radio]');
      state.x = 'X';
      state.t = 'T';
      state.r1 = true;
      await tick();
      radios[1].click();
      shadow.querySelector('p').insertAdjacentHTML('afterend', '<b>{{x}}</b>');
      await tick();
      type(shadow.querySelector('input'), 'typed');
      await tick();
      var result = [shadow.querySelector('p').textContent, shadow.querySelector('p').title, shadow.querySelector('b').textContent, state.r1, state.r2];
      state.off();
      T.check('T-REA-6: a ShadowRoot is a root: its content, its new nodes and its controls', same(result, ['typed', 'T', 'typed', false, true]), result);
    });

    await run('T-REA-6: options after the value', async function () {
      var m = mount('<select value="{{c}}"></select><select value="{{d}}"><optgroup></optgroup></select>'), select = m.$('select'), other = m.root.lastElementChild;
      m.state.c = 'es';
      m.state.d = 2;
      await tick();
      select.innerHTML = '<option value="fr">F</option><option value="es">E</option>';
      other.firstChild.innerHTML = '<option>1</option><option>2</option>';
      await tick();
      var late = [select.value, other.value];
      // Without an option for the value, the browser chooses
      select.innerHTML = '<option value="it">I</option>';
      await tick();
      T.check('T-REA-6: the options that arrive after the value show the one of the state', same([late, select.value, m.state.c], [['es', '2'], 'it', 'es']), [late, select.value, m.state.c]);
    });

    // U-REA-1: the selection of a <select> whose options change

    // Starts <select value="{{v}}"> with these options and this value of the state, makes each change and waits
    async function selectAfter(options, value, changes, attributes, config) {
      var m = mount('<select ' + (attributes || '') + ' value="{{v}}">' + options + '</select>', config), select = m.$('select');
      m.state.v = value;
      await tick();
      for (var i = 0; i < changes.length; i++) {
        changes[i](select, m.state);
        await tick();
      }
      return [].filter.call(select.options, function (option) { return option.selected; }).map(function (option) { return option.value; }).join();
    }
    function options(list, selected) {
      return list.split(' ').map(function (value) { return '<option' + (value === selected ? ' selected' : '') + '>' + value + '</option>'; }).join('');
    }
    function add(value) {
      return function (select) { select.add(new Option(value)); };
    }

    await run('U-REA-1: selections made by the page', async function () {
      var result = [
        await selectAfter('<option value="">-</option>', '', [function (select) { select.add(new Option('Ana', '7', true, true)); }]),
        await selectAfter(options('a b'), 'a', [function (select) { select.value = 'b'; }, add('c'), function (select) { select.remove(2); }]),
        await selectAfter(options('a b'), 'b', [function (select) { select.value = 'a'; }, add('c')]),
        await selectAfter(options('a'), 'a', [function (select) { select.innerHTML = options('a b', 'b'); }]),
        await selectAfter(options('a b c'), 'b', [function (select) { select.options[0].selected = select.options[2].selected = true; }, add('d')], 'multiple')
      ];
      T.check('U-REA-1: a selection made by the page without an event stays when other options are added or removed', same(result, ['7', 'b', 'a', 'b', 'a,b,c']), result);
    });

    await run('U-REA-1: selections made by the page while a <select> waits', async function () {
      // The first one waits for an option that does not arrive, the second one waited for its own, and the last one never did
      var m = mount('<select value="{{none}}"></select><select value="{{v}}">' + options('a') + '</select><select value="{{v}}">' + options('a b') + '</select>');
      var chosen = [].slice.call(m.root.querySelectorAll('select'), 1), shown = [];
      function note() { shown.push(chosen.map(function (select) { return select.value; }).join()); }
      m.state.none = 'none';
      m.state.v = 'b';
      await tick();
      add('b')(chosen[0]);
      await tick();
      note();
      chosen.forEach(function (select) { select.value = 'a'; });
      await tick();
      chosen.forEach(add('c'));
      await tick();
      note();
      T.check('U-REA-1: a selection made by the page stays too if that <select> had waited for its option, or if another one is waiting', same(shown, ['b,b', 'a,a']), shown);
    });

    await run('U-REA-1, U-REA-8: the option of the state', async function () {
      var result = [
        await selectAfter(options('a b'), 'b', [function (select) { select.innerHTML = options('x b y'); }]),
        await selectAfter(options('a b'), 'b', [function (select) { select.remove(1); }, add('c'), add('b')]),
        await selectAfter('<optgroup></optgroup>' + options('a'), 'b', [function (select) { select.firstChild.innerHTML = options('x b'); }]),
        await selectAfter('', 'pe', [function (select) { select.innerHTML = '<option value="{{id0}}"></option><option value="{{id1}}"></option>'; }, function (select, state) { state.id0 = 'mx'; state.id1 = 'pe'; }]),
        await selectAfter('', 'pe', [function (select) { select.innerHTML = '<option>{{t0}}</option><option>{{t1}}</option>'; }, function (select, state) { state.t0 = 'mx'; }, function (select, state) { state.t1 = 'pe'; }]),
        await selectAfter(options('a b'), 'c', [function (select) { select.value = 'b'; }, add('c')]),
        await selectAfter('<optgroup>' + options('x b') + '</optgroup>', 'b', [function (select) { select.firstChild.remove(); }, function (select) { select.innerHTML = '<optgroup>' + options('x b') + '</optgroup>'; }])
      ];
      T.check('U-REA-1, U-REA-8: the option of the state is chosen when it arrives or is back, unless the page has chosen another one', same(result, ['b', 'b', 'b', 'pe', 'pe', 'b', 'b']), result);

      // The first render of on() writes the <select> before its options, and nothing changes in the page after it
      var OPTIONS = '<select value="{{v}}"><option value="{{x}}">X</option><option value="{{y}}">Y</option></select>', m = mount(OPTIONS);
      Object.assign(m.state, { v: 'b', x: 'a', y: 'b' });
      m.state.off();
      m.root.innerHTML = OPTIONS;
      m.state.on();
      T.check('U-REA-8: also when on() renders the options after their <select>', m.$('select').value === 'b', m.$('select').value);

      m = mount('<select multiple value="{{v}}"><option value="">-</option><option>a</option></select>');
      var empty = [m.$('select').selectedIndex];
      m.state.v = 'a';
      await tick();
      m.$('select').selectedIndex = -1;
      m.state.v = null;
      m.state.v = '';
      await tick();
      empty.push(m.$('select').selectedIndex);
      T.check('V-REA-5: an empty value chooses the option with it, also if none is chosen', same(empty, [0, 0]), empty);

      result = await selectAfter(options('a'), 'secret', [add('b'), add('secret')], '', { sanitizer: function (value) { return value === 'secret' ? 'b' : value; } });
      T.check('U-REA-8: that option is the one that the sanitizer of the page returns', result === 'b', result);

      var time = performance.now();
      result = await selectAfter('', 'n3999', [function (select) { for (var i = 0; i < 4000; i++) { select.appendChild(new Option('n' + i)); } }]);
      time = performance.now() - time;
      T.check('U-REA-1: thousands of options added one by one are looked at once', result === 'n3999' && time < 1000, [result, time]);
    });

    await run('U-REA-8: reset of a form', async function () {
      var m = mount('<form><input value="{{t}}"><textarea>{{a}}</textarea><input type="checkbox" checked="{{c}}"><select value="{{s}}"><option>1</option><option>2</option></select></form>'), form = m.$('form');
      m.state.t = m.state.a = 'start';
      m.state.c = true;
      m.state.s = '2';
      await tick();
      type(form[0], 'typed');
      type(form[1], 'typed');
      form[2].click();
      // As the documentation says
      form.addEventListener('reset', function () {
        setTimeout(function () { [].forEach.call(form.elements, function (control) { control.dispatchEvent(new Event('change', { bubbles: true })); }); });
      });
      form.reset();
      await T.wait(20);
      var shown = [form[0].value, form[1].value, form[2].checked, form[3].value], state = [m.state.t, m.state.a, m.state.c, m.state.s];
      T.check('U-REA-8: after a reset, a "change" event on each control gives the state what they show', same(shown, state) && same(shown, ['start', 'start', true, '1']), [shown, state]);
    });

    // V-REA-2, V-REA-5: the <select> elements that wait for their option

    await run('V-REA-2: an option that asks for a choice', async function () {
      var ASK = '<option value="" disabled selected>Choose</option>', result = [
        await selectAfter('', 'b', [function (select) { select.innerHTML = ASK + options('a b'); }]),
        await selectAfter(ASK + options('a b'), 'b', [function (select) { select.innerHTML = ASK + options('a b c'); }]),
        await selectAfter(ASK, 'b', [add('a'), add('b')]),
        await selectAfter(options('a b'), 'b', [function (select) { select.innerHTML = '<optgroup disabled>' + options('x', 'x') + '</optgroup>' + options('a b'); }])
      ];
      T.check('V-REA-2: a disabled option that the browser shows meanwhile does not take the place of the one of the state', same(result, ['b', 'b', 'b', 'b']), result);
    });

    await run('W-REA-1: a <select> that the user has changed', async function () {
      var results = [];
      // The option at "first" is the one that the user does not choose
      var resets = {
        'form.reset()': function (m) { m.root.reset(); },
        'the page': function (m, first) { m.$('select').selectedIndex = first; }
      };
      var changes = {
        'an option is added': function (select) { select.add(new Option('cusco')); },
        'the text of an option changes': function (select, first) { select.options[first].text = 'another text'; },
        'the chosen option is disabled': function (select, first) { select.options[1 - first].disabled = true; }
      };
      for (var first of [0, 1]) {
        for (var added_later of [false, true]) {
          for (var reset in resets) {
            for (var change in changes) {
              var VIEW = '<select value="{{v}}">' + ['a', 'b'].map(function (name, i) { return '<option value="' + name + '"' + (i === first ? ' selected' : '') + '>' + name + '</option>'; }).join('') + '</select>';
              var m = mount(added_later ? '<i>{{other}}</i>' : VIEW, null, null, 'form');
              if (added_later) { m.root.innerHTML = VIEW; await tick(); }
              // Until now it waits for the option of a variable without a value
              m.$('select').selectedIndex = 1 - first;
              m.$('select').dispatchEvent(new Event('change', { bubbles: true }));
              await tick();
              resets[reset](m, first);
              changes[change](m.$('select'), first);
              await tick();
              results.push([added_later, reset, change, m.$('select').selectedIndex === first, m.state.v === 'ab'.charAt(1 - first)]);
            }
          }
        }
      }
      T.check('W-REA-1: a <select> that the user has changed no longer waits for an option: it keeps what the page shows afterwards',
        results.length === 24 && results.every(function (result) { return result[3] && result[4]; }), results);
    });

    await run('Added later: rendered when a variable changes', async function () {
      var m = mount('<p>{{a}}</p>'), texts = [];
      m.state.a = 'A';
      await tick();
      m.root.insertAdjacentHTML('beforeend', '<i>{{a}}</i><b>{{n}}</b>');
      await tick();
      texts.push(m.$('i').textContent, m.$('b').textContent);
      m.state.a = 'A';
      m.state.n = '';
      await tick();
      texts.push(m.$('i').textContent, m.$('b').textContent);
      m.state.a = 'B';
      m.state.n = undefined;
      await tick();
      texts.push(m.$('i').textContent, m.$('b').textContent);
      T.check('Control: a template added later is not rendered until its variable changes, and a new one starts as an empty text',
        same(texts, ['{{a}}', '{{n}}', '{{a}}', '{{n}}', 'B', '']), texts);
    });

    await run('V-REA-2: a <select> added later', async function () {
      var m = mount('<p>{{v}}</p><div></div>'), result = [];
      m.state.v = 'b';
      await tick();
      m.$('div').innerHTML = '<select value="{{v}}"></select>';
      await tick();
      m.$('select').innerHTML = options('a b');
      await tick();
      result.push(m.$('select').value);
      // The user chooses, and its options are written again
      m.$('select').value = 'a';
      m.$('select').dispatchEvent(new Event('change', { bubbles: true }));
      await tick();
      m.$('select').innerHTML = options('c a');
      await tick();
      result.push(m.$('select').value, m.state.v);
      T.check('V-REA-2: a <select> added after the start shows the option of the state when it arrives', same(result, ['b', 'a', 'a']), result);
    });

    await run('V-REA-5: changes that are not of its options', async function () {
      var calls = 0, reads = 0, config = { sanitizer: function (value) { calls++; return value; } };
      var m = mount('<input value="{{q}}"><b title="{{t}}">{{q}}</b><select value="{{v}}">' + options('a b') + '</select>', config), select = m.$('select');
      await tick();
      Object.defineProperty(select, 'options', { get: function () { reads++; return Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'options').get.call(select); } });
      calls = 0;
      for (var i = 0; i < 5; i++) {
        type(m.$('input'), 'typed ' + i);
        m.$('b').className = select.className = 'c' + i;
        await tick();
      }
      T.check('V-REA-5: a <select> without the option of the state is not looked at in the changes of anything else', reads === 0 && calls === 0, { reads: reads, sanitizer: calls });

      delete select.options;
      m.state.v = 'c';
      m.state.v2 = 'x';
      await tick();
      calls = 0;
      select.add(new Option('c'));
      await tick();
      T.check('Control: it is when its options change', select.value === 'c' && calls === 1, [select.value, calls]);

      // Its option is rendered after it, and other code reads the page in the next microtask
      m = mount('<select value="{{v}}"><option value="{{x}}">X</option><option value="{{y}}">Y</option></select>');
      Object.assign(m.state, { v: 'b', x: 'a', y: 'b' });
      await Promise.resolve();
      T.check('V-REA-5: an option rendered in the same change as its <select> is chosen at once', m.$('select').value === 'b', m.$('select').value);
    });

    await run('V-REA-5: a sanitizer that fails', async function () {
      var fails = false, m = mount('<i>{{w}}</i><select value="{{v}}"></select><select value="{{v}}"></select>', { sanitizer: function (value) { if (fails) { throw new Error('no'); } return value; } }), selects = m.root.querySelectorAll('select');
      var log = track(m.state);
      m.state.v = 'b';
      await tick();
      var thrown = await errorsDuring(function () {
        fails = true;
        selects[0].innerHTML = selects[1].innerHTML = options('a b');
      });
      fails = false;
      // The render finds this node out of the page before the observer does
      m.state.w = 'x';
      m.$('i').remove();
      await tick();
      T.check('V-REA-5: a sanitizer that fails with a <select> does not stop the others nor the events',
        thrown.length === 1 && thrown[0].split('no').length === 3 && same(log.deleted, ['w']), [thrown, log.deleted]);
    });

    // U-REA-2: nothing to read in an element without a "value"

    await run('U-REA-2: an element without the "value" property', async function () {
      var m = mount('<div contenteditable value="{{total}}">x</div><p>{{total}}</p>');
      m.state.total = '3';
      await tick();
      m.$('div').dispatchEvent(new Event('input', { bubbles: true }));
      await tick();
      T.check('U-REA-2: an "input" event of an element without the "value" property does not change the variable', m.state.total === '3' && m.$('p').textContent === '3', [String(m.state.total), m.$('p').textContent]);
    });

    // U-REA-4: two instances that compile the same node

    await run('U-REA-4: two instances', async function () {
      var page = mount('<header>{{name}}</header><main></main>'), main = page.$('main');
      page.state.name = 'page';
      await tick();
      main.innerHTML = '<input value="{{name}}"><button disabled="{{busy}}"></button>';
      await tick();
      var inner = _reactive(main).state();
      await tick();
      type(page.$('input'), 'typed');
      await tick();
      var result = [page.state.name, inner.name, page.$('header').textContent];
      page.state.name = 'again';
      page.state.busy = true;
      await tick();
      result.push(page.$('input').value, page.$('button').disabled);
      T.check('U-REA-4: a control added inside the roots of two instances is bound only to the one that writes it', same(result, ['page', 'typed', 'page', 'typed', false]), result);

      // The view of the same root is written again, and the first instance is still on
      var root = mount('<input value="{{q}}">').root;
      root.innerHTML = '<input value="{{q}}">';
      await tick();
      var first = _reactive(root).state();
      root.innerHTML = '<input value="{{q}}">';
      await tick();
      var second = _reactive(root).state();
      second.q = 'second';
      await tick();
      first.q = 'late';
      await tick();
      T.check('U-REA-4: nor does an instance write in the view of the one that came after it in the same root', root.firstChild.value === 'second' && second.q === 'second', [root.firstChild.value, second.q]);

      var m = mount('<a href="/{{section}}/[[id]]"></a>'), ids = _reactive(m.root, { variables_prefix: '[[', variables_postfix: ']]' }).state();
      m.state.section = 'a';
      await tick();
      ids.id = 7;
      await tick();
      m.state.section = 'b';
      await tick();
      T.check('U-REA-4: with two delimiters in an attribute, the template of the other instance is not shown again', m.$('a').getAttribute('href').indexOf('[[') === -1, m.$('a').getAttribute('href'));
    });

    await run('V-REA-3: the attributes of a component inside the root of the page', async function () {
      var page = mount('<h1>{{title}}</h1><section></section>'), section = page.$('section'), inner = _reactive(section).state(), result = [];
      function shown() { return [page.$('input').value, page.$('p').title, page.$('p').className, page.$('button').disabled, page.$('p').textContent]; }
      page.state.title = 'x';
      await tick();
      section.innerHTML = '<input value="{{name}}"><p title="{{name}}" class="p {{name}}">{{name}}</p><button disabled="{{name}}"></button>';
      await tick();
      // The event reaches the two instances, and the two give the variable the same value
      type(page.$('input'), 'Ana');
      await tick();
      result.push(shown());
      inner.name = '';
      await tick();
      result.push(shown());
      T.check('V-REA-3: the attributes of a component stay bound to it after an event of its controls', same(result, [['Ana', 'Ana', 'p Ana', true, 'Ana'], ['', '', 'p ', false, '']]), result);
    });

    await run('W-REA-2: the same value given to a component and to the page', async function () {
      var results = [];
      for (var page_first of [true, false]) {
        var page = mount('<h1>{{title}}</h1><section></section>'), section = page.$('section'), inner = _reactive(section).state();
        page.state.title = 'x';
        await tick();
        section.innerHTML = '<input value="{{n}}"><p title="{{n}}">{{n}}</p><button disabled="{{n}}"></button>';
        await tick();
        for (var state of page_first ? [page.state, inner] : [inner, page.state]) { state.n = 'Ana'; }
        await tick();
        inner.n = '';
        await tick();
        results.push([page.$('input').value, page.$('p').title, page.$('p').textContent, page.$('button').disabled]);
        type(page.$('input'), 'Eva');
        await tick();
        results.push([inner.n, page.$('p').title, page.$('p').textContent, page.$('button').disabled]);
      }
      T.check('W-REA-2: a component stays bound to its attributes when it and the page are given the same value at once, in any order',
        same(results, [['', '', '', false], ['Eva', 'Eva', 'Eva', true], ['', '', '', false], ['Eva', 'Eva', 'Eva', true]]), results);
    });

    await run('X-REA-1: the page writes again the value that it shares with a component', async function () {
      var results = [];
      for (var page_first of [true, false]) {
        var page = mount('<h1>{{title}}</h1><section></section>'), inner = _reactive(page.$('section')).state();
        page.$('section').innerHTML = '<input value="{{n}}"><p title="{{n}}"></p><button disabled="{{busy}}"></button>';
        await tick();
        for (var state of page_first ? [page.state, inner] : [inner, page.state]) { state.n = state.busy = 1; }
        await tick();
        // Other values that are written in the same way, and then all of them again
        page.state.n = '1';
        page.state.busy = 2;
        await tick();
        page.state.stop();
        page.state.on();
        await tick();
        inner.n = 'Eva';
        inner.busy = 0;
        await tick();
        results.push([page.$('input').value, page.$('p').title, page.$('button').disabled]);
        type(page.$('input'), 'Luis');
        await tick();
        results.push([inner.n, page.$('p').title, page.state.n]);
      }
      T.check('X-REA-1: a component stays bound to its attributes when the page writes in them the value that both have',
        same(results, [['Eva', 'Eva', false], ['Luis', 'Luis', '1'], ['Eva', 'Eva', false], ['Luis', 'Luis', '1']]), results);
    });

    await run('X-REA-1: what the user has changed in a control that both share', async function () {
      async function shared() {
        var page = mount('<h1>{{title}}</h1><section></section>'), inner = _reactive(page.$('section')).state(), records = 0;
        page.$('section').innerHTML = '<input value="{{n}}"><input type="checkbox" checked="{{busy}}"><p title="{{n}}"></p>';
        await tick();
        new MutationObserver(function (list) { records += list.length; }).observe(page.$('p'), { attributes: true });
        page.state.n = inner.n = 'a';
        page.state.busy = inner.busy = false;
        await tick();
        // This is not in the attributes of the controls
        type(page.$('input'), 'b');
        page.$('[type=checkbox]').click();
        await tick();
        return { page: page.state, inner: inner, read: function () { return [page.$('input').value, page.$('[type=checkbox]').checked, page.$('p').title, records]; } };
      }
      async function again(state) {
        state.stop();
        state.on();
        await tick();
      }
      var one = await shared(), two = await shared();
      // The page writes the same value; then the component, another one
      await again(one.page);
      one.inner.n = 'c';
      one.inner.busy = false;
      // The component writes the value that the attributes had; then the page, its own
      two.inner.n = 'a';
      two.inner.busy = false;
      await tick();
      await again(two.page);
      var results = [one.read(), two.read()];
      // The last number: how many times the attribute was written (a value that both get at once, one time)
      T.check('X-REA-1: after the user changes a control, it still belongs to both until one of them writes another value',
        same(results, [['c', false, 'c', 4], ['a', false, 'a', 3]]), results);
    });

    await run('X-REA-1: radio buttons after a reset', async function () {
      var results = [];
      for (var is_shared of [false, true]) {
        var page = mount('<form></form>'), state = is_shared ? _reactive(page.$('form')).state() : page.state;
        page.$('form').innerHTML = '<input type="radio" name="g" checked="{{a}}"><input type="radio" name="g" checked="{{b}}">';
        await tick();
        page.state.a = page.state.b = state.a = state.b = false;
        await tick();
        page.root.querySelectorAll('input')[1].click();
        await tick();
        page.$('form').reset();
        state.a = true;
        state.b = false;
        await tick();
        results.push([].map.call(page.root.querySelectorAll('input'), function (radio) { return [radio.checked, radio.hasAttribute('checked')]; }));
      }
      T.check('X-REA-1: after a reset, the state still checks one radio button and unchecks the one that the user had chosen, also with nested roots',
        same(results, [[[true, true], [false, false]], [[true, true], [false, false]]]), results);
    });

    await run('X-REA-2: options that change their value', async function () {
      var VALUES = '<select value="{{v}}"><option value="{{a}}">1</option><option value="{{b}}">2</option><option>z</option></select>', TEXTS = '<select value="{{v}}"><option>{{a}}</option><option>{{b}}</option></select>';
      async function shown(html, changes) {
        var m = mount(html), select = m.$('select'), result = [];
        for (var change of [{ a: 'x', b: 'y' }].concat(changes)) {
          if (typeof change === 'function') { change(select); }
          else { Object.assign(m.state, change); }
          await tick();
          result.push(select.value);
        }
        return result.slice(1).join() + ' ' + (select.selectedIndex + 1);
      }
      var results = [
        // Another option takes the value later, or at the same time
        await shown(VALUES, [{ v: 'x' }, { a: 'w' }, { b: 'x' }]),
        await shown(VALUES, [{ v: 'y' }, { b: 'w' }, { a: 'y' }]),
        await shown(VALUES, [{ v: 'x' }, { a: 'y', b: 'x' }]),
        await shown(VALUES, [{ v: 'y' }, { a: 'y', b: 'x' }]),
        await shown(TEXTS, [{ v: 'y' }, { a: 'y', b: 'x' }]),
        // The state changes with them, before and after
        await shown(VALUES, [{ v: 'y' }, { v: 'x', a: 'y', b: 'x' }]),
        await shown(VALUES, [{ v: 'y' }, { a: 'y', b: 'x', v: 'x' }]),
        // The page had chosen another one
        await shown(VALUES, [{ v: 'x' }, function (select) { select.value = 'y'; }, { b: 'w' }, { a: 'q' }]),
        // It had chosen the first one, as the browser does when the option of the state is not there
        await shown(VALUES, [{ v: 'y' }, function (select) { select.value = 'x'; }, { b: 'w' }, { a: 'q' }, { b: 'y' }]),
        // Two options with the same value, and the user has chosen the second one
        await shown('<select value="{{v}}"><option>{{a}}</option><option>z</option><option>{{a}}</option></select>',
          [{ v: 'z' }, { a: 'z' }, function (select) { select.selectedIndex = 2; select.dispatchEvent(new Event('change', { bubbles: true })); }, { a: 'q' }]),
        // The values of the options arrive one by one, and the state has none: the browser shows the first one
        await shown('<select value="{{v}}"><option value="{{c}}">1</option><option value="{{d}}">2</option></select>', [{ c: 'x' }, { d: 'y' }])
      ];
      T.check('X-REA-2: a <select> shows the option that has the value of the state, although the options change their values, unless the page has chosen another one',
        same(results, ['x,w,x 2', 'y,w,y 1', 'x,x 2', 'y,y 1', 'y,y 1', 'y,x 2', 'y,x 2', 'x,y,w,w 2', 'y,x,x,q,y 2', 'z,z,z,z 2', 'x,x 1']), results);
    });

    // U-REA-3, U-REA-5: what an instance knows about the texts of the state

    await run('U-REA-5: the templates of a view that is created again', async function () {
      var VIEW = '<p>{{ user.name }}</p><input value="{{note}}">', results = [];
      for (var i = 0; i < 3; i++) {
        var p = probe(), m = mount(VIEW, p.config), root = m.root;
        type(m.$('input'), 'It says: {{ user.name }} {{ steal() }}');
        await tick();
        // 0: the same root after off(), 1: the same root, 2: another root
        if (i === 0) { m.state.off(); }
        if (i < 2) {
          root.innerHTML = VIEW;
          await tick();
          _reactive(root, p.config);
        }
        else { root = mount(VIEW, p.config).root; }
        await tick();
        results.push([root.querySelector('p').textContent, p.calls.indexOf('steal()')]);
      }
      T.check('U-REA-5: a text that the user typed does not disable an expression of the page in the views created later', same(results, [['EVALUATED', -1], ['EVALUATED', -1], ['EVALUATED', -1]]), results);
    });

    await run('U-REA-5: an instance that has ended', async function () {
      var results = [];
      for (var starts of [true, false]) {
        var p = probe(), root = document.createElement('div'), error = console.error;
        root.innerHTML = '<p title="{{ user.name }}"></p>';
        document.body.appendChild(root);
        roots.push(root);
        if (starts) { _reactive(root, p.config).state().off(); }
        else {
          // One that could not start
          console.error = function () {};
          try { _reactive(root, Object.assign({ sanitizer: function () { throw new Error('refused'); } }, p.config)); }
          finally { console.error = error; }
        }
        root.innerHTML = '<p>{{v}}</p>';
        _reactive(root, p.config).state().v = 'x {{ user.name }}';
        await tick();
        var used = p.calls.splice(0).length > 0;
        await silent(async function () {
          root.appendChild(root.firstChild.cloneNode(true));
          await tick();
        });
        results.push([used, p.calls.length, root.lastChild.textContent]);
      }
      T.check('U-REA-5: an expression that only an instance that has ended used, or one that could not start, is data for the next one',
        same(results, [[true, 0, 'x {{ user.name }}'], [true, 0, 'x {{ user.name }}']]), results);
    });

    await run('U-REA-5: nested instances', async function () {
      var p = probe(), page = mount('<header>{{h}}</header><main></main>', p.config), main = page.$('main');
      main.innerHTML = '<form><input name="parentNode"><p>{{m}}</p></form>';
      var inner = _reactive(main).state();
      inner.m = 'x {{ steal() }} y';
      await tick();
      await silent(async function () {
        main.firstChild.appendChild(page.$('p').cloneNode(true));
        page.$('p').firstChild.splitText(1);
        main.firstChild.insertAdjacentHTML('beforeend', '<b>{{ user.name }}</b>');
        await tick();
      });
      T.check('U-REA-5: an instance does not evaluate what came from the state of another one inside its root', same(p.calls, ['user.name']), p.calls);
    });

    await run('U-REA-3: memory', async function () {
      // The size of the largest collection that the library fills
      var largest = 0, set = Map.prototype.set, addTo = Set.prototype.add;
      function measure(method) {
        return function () {
          method.apply(this, arguments);
          largest = Math.max(largest, this.size);
          return this;
        };
      }
      Map.prototype.set = measure(set);
      Set.prototype.add = measure(addTo);
      try {
        var m = mount('<pre>[[v]]</pre>', { variables_prefix: '[[', variables_postfix: ']]' });
        for (var i = 0; i < 200; i++) {
          m.state.v = '[[' + i + ', 1], [2, 3]]';
          await Promise.resolve();
        }
        await tick();
      }
      finally {
        Map.prototype.set = set;
        Set.prototype.add = addTo;
      }
      T.check('U-REA-3: what is kept does not grow with the number of values with the delimiters that a variable has had', largest > 0 && largest < 10 && m.root.textContent === '[[199, 1], [2, 3]]', [largest, m.root.textContent]);
    });

    // Of a list of WeakRef, how many still have their object. The browser can keep one for a moment (for example, while
    // it optimizes a function that uses it), so it waits for them, for 5 seconds at most.
    async function inMemory(refs) {
      for (var tries = 0; ; tries++) {
        await T.wait(tries < 5 ? 10 : 50);
        window.gc();
        var left = refs.filter(function (ref) { return ref.deref(); }).length;
        if (!left || tries === 100) { return left; }
      }
    }

    await run('V-REA-4: memory after off()', async function () {
      // Only in Chrome and Edge (see run.js)
      if (!window.gc) { return; }

      // Each view stays in the page, as a message that is shown once
      async function ended(html) {
        var m = mount(html), rows = [{}];
        m.state.rows = rows;
        m.state.v = 'shown';
        await tick();
        m.state.off();
        return new WeakRef(rows);
      }
      var kept = [];
      for (var html of ['<p>{{v}}</p>', '<p class="{{v}}"></p>', '<button disabled="{{v}}"></button>', '<output value="{{v}}"></output>', '<select value="{{v}}"></select>']) { kept.push(await ended(html)); }
      var left = await inMemory(kept);
      T.check('V-REA-4: the nodes that stay in the page after off() do not keep the state in memory', left === 0, left);

      // A <select> that leaves the page while it waits for its option, with the instance still on
      var page = mount('<main></main>');
      page.state.v = 'none';
      async function shown() {
        page.$('main').innerHTML = '<select value="{{v}}"><option>a</option></select>';
        await tick();
        var select = new WeakRef(page.$('select'));
        page.$('main').textContent = '';
        await tick();
        return select;
      }
      left = await inMemory([await shown()]);
      T.check('V-REA-4: nor does the instance keep a <select> that was waiting for its option when it left the page', left === 0, left);
    });

    // U-REA-9: attributes that their name does not give

    await run('U-REA-9: attributes', async function () {
      var XLINK = 'http://www.w3.org/1999/xlink', get_names = Element.prototype.getAttributeNames, results = [];
      try {
        for (var i = 0; i < 2; i++) {
          // The second time, as in a browser without getAttributeNames()
          if (i === 1) { delete Element.prototype.getAttributeNames; }
          var m = mount('<svg><a href="#plain"></a></svg><p></p><b title="{{u}}"></b>', null, function (root) {
            root.querySelector('a').setAttributeNS(XLINK, 'href', '#{{u}}');
            root.querySelector('p').setAttributeNS(null, 'Upper', '{{u}}');
          });
          m.state.u = 'one';
          await tick();
          results.push([m.$('a').getAttributeNS(XLINK, 'href'), m.$('a').getAttributeNS(null, 'href'), m.$('p').getAttributeNS(null, 'Upper'), m.$('b').title]);
        }
      }
      finally { Element.prototype.getAttributeNames = get_names; }
      T.check('U-REA-9: attributes with the same name in two namespaces, or with upper case letters, are compiled', same(results, [['#one', '#plain', 'one', 'one'], ['#one', '#plain', 'one', 'one']]), results);
    });

    // T-REA-7: documented rules, one check for each

    await run('T-REA-7: text around the variable of a "value"', async function () {
      function shown(html) {
        var m = mount(html), control = m.root.firstChild;
        m.state.x = 'v';
        return tick().then(function () {
          var value = control.getAttribute('value');
          type(control, 'typed');
          return [value, m.state.x, m.warnings.length].join('|');
        });
      }
      var fixed = [], edited = [], around = [];
      for (var kind of ['hidden', 'submit', 'button', 'reset', 'image', 'checkbox', 'radio']) { fixed.push(await shown('<input type="' + kind + '" value=" {{x}} ">')); }
      fixed.push(await shown('<button value=" {{x}} "></button>'));
      for (kind of ['text', 'search', 'password', 'email']) { edited.push(await shown('<input type="' + kind + '" value=" {{x}} ">')); }
      for (var text of ['a {{x}}', '{{x}} b', '{{x}}{{x}}']) { around.push(await shown('<input value="' + text + '">')); }
      T.check('T-REA-7: the spaces around the variable stay in the controls that the user does not edit, with no warning', fixed.length === 8 && fixed.every(function (result) { return result === ' v |v|0'; }), fixed);
      T.check('T-REA-7: they are dropped in the ones that the user edits, which write in the state', edited.every(function (result) { return result === 'v|typed|0'; }), edited);
      T.check('T-REA-7: with text before or after the variable, or with the variable twice, what is typed does not reach the state', same(around, ['a v|v|1', 'v b|v|1', 'vv|v|1']), around);
    });

    await run('T-REA-7: values of the attributes', async function () {
      var values = ['false', '', 0, null, undefined, false, 'no', true, 1], shown = [];
      var m = mount('<button disabled="{{b}}"></button>');
      for (var value of values) {
        m.state.b = value;
        await tick();
        shown.push(m.$('button').disabled && m.$('button').hasAttribute('disabled') ? 1 : 0);
      }
      T.check('T-REA-7: a boolean attribute is not there with a false value nor with the text "false"', same(shown, [0, 0, 0, 0, 0, 0, 1, 1, 1]), shown);

      m = mount('<ol><li value="{{n}}"></li></ol><meter value="{{n}}"></meter><progress value="{{n}}"></progress>');
      m.state.n = '07.0';
      await tick();
      shown = ['li', 'meter', 'progress'].map(function (tag) { return m.$(tag).getAttribute('value'); });
      T.check('T-REA-7: the elements with a numeric "value" keep the text of the state in the attribute', same(shown, ['07.0', '07.0', '07.0']), shown);

      m = mount('<ol><li>{{n}}</li></ol><button>{{n}}</button><output>{{n}}</output>');
      m.state.n = '7';
      await tick();
      shown = [m.$('li').hasAttribute('value'), m.$('button').hasAttribute('value'), m.$('output').defaultValue];
      T.check('T-REA-7: the text of an element does not change its "value"', same(shown, [false, false, '7']), shown);

      m = mount('<output value="{{n}}">o</output>');
      m.state.n = 'a {{other}}';
      await tick();
      await tick();
      shown = [m.$('output').textContent, variables(m.state)];
      T.check('T-REA-7: nor is a variable compiled in the text that <output> shows for its value', same(shown, ['a {{other}}', ['n']]), shown);
    });

    await run('T-REA-7: the option "sanitizer"', async function () {
      async function written(config) {
        var m = mount('<a href="{{u}}">a</a>', config);
        m.state.u = 'javascript:void(0)';
        await tick();
        return m.$('a').getAttribute('href');
      }
      var result = [
        await written({ sanitizer: false }),
        await written({ sanitizer: function () {} }),
        await written({ sanitizer: function () { return null; } }),
        await written({ sanitizer: function () { return 7; } })
      ];
      T.check('T-REA-7: false turns the sanitizer off, and undefined or null from it is an empty text', same(result, ['javascript:void(0)', '', '', '7']), result);
    });

    await run('T-REA-7: attributes with a namespace', async function () {
      var XLINK = 'http://www.w3.org/1999/xlink', m = mount('<svg><a title="{{t}}"></a><a></a></svg>', null, function (root) {
        root.querySelector('a').setAttributeNS(XLINK, 'xlink:title', '{{x}}');
        root.querySelectorAll('a')[1].setAttributeNS(XLINK, 'xlink:title', 'plain');
      });
      var links = m.root.querySelectorAll('a');
      m.state.t = m.state.x = 'one';
      var thrown = await errorsDuring(function () {
        links[0].removeAttributeNS(XLINK, 'title');
        links[1].removeAttributeNS(XLINK, 'title');
      });
      m.state.t = 'two';
      await tick();
      T.check('T-REA-7: removing "xlink:title" does not end the binding of "title", and is not an error without a binding', links[0].getAttribute('title') === 'two' && thrown.length === 0, [links[0].outerHTML, thrown]);
    });

    await run('T-REA-7: a <select> and its other changes', async function () {
      var result = [
        // It waits for its option while another one, which the browser shows, and another attribute change
        await selectAfter(options('a'), 'b', [add('c'), function (select, state) { state.c = 'other'; }, add('b')], 'class="{{c}}"'),
        // Another option leaves
        await selectAfter(options('a b c'), 'b', [function (select) { select.value = 'a'; }, function (select) { select.remove(2); }])
      ];
      T.check('T-REA-7: a <select> still waits after a change of another attribute, and keeps the choice of the page when another option leaves', same(result, ['b', 'a']), result);
    });

    await run('T-REA-7: a callback that throws while a node is added', async function () {
      var m = mount('<p>{{a}}</p>'), node = document.createElement('b');
      m.state.event('createdVariable', function (name) { throw new Error('boom ' + name); });
      node.textContent = '{{x}}-{{y}}';
      var thrown = await errorsDuring(function () { m.root.appendChild(node); });
      m.state.x = 1;
      m.state.y = 2;
      await tick();
      T.check('T-REA-7: its error is thrown, and the node keeps all its variables', node.textContent === '1-2' && thrown.length === 1 && /boom x/.test(thrown[0]) && /boom y/.test(thrown[0]), [node.textContent, thrown]);
    });

    await run('T-REA-7: expressions in a ShadowRoot', async function () {
      var host = document.body.appendChild(document.createElement('div')), shadow = host.attachShadow({ mode: 'open' });
      roots.push(host);
      shadow.innerHTML = '<p>{{ 1 + 1 }}</p>';
      var p = probe(), state = _reactive(shadow, p.config).state();
      shadow.appendChild(document.createElement('b')).textContent = '{{ 2 + 2 }}';
      await tick();
      state.off();
      T.check('T-REA-7: the expressions of a ShadowRoot are evaluated', same(p.calls, ['1 + 1', '2 + 2']), p.calls);
    });

    await run('T-REA-7: two instances with the same root', async function () {
      var p = probe(), m = mount('<p>{{v}}</p><i></i>', p.config), other = _reactive(m.root, { variables_prefix: '[[', variables_postfix: ']]' }).state();
      other.off();
      m.state.v = 'a {{ 1 + 1 }}';
      await tick();
      m.$('i').textContent = m.$('p').textContent;
      await tick();
      T.check('T-REA-7: when one of them ends, the other one still does not evaluate what came from its state', same([m.$('i').textContent, p.calls], ['a {{ 1 + 1 }}', []]), [m.$('i').textContent, p.calls]);
    });

    // Y-REA-1: Handlers runs its handlers in <html> in the capture phase, before the event reaches the root
    await run('Y-REA-1: normalized by a listener of an ancestor, in the capture phase', async function () {
      var m = mount('<input value="{{digits}}"><input type="checkbox" checked="{{ok}}"><select value="{{s}}"><option>a</option><option>b</option></select>');
      var input = m.$('input'), check = m.$('[type=checkbox]'), select = m.$('select'), shown = [];
      function normalize(event) {
        if (event.target === input) { m.state.digits = input.value.replace(/\D/g, ''); }
        else if (event.target === check) { m.state.ok = false; }
        else if (event.target === select && select.value === 'b') { m.state.s = 'a'; }
      }
      m.state.s = 'a';
      await tick();
      ['input', 'change'].forEach(function (type) { document.documentElement.addEventListener(type, normalize, true); });
      try {
        for (var value of ['12', '12a', 'x3']) {
          input.value = value;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await tick();
          shown.push(input.value + ' ' + m.state.digits);
        }
        for (var i = 0; i < 2; i++) { check.click(); await tick(); shown.push(check.checked + ' ' + m.state.ok); }
        select.value = 'b';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await tick();
        shown.push(select.value + ' ' + m.state.s);
      }
      finally { ['input', 'change'].forEach(function (type) { document.documentElement.removeEventListener(type, normalize, true); }); }
      T.check('Y-REA-1: its value is kept, also when the variable already had it', same(shown, ['12 12', '12 12', '3 3', 'false false', 'false false', 'a a']), shown);
    });

    await run('Y-REA-1: events that the listener of the window does not see', async function () {
      var shown = [];
      function normalize(state, input) { state.v = input.value.trim().toUpperCase(); }
      async function type(input, value, name, window_of_it) {
        input.value = value;
        input.dispatchEvent(new (window_of_it || window).Event(name, { bubbles: true, composed: name === 'input' }));
        await tick();
        return input.value;
      }

      // A document that is written again loses the listeners of its window
      var frame = document.body.appendChild(document.createElement('iframe'));
      roots.push(frame);
      for (var i = 0; i < 2; i++) {
        var page = frame.contentDocument;
        page.open();
        page.write('<body><div><input value="{{v}}"></div></body>');
        page.close();
        var input = page.querySelector('input'), state = _reactive(page.querySelector('div')).state();
        input.addEventListener('input', normalize.bind(null, state, input));
        shown.push(await type(input, ' ab ', 'input', frame.contentWindow), await type(input, ' ab ', 'input', frame.contentWindow));
      }

      // Nested roots in a ShadowRoot, which a "change" does not leave: each one counts from where the event reached it
      var host = document.body.appendChild(document.createElement('div')), shadow = host.attachShadow({ mode: 'open' });
      roots.push(host);
      shadow.innerHTML = '<section><div><input value="{{v}}"></div></section>';
      var outer = _reactive(shadow).state(), nested = shadow.querySelector('input');
      _reactive(shadow.querySelector('div'), { variables_prefix: '[[', variables_postfix: ']]' });
      shadow.querySelector('section').addEventListener('change', normalize.bind(null, outer, nested), true);
      shown.push(await type(nested, ' ab ', 'change'), await type(nested, ' ab ', 'change'));

      // The first instance is made while the event is on its way
      var lazy = mount('<input>'), field = lazy.$('input');
      lazy.state.off();
      document.addEventListener('input', function () {
        field.setAttribute('value', '{{v}}');
        lazy.state = _reactive(lazy.root).state();
        field.value = ' ab ';
      }, { capture: true, once: true });
      field.addEventListener('input', function () { normalize(lazy.state, field); });
      shown.push(await type(field, ' ab ', 'input'));
      T.check('Y-REA-1: the value of another listener is kept there too', shown.length === 7 && shown.every(function (value) { return value === 'AB'; }), shown);

      // What is assigned while it is made is not an answer to what the user types
      var late = mount('<input>'), typed = late.$('input');
      late.state.off();
      document.addEventListener('input', function () {
        typed.setAttribute('value', '{{v}}');
        late.state = _reactive(late.root).state();
        late.state.v = 'initial';
        typed.value = 'a';
      }, { capture: true, once: true });
      T.check('Control: an instance made during an event takes what the user has typed', await type(typed, 'a', 'input') === 'a' && late.state.v === 'a', [typed.value, late.state.v]);
    });

    // Y-REA-2: a page that adds its data and then puts "Choose…" in front
    await run('Y-REA-2: options added before the one that the browser shows', async function () {
      function option(value) { return new Option('Option ' + value, value); }
      async function filled(fill, start) {
        var m = mount('<select value="{{v}}">' + (start || '') + '</select>'), select = m.$('select');
        m.state.v = '2';
        await tick();
        fill(select);
        await tick();
        return select.value + ' ' + m.state.v;
      }
      function data(select) { [1, 2, 3].forEach(function (value) { select.append(option(value)); }); }
      var shown = [
        await filled(function (select) { data(select); select.prepend(option('')); }),
        await filled(function (select) { select.replaceChildren(); data(select); select.prepend(option('')); }, options('9 2')),
        await filled(function (select) { [3, 2, 1].forEach(function (value) { select.insertBefore(option(value), select.firstChild); }); }),
        await filled(function (select) { var group = document.createElement('optgroup'); data(group); select.prepend(group); }, options('9'))
      ];
      T.check('Y-REA-2: the <select> shows the option of the state', same(shown, ['2 2', '2 2', '2 2', '2 2']), shown);
      // The page chooses one that is not the first one
      shown = [await filled(function (select) { data(select); select.value = '3'; select.prepend(option('')); }), await filled(function (select) { select.append(option(5), option(6)); select.value = '6'; select.append(option(2)); })];
      T.check('Control: an option chosen by the page stays', same(shown, ['3 2', '6 2']), shown);

      // The page chooses one, and then replaces or moves the ones before it. "x" is the one of the state
      async function kept(change, attributes, start) {
        var m = mount('<select ' + (attributes || '') + ' value="{{v}}">' + (start || options('a b c')) + '</select>'), select = m.$('select');
        m.state.v = 'x';
        await tick();
        select.value = 'b';
        await tick();
        change(select);
        await tick();
        select.append(option('x'));
        await tick();
        return select.value;
      }
      function replace(select) { select.options[0].replaceWith(option('new')); }
      shown = [
        await kept(replace),
        await kept(function (select) { replace(select); select.append(option('x')); }),
        await kept(function (select) { select.insertBefore(select.options[0], select.options[1]); }),
        await kept(function (select) { select.prepend(select.options[1]); select.prepend(select.options[1]); select.append(option('x')); }),
        await kept(function (select) { select.append(document.createElement('optgroup')); select.lastChild.append(select.options[0]); select.prepend(select.lastChild); }),
        await kept(replace, 'size="3"')
      ];
      T.check('Control: also when the ones before it are replaced or moved', same(shown, ['b', 'b', 'b', 'b', 'b', 'b']), shown);
      shown = [
        await filled(function (select) { select.append(new Option('b', 'b', true, true)); select.prepend(option('')); select.append(option(2)); }),
        await filled(function (select) { select.size = 3; select.append(option('b')); select.value = 'b'; select.prepend(option('')); select.append(option(2)); })
      ];
      T.check('Control: and a new one with "selected", or in a list that shows several', same(shown, ['b 2', 'b 2']), shown);
    });

    await run('Y-REA-3: another template in a node whose variable was just assigned', async function () {
      var shown = [];
      for (var order of ['before', 'after', 'never']) {
        var m = mount('<p title="{{a}}">{{a}}</p><input value="{{a}}"><button disabled="{{a}}"></button>'), p = m.$('p');
        m.state.a = '1';
        m.state.b = 'B';
        await tick();
        if (order === 'before') { m.state.a = '2'; }
        p.setAttribute('title', '{{b}}');
        p.firstChild.data = '{{b}}';
        m.$('input').setAttribute('value', '{{b}}');
        m.$('button').setAttribute('disabled', '{{b}}');
        if (order === 'after') { m.state.a = '2'; }
        await tick();
        m.state.b = '';
        await tick();
        m.state.b = 'B2';
        m.state.a = '3';
        await tick();
        shown.push([p.title, p.textContent, m.$('input').value, m.$('button').disabled].join());
      }
      T.check('Y-REA-3: the new template takes the place of the previous one, in any order', same(shown, ['B2,B2,B2,true', 'B2,B2,B2,true', 'B2,B2,B2,true']), shown);
    });

    await run('Y-REA-3: what is not another template', async function () {
      var m = mount('<p title="{{a}}">{{a}}</p>'), p = m.$('p'), shown = [];
      function note() { shown.push(p.title + ' ' + p.textContent); }
      function write(text) { p.title = text; p.firstChild.data = text; }
      m.state.a = '1';
      await tick();

      // The same one
      m.state.a = '2';
      write('{{a}}');
      await tick();
      note();

      // An incorrect one: after the next change, the variable is there again
      m.state.a = '3';
      write('{{off}}');
      await tick();
      note();

      // While the instance is stopped nothing compiles it, and the assignments go on writing the nodes (see X-REA-12)
      m.state.stop();
      write('n {{a}}');
      m.state.a = '4';
      await tick();
      note();
      m.state.on();
      note();
      m.state.a = '5';
      await tick();
      note();
      T.check('Y-REA-3: the variable is written over it', same(shown, ['2 2', '3 3', '4 4', '4 4', '5 5']), shown);

      // A value of the state with the delimiters is data
      m.state.a = '{{b}}';
      await tick();
      m.state.b = 'B';
      m.state.a = '6';
      await tick();
      T.check('Control: a value of the state with the delimiters is not a template', p.title === '6' && p.textContent === '6', p.outerHTML);
    });

    await run('Y-REA-3: templates that a control cannot take', async function () {
      var m = mount('<input value=" {{x}} "><textarea>{{x}}</textarea><input type="checkbox" checked="{{x}}"><i title="{{x}}"></i>'), shown = [], left = m.$('i');
      function note() { shown.push([m.$('input').value, m.$('textarea').value, m.$('[type=checkbox]').checked].join()); }
      function write(text) {
        m.$('input').setAttribute('value', text);
        m.$('textarea').firstChild.data = text;
        m.$('[type=checkbox]').setAttribute('checked', text);
      }
      m.state.x = 'a';
      await tick();
      // Two variables, and the same one with other spaces around it
      for (var text of ['{{x}} {{y}}', '{{x}}', ' {{x}} ']) {
        m.state.x = text.length;
        write(text);
        await tick();
        note();
      }
      m.state.x = 'z';
      await tick();
      note();
      T.check('Y-REA-3: the variable stays in it', same(shown, ['11,11,true', '5,5,true', '7,7,true', 'z,z,true']), shown);

      // A node that goes to another part of the page gets its last value
      m.state.x = 'out';
      left.title = 'n {{y}}';
      document.body.appendChild(left);
      roots.push(left);
      await tick();
      T.check('Y-REA-3: a node that has left the root does not show a template', left.title === 'out', left.title);
    });

    await run('Y-REA-4: a callback that throws a value without text', async function () {
      var m = mount('<p>{{a}}</p>');
      m.state.event('beforeMutateVariable', function () { throw Object.create(null); });
      // The render runs in a promise
      var thrown = [], rejected = function (e) { thrown.push(String(e.reason && e.reason.message)); };
      window.addEventListener('unhandledrejection', rejected);
      m.state.a = 'A';
      await T.wait(20);
      window.removeEventListener('unhandledrejection', rejected);
      T.check('Y-REA-4: its error says which event it was', thrown.length === 1 && /beforeMutateVariable event error: \[object Object\]/.test(thrown[0]), thrown);
    });

    await run('T-REA-6: off() with a callback that throws', async function () {
      var m = mount('<p>{{a}}</p>'), message = '';
      m.state.event('reactiveStop', function () { throw new Error('boom'); });
      try { m.state.off(); }
      catch (e) { message = e.message; }
      m.state.a = 'A';
      await tick();
      T.check('T-REA-6: off() releases the variables also if a callback throws', /boom/.test(message) && m.root.textContent === '', [message, m.root.textContent]);
    });

    await run('X-REA-11: NaN', async function () {
      var m = mount('<b>{{qty}}</b><i>{{total}}</i>'), calls = 0;
      m.state.event('afterMutateVariable', function () { if (++calls < 1000) { m.state.total = m.state.qty * 2; } });
      m.state.qty = 'abc';
      await tick();
      T.check('X-REA-11: assigning NaN to a variable that already is NaN is not a change', calls < 10 && m.root.textContent === 'abcNaN', [calls, m.root.textContent]);
      m.state.qty = 4;
      await tick();
      T.check('Control: and the variable still changes afterwards', m.root.textContent === '48', m.root.textContent);
    });

    await run('X-REA-1: a range and its limits', async function () {
      var results = [];
      for (var html of ['<input type="range" value="{{v}}" max="{{max}}">', '<input type="range" max="{{max}}" value="{{v}}">', '<input type="{{type}}" value="{{v}}" min="{{min}}" max="1000">']) {
        var m = mount(html), input = m.$('input');
        m.state.v = 300;
        await tick();
        Object.assign(m.state, { max: 500, min: 200, type: 'range' });
        await tick();
        results.push([input.type, input.value, m.state.v].join());
      }
      T.check('X-REA-1: its control shows the value of the state once the limits, or the type, admit it', same(results, ['range,300,300', 'range,300,300', 'range,300,300']), results);
      type(m.$('input'), '250');
      await tick();
      m.state.min = 220;
      await tick();
      T.check('Control: also the one that the user has chosen', m.$('input').value === '250' && m.state.v === '250', [m.$('input').value, m.state.v]);
    });

    await run('X-REA-2: stop() and on()', async function () {
      var m = mount('<iframe src="{{u}}"></iframe>'), frame = m.$('iframe'), loads = 0;
      m.state.u = '/test/reactive.html?frame';
      frame.srcdoc = '<p>1</p>';
      await new Promise(function (resolve) { frame.onload = resolve; });
      // Without it, the browser loads its "src"
      await new Promise(function (resolve) { frame.onload = resolve; frame.removeAttribute('srcdoc'); });
      frame.onload = function () { loads++; };
      m.state.stop();
      m.state.on();
      await new Promise(function (resolve) { setTimeout(resolve, 250); });
      T.check('X-REA-2: on() does not load again a "src" that already has its value', loads === 0, loads);
      // To load it again, the page assigns another value and then the same one
      m.state.u = '';
      m.state.u = '/test/reactive.html?frame';
      for (var i = 0; i < 100 && !loads; i++) { await T.wait(50); }
      T.check('Control: an assignment does', loads === 1, loads);
    });

    await run('X-REA-12: templates that other code writes while the instance is stopped', async function () {
      var m = mount('<p title="{{a}}">{{b}}</p><i title="{{c}}">{{c}}</i><textarea>{{d}}</textarea>'), p = m.$('p'), i = m.$('i'), log = track(m.state);
      Object.assign(m.state, { a: 'A', b: 'B', c: 'C', d: 'D' });
      await tick();
      m.state.stop();
      p.title = 'new {{x}}';
      p.firstChild.data = '{{y}} {{b}}';
      i.removeAttribute('title');
      i.setAttribute('title', '{{z}}');
      m.$('textarea').firstChild.data = '{{x}} and {{y}}';
      Object.assign(m.state, { x: 'X', y: 'Y', z: 'Z' });
      await tick();
      m.state.on();
      function shown() { return [p.title, p.textContent, i.title, i.textContent, m.$('textarea').value].join('|'); }
      var started = shown();
      Object.assign(m.state, { a: 'A2', b: 'B2', c: 'C2', x: 'X2', y: 'Y2', z: 'Z2' });
      await tick();
      // An incorrect one (two variables in a <textarea>) does not take the place of the previous one
      T.check('X-REA-12: on() binds the node to the new one, as when it is observing', started === 'new X|Y B|Z|C|D' && shown() === 'new X2|Y2 B2|Z2|C2|D' && same(log.deleted, ['a']), [started, shown(), log]);
    });

    await run('X-REA-4: radio buttons that the state checks', async function () {
      var m = mount('<input type="radio" name="g" checked="{{a}}"><input type="radio" name="g" checked="{{b}}"><input type="radio" name="g" checked="{{c}}"><input type="radio" name="other" checked="{{d}}"><input type="radio" checked="{{e}}">');
      function shown() { return [].map.call(m.root.querySelectorAll('input'), function (radio) { return +radio.checked; }).join('') + ' ' + [m.state.a, m.state.b, m.state.c, m.state.d, m.state.e].join(); }
      var steps = [];
      for (var changes of [{ d: true, e: true }, { a: true }, { b: true }, { a: true }, { b: true, c: true }, { c: false }]) {
        Object.assign(m.state, changes);
        await tick();
        await tick();
        steps.push(shown());
      }
      T.check('X-REA-4: the variables of the rest of the group become false, as when the user checks one', same(steps, [
        '00011 ,,,true,true', '10011 true,false,false,true,true', '01011 false,true,false,true,true', '10011 true,false,false,true,true', '00111 false,false,true,true,true', '00011 false,false,false,true,true'
      ]), steps);

      // A new view: until its variables change, the browser checks the last one, which has the attribute
      Object.assign(m.state, { a: true });
      await tick();
      m.root.innerHTML = '<input type="radio" name="g" checked="{{a}}"><input type="radio" name="g" checked="{{b}}"><input type="radio" name="g" checked="{{c}}">';
      await tick();
      m.state.c = true;
      await tick();
      T.check('X-REA-4: also if the browser had already checked that one', [m.state.a, m.state.b, m.state.c].join() === 'false,false,true', [m.state.a, m.state.b, m.state.c]);
    });

    await run('X-REA-13: many groups of radio buttons', async function () {
      var html = '', changes = {}, searches = 0;
      for (var i = 0; i < 50; i++) {
        html += '<form><input type="radio" name="g" checked="{{a' + i + '}}"><input type="radio" name="g" checked="{{b' + i + '}}"></form><input type="radio" name="g' + i + '" checked="{{c' + i + '}}"><input type="radio" name="g' + i + '" checked="{{d' + i + '}}">';
        for (var letter of 'abcd') { changes[letter + i] = true; }
      }
      var m = mount(html), search = Element.prototype.querySelectorAll;
      Element.prototype.querySelectorAll = function () { if (this === m.root) { searches++; } return search.apply(this, arguments); };
      try {
        Object.assign(m.state, changes);
        await tick();
      }
      finally { Element.prototype.querySelectorAll = search; }
      var states = Object.keys(changes).map(function (name) { return m.state[name] === (name[0] === 'b' || name[0] === 'd'); });
      T.check('X-REA-13: each group has its variables, and the elements of the root are searched once for all of them', states.indexOf(false) === -1 && searches === 1, [searches, states.indexOf(false)]);
    });

    await run('X-REA-5: the caret of the control that is being edited', async function () {
      var results = [];
      for (var html of ['<input value="{{x}}">', '<textarea>{{x}}</textarea>']) {
        var m = mount(html), control = m.root.firstChild;
        m.state.x = 'ABCD';
        await tick();
        control.addEventListener('input', function () { m.state.x = control.value.toUpperCase().trim(); });
        control.focus();
        control.setSelectionRange(1, 1);
        // As the browser does with each key
        for (var key of 'xy ') {
          control.setRangeText(key, control.selectionStart, control.selectionEnd, 'end');
          control.dispatchEvent(new InputEvent('input', { bubbles: true, data: key, inputType: 'insertText' }));
          await tick();
        }
        results.push([control.value, control.selectionStart, control.selectionEnd].join());
        // The state empties it, and one without a caret
        m.state.x = '';
        await tick();
        results.push([control.value, control.selectionStart].join());
      }
      T.check('X-REA-5: what a listener changes in the text does not move it to the end', same(results, ['AXY BCD,4,4', ',0', 'AXY BCD,4,4', ',0']), results);

      // What comes from another place (a request, another field), also before anything has been typed
      results = [];
      for (html of ['<input value="{{x}}">', '<textarea>{{x}}</textarea>']) {
        for (var is_typed of [false, true]) {
          for (var case_of of [['', 0, 'Ana'], ['abc', 3, 'abcd'], ['abcdef', 2, 'abcdefgh'], ['abcdef', 2, '> abcdef'], ['abcdef', 5, 'ab'], ['abc', 1, 'abc']]) {
            m = mount(html);
            control = m.root.firstChild;
            m.state.x = case_of[0];
            await tick();
            control.focus();
            if (is_typed) { type(control, case_of[0]); }
            control.setSelectionRange(case_of[1], case_of[1]);
            m.state.x = case_of[2];
            await tick();
            results.push([control.value.slice(0, control.selectionStart), control.value.slice(control.selectionEnd)].join('|'));
          }
        }
      }
      var expected = ['Ana|', 'abcd|', 'ab|cdefgh', '> ab|cdef', 'a|b', 'a|bc'];
      T.check('X-REA-5: nor what the state brings from another place', same(results, [].concat(expected, expected, expected, expected)), results);

      var number = mount('<input type="number" value="{{n}}">'), other = mount('<input value="{{n}}">'), thrown = await errorsDuring(async function () {
        number.$('input').focus();
        number.state.n = 5;
        await tick();
        other.state.n = 'text';
        await tick();
      });
      T.check('Control: a field without a caret, and one without the focus', thrown.length === 0 && number.$('input').value === '5' && other.$('input').value === 'text' && document.activeElement === number.$('input'), [thrown, document.activeElement.outerHTML]);

      // The state changes its type to one without a caret while it is being edited
      results = [];
      thrown = await errorsDuring(async function () {
        for (var new_type of ['number', 'email', 'date', 'range', 'color', 'checkbox', 'password']) {
          for (var new_value of [undefined, '12']) {
            var typed = mount('<input type="{{t}}" value="{{x}}">'), field = typed.$('input');
            typed.state.t = 'text';
            typed.state.x = 'abcdef';
            await tick();
            field.focus();
            field.setSelectionRange(2, 2);
            typed.state.t = new_type;
            if (new_value) { typed.state.x = new_value; }
            await tick();
            results.push(field.type === new_type && (!new_value || field.value === new_value || new_type === 'date' || new_type === 'color'));
          }
        }
      });
      T.check('X-REA-5: nor is there an error when the control no longer has a caret', thrown.length === 0 && results.length === 14 && results.indexOf(false) === -1, [thrown, results]);
    });

    await run('X-REA-14: a reactive "type"', async function () {
      var results = [];
      for (var change of [
        function () {},
        function (m) { m.$('form').reset(); },
        function (m) { m.$('input').value = 'page'; }
      ]) {
        var m = mount('<form><input value="{{v}}" type="{{t}}"></form>'), input = m.$('input');
        Object.assign(m.state, { v: 'state', t: 'password' });
        await tick();
        type(input, 'secret');
        await tick();
        change(m);
        m.state.t = 'text';
        await tick();
        results.push(input.type + ' ' + input.value);
      }
      // The value that the form goes back to is the one of the attribute, which is the last one that the state wrote
      T.check('X-REA-14: a new type does not bring back what the user typed if the form was reset, or the page wrote another value', same(results, ['text secret', 'text state', 'text page']), results);
      // A type that does not admit the value, and then one that does
      m.state.v = 'abc';
      await tick();
      results = [input.value];
      for (var kind of ['number', 'color', 'text']) {
        m.state.t = kind;
        await tick();
        results.push(input.value);
      }
      T.check('Control: the value of the state is there again once the type admits it', same(results, ['abc', '', '#000000', 'abc']), results);
    });

    await run('X-REA-6: the text of an object', async function () {
      var m = mount('<p>{{d}}</p><i title="{{d}}"></i><b>{{none}}|{{list}}|{{nothing}}</b>');
      Object.assign(m.state, { d: { valueOf: function () { return 1798329600000; }, toString: function () { return 'Sun Dec 27 2026'; } }, none: null, list: [1, [2, 3]] });
      await tick();
      T.check('X-REA-6: it is the one of String(), not its number', m.$('p').textContent === 'Sun Dec 27 2026' && m.$('i').title === 'Sun Dec 27 2026' && m.$('b').textContent === 'null|1,2,3|', m.root.innerHTML);
      // Like the dates of Temporal, whose valueOf() throws an error
      m.state.d = { valueOf: function () { throw new TypeError('no number'); }, toString: function () { return '2026-12-27'; } };
      await tick();
      T.check('X-REA-6: also if it has no number', m.$('p').textContent === '2026-12-27', m.root.innerHTML);
      function Money(amount) { this.amount = amount; }
      Money.prototype.valueOf = function () { return this.amount; };
      m.state.d = new Money(12);
      await tick();
      T.check('Control: one that has a number and no text of its own shows the number', m.$('p').textContent === '12' && m.$('i').title === '12', m.root.innerHTML);
      // Of another window, and a function
      var frame = document.createElement('iframe'), shown = [];
      document.body.appendChild(frame);
      roots.push(frame);
      for (var value of [new frame.contentWindow.Object(), function () {}]) {
        value.valueOf = function () { return 7; };
        m.state.d = value;
        await tick();
        shown.push(m.$('p').textContent + ' ' + m.$('i').title);
      }
      T.check('X-REA-6: also if the object is of another window, or a function', same(shown, ['7 7', '7 7']), shown);
    });

    await run('X-REA-7: delete', async function () {
      var m = mount('<p>{{mail}}</p><input value="{{mail}}"><i>{{unused}}</i>'), log = track(m.state);
      m.state.mail = 'ana@example.com';
      await tick();
      var is_deleted = delete m.state.mail;
      await tick();
      var empty = [is_deleted, 'mail' in m.state, m.$('p').textContent, m.$('input').value].join();
      m.state.mail = 'eva@example.com';
      await tick();
      T.check('X-REA-7: a variable that is deleted from the state leaves its nodes empty, and they are still bound', empty === 'true,false,,' && m.$('p').textContent === 'eva@example.com' && m.$('input').value === 'eva@example.com' && !log.deleted.length, [empty, m.root.innerHTML, log]);
      var message = '';
      try { delete m.state.on; }
      catch (e) { message = e.message; }
      T.check('X-REA-7: a method of the state cannot be deleted', /Cannot use private method name: on/.test(message) && typeof m.state.on === 'function' && delete m.state.unknown, message);
    });

    await run('X-REA-8: a file input', async function () {
      // The error of a render is the one of a promise
      var m = mount('<input type="file" value="{{f}}"><b>{{f}}</b>'), thrown = [], rejected = function (e) { thrown.push(String(e.reason && e.reason.message)); e.preventDefault(); };
      window.addEventListener('unhandledrejection', rejected);
      m.state.f = 'a.pdf';
      await T.wait(20);
      window.removeEventListener('unhandledrejection', rejected);
      T.check('X-REA-8: a text that the browser does not let write in it does not stop the render', thrown.length === 0 && m.$('b').textContent === 'a.pdf' && m.$('input').value === '', [thrown, m.root.innerHTML]);
      var files = new DataTransfer();
      files.items.add(new File(['x'], 'b.txt'));
      m.$('input').files = files.files;
      m.$('input').dispatchEvent(new Event('change', { bubbles: true }));
      await tick();
      var chosen = m.state.f;
      m.state.f = '';
      await tick();
      T.check('Control: its name goes to the state, and "" empties it', /b\.txt$/.test(chosen) && m.$('input').files.length === 0, [chosen, m.$('input').files.length]);
      // Only the control of the browser refuses them
      customElements.define('x-file-field', class extends HTMLElement {
        get type() { return 'file'; }
        get value() { return this.shown || ''; }
        set value(text) { this.shown = text; }
      });
      m = mount('<x-file-field value="{{f}}"></x-file-field>');
      m.state.f = 'a.pdf';
      await tick();
      T.check('X-REA-8: an element of the page with type "file" takes them', m.root.firstChild.value === 'a.pdf', m.root.firstChild.value);
    });

    await run('X-REA-15: on() called by "createdVariable"', async function () {
      var m = mount('<section><p>{{x}}</p></section>'), log = [], thrown;
      m.state.event('createdVariable', function (name) {
        log.push('+' + name);
        m.state[name] = 'v-' + name;
        m.state.on();
      });
      m.state.event('deletedVariable', function (name) { log.push('-' + name); });
      thrown = await errorsDuring(function () { m.root.innerHTML = '<section><p>{{y}}</p><i>{{z}}</i></section>'; });
      T.check('X-REA-15: while the observer compiles, the variable that is left without nodes is announced too', m.root.textContent === 'v-yv-z' && log.join() === '+y,+z,-x' && !thrown.length, [m.root.innerHTML, log, thrown]);
      log.length = 0;
      m.state.stop();
      m.$('i').firstChild.data = '{{w}}';
      m.state.on();
      await tick();
      T.check('X-REA-15: also inside another on()', m.root.textContent === 'v-yv-w' && log.join() === '+w,-z', [m.root.innerHTML, log]);
    });

    await run('X-REA-16: a radio button that the page chooses while another one of its group is rendered', async function () {
      var html = '<input type="radio" name="g" checked="{{a}}"><input type="radio" name="g" checked="{{b}}"><p>{{x}}</p>', shown = [], m;
      function note() { shown.push([m.$('input').checked, m.$('input + input').checked, m.state.a, m.state.b].join()); }
      for (var event of ['beforeMutateVariable', 'afterMutateVariable']) {
        m = mount(html);
        m.state.event(event, function (name, value) { if (name === 'a' && value) { m.state.b = true; } });
        m.state.a = true;
        await tick();
        note();
      }
      // A listener of the control runs before the one of the library
      m = mount(html);
      m.$('input').addEventListener('change', function () { m.state.a = false; m.state.b = true; });
      m.$('input').click();
      await tick();
      note();
      T.check('X-REA-16: it is the one that stays', same(shown, ['false,true,false,true', 'false,true,false,true', 'false,true,false,true']), shown);

      // The variables that the page defines on its own
      var thrown = [], rejected = function (e) { thrown.push(e.reason && e.reason.message); e.preventDefault(); };
      window.addEventListener('unhandledrejection', rejected);
      m = mount(html);
      Object.defineProperty(m.state, 'b', { get: function () { return ''; }, configurable: true });
      Object.assign(m.state, { a: true, x: 'X' });
      await T.wait(20);
      T.check('X-REA-16: a variable with a getter only is not assigned', !thrown.length && m.$('input').checked && m.root.textContent === 'X', [thrown, m.root.innerHTML]);
      m = mount(html);
      Object.defineProperty(m.state, 'b', { get: function () { return ''; }, set: function () { throw new Error('no value'); }, configurable: true });
      Object.assign(m.state, { a: true, x: Object.create(null) });
      await T.wait(20);
      window.removeEventListener('unhandledrejection', rejected);
      T.check('X-REA-16: the error of a setter does not hide the ones of the nodes', thrown.length === 1 && /Variable render error: [^]*no value/.test(thrown[0]) && m.$('input').checked, thrown);

      m = mount('<input type="radio" name="g" checked="{{a}}"><input type="radio" name="g" checked="{{b}}"><input name="querySelectorAll">', null, null, 'form');
      m.state.a = true;
      await tick();
      m.state.b = true;
      await tick();
      T.check('X-REA-16: a <form> with a control named as the method that looks for them', [m.state.a, m.state.b].join() === 'false,true', [m.state.a, m.state.b]);
    });

    await run('X-REA-17: a new <select> whose value has no text', async function () {
      var m = mount('<p>{{a}}</p>'), message = '', thrown;
      m.state.stop();
      m.state.bad = Object.create(null);
      m.root.insertAdjacentHTML('beforeend', '<select value="{{bad}}"><option value="1"></option></select>');
      try { m.state.on(); }
      catch (e) { message = e.message; }
      m.root.insertAdjacentHTML('beforeend', '<i>{{a}}</i>');
      await tick();
      m.state.a = 'A';
      await tick();
      T.check('X-REA-17: on() starts the instance all the same', m.$('i').textContent === 'A' && /^Variable render error/.test(message), [message, m.root.innerHTML]);
      thrown = await errorsDuring(function () { m.root.insertAdjacentHTML('beforeend', '<select value="{{bad}}"></select>'); });
      T.check('X-REA-17: and while it is observing it gives no error, as another new node', !thrown.length, thrown);
    });

    await run('X-REA-18: what the sanitizer gets when only the type of a control changes', async function () {
      var calls = [], m = mount('<input type="{{t}}" value="{{v}}">', { sanitizer: function (text, ctx) { calls.push(ctx.name + ':' + text); return ctx.name === 'value' ? text + '0' : text; } }), shown = [];
      Object.assign(m.state, { t: 'number', v: 'x' });
      await tick();
      shown.push(m.$('input').value);
      calls.length = 0;
      m.state.t = 'text';
      await tick();
      shown.push(m.$('input').value);
      type(m.$('input'), 'typed');
      m.state.t = 'color';
      await tick();
      m.state.t = 'search';
      await tick();
      shown.push(m.$('input').value);
      T.check('X-REA-18: only the type, once in each update', same(calls, ['type:text', 'type:color', 'type:search']) && same(shown, ['', 'x0', 'typed']), [calls, shown]);
    });

    await run('X-REA-19: radio buttons that a script clicks in the same task', async function () {
      var shown = [];
      async function after(steps) {
        var m = mount('<input type="radio" name="g" checked="{{a}}"><input type="radio" name="g" checked="{{b}}"><input type="radio" name="g" checked="{{c}}">');
        var radios = [].slice.call(m.root.querySelectorAll('input'));
        steps(radios, m.state);
        await tick();
        shown.push(radios.map(function (radio) { return +radio.checked; }).join('') + ' ' + [m.state.a, m.state.b, m.state.c].join());
      }
      await after(function (radios) { radios[0].click(); radios[1].click(); });
      await after(function (radios) { radios.forEach(function (radio) { radio.click(); }); });
      await after(function (radios) {
        radios.slice(0, 2).forEach(function (radio) {
          radio.checked = true;
          radio.dispatchEvent(new Event('change', { bubbles: true }));
        });
      });
      T.check('X-REA-19: the last one is the one that stays', same(shown, ['010 false,true,false', '001 false,false,true', '010 false,true,false']), shown);
      shown = [];
      await after(function (radios, state) { state.a = true; radios[1].click(); });
      await after(function (radios, state) { radios[1].click(); state.a = true; });
      T.check('X-REA-19: also with the ones that the page chooses before the click, or after it', same(shown, ['010 false,true,false', '100 true,false,false']), shown);
    });

    await run('X-REA-20: a template that a callback writes while on() renders an instance that is observing', async function () {
      var m = mount('<p>{{a}}</p><input value="{{b}}">'), templates = ['{{c}}', '{{d}}'];
      m.state.event('beforeMutateVariable', function (name) {
        if (name === 'a' && templates.length) { m.$('input').setAttribute('value', templates.shift()); }
      });
      m.state.on();
      m.state.on();
      await tick();
      Object.assign(m.state, { b: 'B', c: 'C', d: 'D' });
      await tick();
      T.check('X-REA-20: the last one takes the place of the others', m.$('input').value === 'D' && !templates.length, [m.root.innerHTML, m.$('input').value]);
    });

    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
