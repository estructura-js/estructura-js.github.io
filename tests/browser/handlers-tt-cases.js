// Handlers in a page that requires Trusted Types ("require-trusted-types-for 'script'") and forbids <base>: the
// document of the copies of initialElement is made with the empty TrustedHTML that the browser gives, so the copies
// need neither a policy of the page nor a <base>.
(async function () {
  _handlers.console(false);

  var blocked = [];
  document.addEventListener('securitypolicyviolation', function (event) { blocked.push(event.effectiveDirective); });

  try {
    var box = document.body.appendChild(document.createElement('div'));
    var link = box.appendChild(document.createElement('a'));
    link.setAttribute('data-e-handler', 'keep');
    link.setAttribute('data-e-handler-id', 'first');
    link.setAttribute('href', 'relative/page');

    var handlers = { keep: function () {} };
    _handlers(handlers).start(box);
    var copy = handlers.keep.first && handlers.keep.first.initialElement;
    T.check('R-HND-6: .start() copies the element', !!copy && copy !== link && copy.getAttribute('data-e-handler-id') === 'first' && copy.ownerDocument !== document, !!copy);
    T.check('R-HND-6: the relative URLs of the copy are the ones of the page', !!copy && copy.href === link.href, copy && copy.href);
    await T.wait(100);
    T.check('R-HND-6: the policy of the page is not violated', blocked.length === 0, blocked);

    var refused = false, known = blocked.length;
    try { document.createElement('div').innerHTML = '<b>text</b>'; }
    catch (e) { refused = true; }
    await T.wait(100);
    T.check('Control: the page requires Trusted Types, and a violation is detected', refused && blocked.slice(known).join() === 'require-trusted-types-for', { refused: refused, blocked: blocked });

    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
