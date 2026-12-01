// Core (estructura.umd.js) with real DOM objects: the "browser-dom" subtypes
(function () {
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

    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
