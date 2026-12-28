// CMP-8: the policy that the documentation of Components gives as the minimum is enough to load a component.
(async function () {
  var blocked = [];
  document.addEventListener('securitypolicyviolation', function (event) {
    // Not the icon of the page, which Firefox asks for on its own
    if (!/\/favicon\.ico$/.test(event.blockedURI)) { blocked.push(event.effectiveDirective); }
  });

  try {
    var element = document.createElement('div');
    element.setAttribute('data-e-component', 'policy');
    document.body.appendChild(element);
    var styles = document.querySelectorAll('style, link').length;
    var instance = _components(element, { origin: '/c/' }).ref();
    for (var i = 0; i < 60 && instance.status() !== 'ready' && instance.status() !== 'failed'; i++) { await T.wait(50); }

    T.check('CMP-8: a component loads its HTML and JS under the documented policy', instance.status() === 'ready' && element.innerHTML === '<b>policy</b>' && window.__ran && window.__ran.policy === 1, { status: instance.status(), html: element.innerHTML });
    T.check('CMP-8: its CSS is inserted', document.querySelectorAll('style, link').length === styles + 1, document.querySelectorAll('style, link').length - styles);
    T.check('CMP-8: the policy is not violated', blocked.length === 0, blocked);

    var image = document.body.appendChild(document.createElement('img'));
    image.src = '/not-allowed.png';
    await T.wait(100);
    T.check('Control: a violation is detected', blocked.join() === 'img-src', blocked);
    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
