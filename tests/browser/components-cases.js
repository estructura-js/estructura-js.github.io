// Components extension: failures of the component JS, and the "allowedOrigins" whitelist after redirects.
// Run by components.html (scripts injected as blob: URLs) and by components-csp.html, whose policy
// blocks blob: scripts so the inline fallback path runs instead.
(async function () {
  var stage = document.createElement('div');
  document.body.appendChild(stage);
  _components({ origin: '/c/' });

  function make(html) {
    var holder = document.createElement('div');
    holder.innerHTML = html;
    var el = holder.firstElementChild;
    stage.appendChild(el);
    return el;
  }

  function ran(name) {
    return !!(window.__ran && window.__ran[name]);
  }

  async function load(name, attrs) {
    var el = make('<div data-e-component="' + name + '" ' + (attrs || '') + '></div>');
    var events = [], instance = _components(el).ref();
    instance.on('ready', function () { events.push('ready'); });
    instance.on('error', function (err) { events.push('error ' + (err && err.name) + ': ' + (err && err.message)); });
    function status() {
      var current = _components.get(name);
      return current && current.status ? current.status() : 'none';
    }

    // Time enough to notice a second run; a busy computer can need longer for the first one
    await T.wait(800);
    for (var n = 0; n < 92 && status() === 'loading'; n++) { await T.wait(100); }
    return { status: status(), events: events, html: el.innerHTML };
  }

  try {
    var failing = ['syntax', 'frozen', 'domException', 'throws', 'throwsText'];
    for (var i = 0; i < failing.length; i++) {
      var result = await load(failing[i], 'data-e-component-fallback="fb_' + failing[i] + '"');
      T.check('H-08.1a: JS "' + failing[i] + '" makes the component use its fallback', ran('fb_' + failing[i]), result);
    }

    var noFallback = await load('syntaxNoFallback');
    T.check('H-08.1a: a SyntaxError without fallback leaves the component failed', noFallback.status === 'failed', noFallback);
    T.check('H-08.1a: the "error" event carries the parse error', /SyntaxError|Unexpected/.test(noFallback.events.join(' ')), noFallback);

    var works = await load('works');
    T.check('Control: a component whose JS runs fine is ready and runs it once', works.status === 'ready' && window.__ran.works === 1, works);

    // N-20: requests that the browser refuses to start: open() throws for the resources of "noStart..." components,
    // as it does with a URL that the browser cannot parse
    var realOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      if (/\/c\/noStart\w*\//.test(String(url))) { throw new SyntaxError("Failed to execute 'open' on 'XMLHttpRequest': Invalid URL"); }
      return realOpen.apply(this, arguments);
    };
    try {
      var noStart = await load('noStart');
      T.check('N-20: a component whose requests cannot start fails instead of staying "loading"', noStart.status === 'failed' && /^error /.test(noStart.events.join(' ')), noStart);
      var noStartFallback = await load('noStartFallback', 'data-e-component-fallback="fb_noStartFallback"');
      T.check('N-20: a component whose requests cannot start uses its fallback', ran('fb_noStartFallback') && !ran('noStartFallback'), noStartFallback);
    }
    finally {
      XMLHttpRequest.prototype.open = realOpen;
    }

    _components({ allowedOrigins: [] });
    var same = await load('sameOrigin');
    T.check('Control: with allowedOrigins [] the page origin still loads', same.status === 'ready' && ran('sameOrigin'), same);
    var redirected = await load('evilRedirect', 'data-e-component-src="/redir/evilRedirect/"');
    T.check('H-08.4a: a redirect to an origin outside allowedOrigins is rejected', redirected.status === 'failed' && !ran('evilRedirect'), redirected);
    _components({ allowedOrigins: [T.other] });
    var listed = await load('listedRedirect', 'data-e-component-src="/redir/listedRedirect/"');
    T.check('H-08.4a: a redirect to a listed origin is accepted', listed.status === 'ready' && ran('listedRedirect'), listed);
    _components({ allowedOrigins: null });

    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
