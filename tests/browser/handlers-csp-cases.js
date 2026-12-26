// Handlers in a page whose policy forbids <base> ("base-uri 'none'"): the copies of initialElement do not need it.
(async function () {
  _handlers.console(false);

  var blocked = [];
  new ReportingObserver(function (reports) {
    reports.forEach(function (report) { blocked.push(report.body.effectiveDirective); });
  }, { types: ['csp-violation'], buffered: true }).observe();

  function link(id) {
    var element = document.createElement('a');
    element.setAttribute('data-e-handler', 'keep');
    element.setAttribute('data-e-handler-id', id);
    element.setAttribute('href', 'relative/page');
    return document.body.appendChild(element);
  }

  try {
    var handlers = { keep: function () {} }, first = link('first');
    _handlers(handlers).start(first);
    T.check('HND-9: the relative URLs of the copy are the ones of the page', handlers.keep.first.initialElement.href === first.href, handlers.keep.first.initialElement.href);

    history.pushState(null, '', '/other/address');
    var second = link('second');
    _handlers(handlers).start(second);
    T.check('HND-9: also after the address of the page changes', second.href === location.origin + '/other/relative/page' && handlers.keep.second.initialElement.href === second.href, handlers.keep.second.initialElement.href);

    await T.wait(100);
    T.check('HND-9: the policy of the page is not violated', blocked.length === 0, blocked);
    document.head.appendChild(document.createElement('base')).setAttribute('href', '/x/');
    await T.wait(100);
    T.check('Control: a violation is detected', blocked.join() === 'base-uri', blocked);

    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
