// Components extension in a simulated IE11 (H-08.4b): "URL" is an object, not a constructor (it only has
// createObjectURL/revokeObjectURL, used for blob: scripts), an <a> element keeps protocol ":" and an empty host
// for a relative href until its href is assigned again, and XMLHttpRequest has no responseURL (so the final URL
// after redirects is not checked again). The simulation is active only while the cases run.
(async function () {
  var stage = document.createElement('div');
  document.body.appendChild(stage);
  _components({ origin: '/c/' });

  var
    RealURL = window.URL,
    realCreateElement = document.createElement,
    responseURL = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseURL');

  // <a> with the IE semantics: an absolute href fills in its parts at once; a relative one, only on a new assignment
  function IEAnchor() {
    this._real = realCreateElement.call(document, 'a');
    this._resolved = false;
  }
  Object.defineProperty(IEAnchor.prototype, 'href', {
    get: function () { return this._real.href; },
    set: function (value) {
      this._real.href = value;
      this._resolved = /^[a-z][a-z0-9+.\-]*:/i.test(String(value));
    }
  });
  Object.defineProperty(IEAnchor.prototype, 'protocol', { get: function () { return this._resolved ? this._real.protocol : ':'; } });
  Object.defineProperty(IEAnchor.prototype, 'host', { get: function () { return this._resolved ? this._real.host : ''; } });

  function simulateIE() {
    window.URL = { createObjectURL: RealURL.createObjectURL.bind(RealURL), revokeObjectURL: RealURL.revokeObjectURL.bind(RealURL) };
    document.createElement = function (tag) {
      return String(tag).toLowerCase() === 'a' ? new IEAnchor() : realCreateElement.apply(document, arguments);
    };
    Object.defineProperty(XMLHttpRequest.prototype, 'responseURL', { configurable: true, get: function () { return undefined; } });
  }

  function restore() {
    window.URL = RealURL;
    document.createElement = realCreateElement;
    Object.defineProperty(XMLHttpRequest.prototype, 'responseURL', responseURL);
  }

  function make(name, src, order) {
    var el = realCreateElement.call(document, 'div');
    el.setAttribute('data-e-component', name);
    if (src) { el.setAttribute('data-e-component-src', src); }
    if (order) { el.setAttribute('data-e-component-order', order); }
    stage.appendChild(el);
    return { el: el, inst: _components(el).ref() };
  }

  function ran(name) {
    return (window.__ran && window.__ran[name]) || 0;
  }

  async function settled(list, ms) {
    var start = Date.now();
    var done = function () { return list.every(function (item) { var s = item.inst.status(); return s === 'ready' || s === 'failed'; }); };
    while (!done() && Date.now() - start < ms * 3) { await T.wait(20); } // longer, for a busy computer
  }

  function summary(items) {
    var result = {};
    Object.keys(items).forEach(function (key) { result[key] = { status: items[key].inst.status(), ran: ran(items[key].inst.id) }; });
    return result;
  }

  try {
    simulateIE();
    var check = {
      urlIsFunction: typeof URL === 'function',
      anchorBeforeReassign: (function () { var a = document.createElement('a'); a.href = '/c/x/'; return a.protocol + '|' + a.host; })(),
      responseURL: typeof new XMLHttpRequest().responseURL
    };
    T.check('Control: the simulation behaves like IE11 (no URL constructor, a relative <a> unresolved until reassigned, no responseURL)',
      !check.urlIsFunction && check.anchorBeforeReassign === ':|' && check.responseURL === 'undefined', check);

    _components({ allowedOrigins: [] });
    var relative = {
      pathAbsolute: make('ieRelative'),
      dotRelative: make('ieDotRelative', '../c/ieDotRelative/')
    };
    await settled([relative.pathAbsolute, relative.dotRelative], 2000);
    var relativeResult = summary(relative);
    T.check('H-08.4b: without the URL constructor (IE11), components at relative URLs of the page\'s origin load with allowedOrigins []',
      relativeResult.pathAbsolute.status === 'ready' && relativeResult.pathAbsolute.ran === 1 &&
      relativeResult.dotRelative.status === 'ready' && relativeResult.dotRelative.ran === 1, relativeResult);

    var foreign = { other: make('ieOther', T.other + '/c/ieOther/') };
    var payload = 'data:text/javascript,' + encodeURIComponent('window.__ran=window.__ran||{};window.__ran.ieData=(window.__ran.ieData||0)+1;') + '//';
    var schemes = {
      dataUrl: make('ieData1', payload, 'js'),
      dataWithSpace: make('ieData2', ' ' + payload, 'js'),
      dataWithTab: make('ieData3', 'da\tta' + payload.slice(4), 'js')
    };
    await settled([foreign.other, schemes.dataUrl, schemes.dataWithSpace, schemes.dataWithTab], 2000);
    var foreignResult = summary(foreign), schemeResult = summary(schemes);
    T.check('Control: without the URL constructor, an absolute URL of another origin is still rejected',
      foreignResult.other.status === 'failed' && foreignResult.other.ran === 0, foreignResult);
    T.check('Control: without the URL constructor, data: URLs (also behind spaces or tabs) are not taken as the page\'s origin',
      schemeResult.dataUrl.status === 'failed' && schemeResult.dataWithSpace.status === 'failed' && schemeResult.dataWithTab.status === 'failed' && ran('ieData') === 0,
      { schemes: schemeResult, dataRan: ran('ieData') });

    _components({ allowedOrigins: [T.other.toUpperCase() + '/any/path/'] });
    var listed = { listed: make('ieListed', T.other + '/c/ieListed/') };
    await settled([listed.listed], 2000);
    var listedResult = summary(listed);
    T.check('H-08.4b: without the URL constructor, an allowedOrigins entry is reduced to its origin, like in other browsers',
      listedResult.listed.status === 'ready' && listedResult.listed.ran === 1, listedResult);

    _components({ allowedOrigins: null });
    restore();
    T.done();
  }
  catch (e) {
    restore();
    T.done(e);
  }
})();
