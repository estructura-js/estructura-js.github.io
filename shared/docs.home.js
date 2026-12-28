/* shared/docs.home.js — the interactive parts of the home page: the calls of the top panel and the import of the scripts.
   The page already shows a complete example of both: without this file, that is what stays. */
(function (global) {
  'use strict';

  var Docs = global.Docs, _e = global._e;
  if (!Docs) return;

  var TEXTS = {
    en: { core: 'Core', dependency: ': dependency of ' },
    es: { core: 'Núcleo', dependency: ': dependencia de ' }
  }[Docs.lang()];

  /* The panel runs what it shows: its rules are registered in an instance of its own, each one says which rule it is,
     and the result comes from the dispatch */
  function startPanel() {
    var panel = document.querySelector('.home-try');
    if (!panel || !_e) return;
    var home = _e.instance('docs_home');
    var matched = '';

    function rule(name, second, fn) {
      var types = {}, inner = {};
      inner[second] = { add: function (args) { matched = name; return fn(args[0], args[1]); } };
      types[name] = inner;
      home.fn(types);
    }
    home.subtype({ Object: { Price: function (it) { return 'eur' in it; } } });
    rule('Number', 'Number', function (a, b) { return a + b; });
    rule('String', 'String', function (a, b) { return a + ' ' + b; });
    rule('Array', 'Array', function (a, b) { return a.concat(b); });
    rule('Date', 'Number', function (day, n) { return new Date(day.getFullYear(), day.getMonth(), day.getDate() + n); });
    rule('Price', 'Price', function (a, b) { return { eur: a.eur + b.eur }; });

    var hello = Docs.lang() === 'es' ? 'Hola' : 'Hello';
    var calls = {
      Number: function () { return home(2, 3).add(); },
      String: function () { return home(hello, 'Ana').add(); },
      Array: function () { return home([1, 2], [3]).add(); },
      Date: function () { return home(new Date(), 7).add(); },
      Price: function () { return home({ eur: 4 }, { eur: 2.5 }).add(); }
    };

    function show(value) {
      if (value instanceof Date) return value.toLocaleDateString(Docs.lang(), { day: 'numeric', month: 'long', year: 'numeric' });
      if (Array.isArray(value)) return '[' + value.join(', ') + ']';
      if (value && typeof value === 'object') return '{ eur: ' + value.eur + ' }';
      return typeof value === 'string' ? '"' + value + '"' : String(value);
    }

    var buttons = Docs.domAll('button[data-call]', panel), rules = Docs.domAll('[data-rule]', panel);
    function run(button) {
      button.querySelector('.home-result').textContent = show(calls[button.getAttribute('data-call')]());
    }
    function choose(button) {
      run(button);
      buttons.forEach(function (other) { other.setAttribute('aria-pressed', other === button ? 'true' : 'false'); });
      rules.forEach(function (line) { line.classList.toggle('is-match', line.getAttribute('data-rule') === matched); });
    }
    buttons.forEach(function (button) {
      run(button);
      button.addEventListener('click', function () { choose(button); });
    });
    choose(buttons[0]);
  }

  /* The <script> tags of the chosen extensions, with what they depend on, in the order in which they must load */
  function startImport() {
    var box = document.querySelector('.home-import');
    if (!box) return;
    var ORDER = ['http', 'dom', 'events', 'reactive', 'components', 'handlers', 'routing', 'sqlite.frontend'];
    var NEEDS = { components: 'http', handlers: 'events' };
    var HOSTED = 'sqlite.frontend';
    var form = box.querySelector('form'), code = box.querySelector('code'), hosted = box.querySelector('.docs-note');
    var version = document.querySelector('.site-version').textContent;

    function update() {
      var fixed = form.elements.version.value === 'fixed';
      var root = fixed ? 'https://cdn.jsdelivr.net/gh/estructura-js/estructura-js.github.io@' + version + '/' : 'https://estructura.okzgn.com/';
      var ext = fixed ? '.min.js' : '.js';
      var labels = {}, chosen = {}, neededBy = {};
      Docs.domAll('input[name="extension"]', form).forEach(function (input) {
        labels[input.value] = input.parentNode;
        chosen[input.value] = input.checked;
      });
      ORDER.forEach(function (name) {
        if (chosen[name] && NEEDS[name]) neededBy[NEEDS[name]] = name;
      });
      var lines = ['<!-- ' + TEXTS.core + ' -->', tag(root + 'estructura.umd' + ext)];
      ORDER.forEach(function (name) {
        var added = !chosen[name] && !!neededBy[name];
        labels[name].classList.toggle('is-needed', added);
        if (!chosen[name] && !added) return;
        lines.push('<!-- ' + title(name) + (neededBy[name] ? TEXTS.dependency + title(neededBy[name]) : '') + ' -->');
        lines.push(tag((name === HOSTED ? '' : root + 'extensions/' + name + '/') + 'estructura.' + name + (name === HOSTED ? '.js' : ext)));
      });
      function title(name) { return labels[name].textContent.trim(); }
      hosted.hidden = !chosen[HOSTED];
      code.textContent = lines.join('\n');
      if (global.hljs) {
        code.removeAttribute('data-highlighted');
        global.hljs.highlightElement(code);
      }
    }
    function tag(address) { return '<script src="' + address + '"></' + 'script>'; }

    form.addEventListener('change', update);
    form.addEventListener('submit', function (ev) { ev.preventDefault(); });
    update();
  }

  startPanel();
  startImport();
})(typeof window !== 'undefined' ? window : this);
