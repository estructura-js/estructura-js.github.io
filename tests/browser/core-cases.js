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
