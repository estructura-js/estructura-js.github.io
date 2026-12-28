// Core (estructura.umd.js) with real DOM objects: the "browser-dom" subtypes. At the end, the DOM and Events
// extensions with the lists that only a browser has (document.all, a live collection).
(function () {
  // The page only loads the core
  function load(name, next) {
    var script = document.createElement('script');
    script.src = '/extensions/' + name + '/estructura.' + name + '.js';
    script.onload = function () {
      try { next(); }
      catch (e) { T.done(e); }
    };
    script.onerror = function () { T.done(new Error('The ' + name + ' extension did not load')); };
    document.head.appendChild(script);
  }

  function with_extensions() {
    var errors = [], saved = console.error, visited = 0, tags;
    console.error = function () { errors.push(Array.prototype.join.call(arguments, ' ')); };
    try {
      _dom(document.all).each(function () { visited++; });
      tags = _dom(document.all).get('tagName');
    }
    finally { console.error = saved; }
    T.check('R-NUC-11: _dom(document.all) reaches its elements, although the list is falsy',
      visited > 3 && visited === document.all.length && Object.prototype.toString.call(tags) === '[object Array]' && tags[0] === 'HTML' && !errors.length,
      [visited, document.all.length, Object.prototype.toString.call(tags), errors]);

    var box = document.createElement('div'), ran = 0;
    box.innerHTML = '<i class="live"></i><i class="live"></i><i class="live"></i><i class="live"></i>';
    document.body.appendChild(box);
    _events(box.getElementsByClassName('live')).on('click', function () { ran++; this.className = ''; });
    _events(box.getElementsByClassName('live')).on('click');
    T.check('R-NUC-6: a manual trigger reaches every element of a live collection', ran === 4 && box.getElementsByClassName('live').length === 0, [ran, box.innerHTML]);
    document.body.removeChild(box);

    T.done();
  }

  try {
    var instance = _e.instance('core_browser_dom_tests');
    instance.subtype('browser-dom');
    var types = function (value) { return instance.type(value).join(', '); };

    var host = document.createElement('p');
    host.innerHTML = 'text<!-- comment -->';
    host.setAttribute('title', 'x');

    T.check('H-02.4a: document.all is typed as a collection', types(document.all) === 'Object, HTMLAllCollection, Nodes', types(document.all));

    var nodes = { text: host.firstChild, comment: host.lastChild, fragment: document.createDocumentFragment(), attribute: host.attributes[0] };
    for (var name in nodes) {
      var result = types(nodes[name]);
      T.check('H-02.4b: ' + name + ' nodes are a "Node" without a "Node.<TAG>" subtype', /, Node$/.test(result) && result.indexOf('Node.') === -1, result);
    }

    T.check('Control: elements keep their "Node.<TAG>" subtype', types(document.createElement('div')) === 'Object, HTMLDivElement, Node, Node.DIV', types(document.createElement('div')));
    // Every tag of the HTML standard; <time>, <data>, and <selectedcontent> were missing
    var missing = ('a abbr address area article aside audio b base bdi bdo blockquote body br button canvas caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed ' +
      'fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd label legend li link main map mark menu meta meter nav noscript object ol optgroup ' +
      'option output p picture pre progress q rp rt ruby s samp script search section select selectedcontent slot small source span strong style sub summary sup table tbody td template textarea tfoot th thead time ' +
      'title tr track u ul var video wbr').split(' ').filter(function (tag) {
      return !new RegExp(', Node, Node\\.' + tag.toUpperCase() + '$').test(types(document.createElement(tag)));
    });
    T.check('X-NUC-1: every element of the HTML standard is a "Node" with its "Node.<TAG>"', missing.length === 0, missing);

    // Circular references with several branches: reported and followed by the next call, it would practically never end
    var circle = { name: 'circle' }, calls = 0, thrown;
    circle.left = circle.right = circle;
    instance.fn({ Object: { walk: function (args) { calls++; instance(args[0].left).walk(); instance(args[0].right).walk(); } } });
    try { instance(circle).walk(); }
    catch (e) { thrown = e; }
    T.check('X-NUC-2: a stack overflow is thrown, also with errors: "console"', thrown instanceof Error && /call stack|recursion/i.test(thrown.message) && calls < 1e5, [String(thrown), calls]);

    T.check('Control: collections are "Nodes"', types(document.querySelectorAll('script')) === 'Object, NodeList, Nodes' && types(document.getElementsByTagName('script')) === 'Object, HTMLCollection, Nodes',
      [types(document.querySelectorAll('script')), types(document.getElementsByTagName('script'))]);
    T.check('Control: null, undefined and NaN', types(null) === 'Null' && types(undefined) === 'Undefined' && types(NaN) === 'NaN', [types(null), types(undefined), types(NaN)]);

    var form = document.createElement('form');
    form.innerHTML = '<input type="radio" name="r"><input type="radio" name="r"><select name="s"><option>1</select>';
    var lists = { HTMLFormControlsCollection: form.elements, HTMLOptionsCollection: form.elements.s.options, RadioNodeList: form.elements.r };
    for (var list in lists) {
      T.check('NUC-1: ' + list + ' is "Nodes"', types(lists[list]) === 'Object, ' + list + ', Nodes', types(lists[list]));
    }

    var xml = document.implementation.createDocument(null, 'root', null);
    var others = {
      HTMLDocument: [document, 'Document'], XMLDocument: [xml, 'Document'],
      CDATASection: [xml.createCDATASection('text'), 'Node'], ShadowRoot: [document.createElement('div').attachShadow({ mode: 'open' }), 'Node']
    };
    for (var other in others) {
      T.check((other === 'HTMLDocument' ? 'Control: ' : 'R-NUC-8: ') + other + ' is "' + others[other][1] + '"', types(others[other][0]) === 'Object, ' + other + ', ' + others[other][1], types(others[other][0]));
    }

    load('dom', function () { load('events', with_extensions); });
  }
  catch (e) {
    T.done(e);
  }
})();
