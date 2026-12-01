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
  // and the warnings logged while it started
  function mount(html) {
    var root = document.createElement('div');
    root.innerHTML = html;
    document.body.appendChild(root);
    roots.push(root);
    var warnings = [];
    var warn = console.warn;
    console.warn = function () { warnings.push([].slice.call(arguments).join(' ')); };
    var instance;
    try { instance = _reactive(root); }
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
      T.check('Control: a second bound text node in a <textarea> still throws', thrown.length === 1 && /Only "t" will be available/.test(thrown[0]), thrown);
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

    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
