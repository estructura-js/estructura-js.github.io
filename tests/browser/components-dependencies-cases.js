// Components extension: dependencies that could only wait forever inside an orchestration. N-16: a dependency on
// the same step that no element of that step will have as its ID. N-17: a cycle that goes through a coordinator
// other than the component's own one (a coordinator waits for the children and sub-coordinators it has started).
// Components named "slow..." answer late, and /h/<name>/<base64url>/ serves the given HTML (run.js).
(async function () {
  var stage = document.createElement('div');
  document.body.appendChild(stage);
  _components({ origin: '/c/' });

  var states = [];
  _components._registerStateObserver(function (id, state) { states.push(id + ':' + state); });

  function make(html) {
    var holder = document.createElement('div');
    holder.innerHTML = html;
    var el = holder.firstElementChild;
    stage.appendChild(el);
    return el;
  }

  function ran(name) {
    return (window.__ran && window.__ran[name]) || 0;
  }

  function status(id) {
    var inst = _components.get(id);
    return inst && inst.status ? inst.status() : (inst ? 'coordinator' : 'none');
  }

  function statesOf(id) {
    return states.filter(function (entry) { return entry.indexOf(id + ':') === 0; });
  }

  function finished(id) {
    var list = statesOf(id);
    return list.indexOf(id + ':ready') !== -1 || list.indexOf(id + ':failed') !== -1;
  }

  // "ms" is for a computer with little else to do: a busy one has three times longer
  async function waitFor(condition, ms) {
    var start = Date.now();
    while (!condition() && Date.now() - start < ms * 3) { await T.wait(20); }
    return condition();
  }

  async function block(name, fn) {
    try { await fn(); }
    catch (e) { T.check(name, false, { threw: String((e && e.stack) || e) }); }
  }

  // Folder of a component whose HTML is "html"
  function htmlSrc(name, html) {
    return '/h/' + name + '/' + btoa(html).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + '/';
  }

  // Messages of every "error" event (the dependency errors happen while a coordinator creates its children)
  var errorMessages = [];
  var probe = _components(make('<div data-e-component="probe"></div>')).ref();
  var emitterProto = Object.getPrototypeOf(probe.emitter);
  var originalEmit = emitterProto.emit;
  emitterProto.emit = function (event, data) {
    if (event === 'error') { errorMessages.push(String(data && data.message)); }
    return originalEmit.apply(this, arguments);
  };

  function hasError(pattern) {
    return errorMessages.some(function (message) { return pattern.test(message); });
  }

  try {
    // --- N-16: same step, but no element of it will have that ID ---

    await block('N-16: missing element', async function () {
      _components(make('<div data-e-components="n16NoElement" data-e-components-order="n16A+n16Missing"><div data-e-component="n16A" data-e-component-required="n16Missing"></div></div>'));
      await waitFor(function () { return finished('n16NoElement'); }, 1500);
      var result = { child: status('n16A'), coordinator: statesOf('n16NoElement'), ran: ran('n16A') };
      T.check('N-16: a dependency on a name of the same step that has no element fails instead of waiting forever',
        result.child === 'failed' && result.ran === 0 && result.coordinator.indexOf('n16NoElement:failed') !== -1 && hasError(/"n16Missing" is declared in the same step/), result);
    });

    await block('N-16: element with another ID', async function () {
      _components(make('<div data-e-components="n16OtherIdA" data-e-components-order="n16NeedsA+n16MenuA"><div data-e-component="n16NeedsA" data-e-component-required="n16MenuA"></div><div data-e-component="n16MenuA" data-e-component-id="n16_menu_a"></div></div>'));
      _components(make('<div data-e-components="n16OtherIdB" data-e-components-order="n16MenuB+n16NeedsB"><div data-e-component="n16MenuB" data-e-component-id="n16_menu_b"></div><div data-e-component="n16NeedsB" data-e-component-required="n16MenuB"></div></div>'));
      await waitFor(function () { return finished('n16OtherIdA') && finished('n16OtherIdB'); }, 1500);
      var result = { needsA: status('n16NeedsA'), needsB: status('n16NeedsB'), menuA: status('n16_menu_a'), menuB: status('n16_menu_b'), coordinators: statesOf('n16OtherIdA').concat(statesOf('n16OtherIdB')) };
      T.check('N-16: a dependency on a name of the same step whose element sets another ID fails, in either position',
        result.needsA === 'failed' && result.needsB === 'failed' && result.menuA === 'ready' && result.menuB === 'ready' &&
        hasError(/"n16MenuA" is declared in the same step/) && hasError(/"n16MenuB" is declared in the same step/), result);
    });

    await block('N-16: by ID, later in the same step', async function () {
      _components(make('<div data-e-components="n16ById" data-e-components-order="n16Waiter+n16Target"><div data-e-component="n16Waiter" data-e-component-required="n16_target_id"></div><div data-e-component="n16Target" data-e-component-id="n16_target_id"></div></div>'));
      await waitFor(function () { return finished('n16ById'); }, 2000);
      var result = { waiter: status('n16Waiter'), target: status('n16_target_id'), coordinator: statesOf('n16ById'), waiterRan: ran('n16Waiter') };
      T.check('N-16: a dependency by ID on an element listed later in the same step waits for it',
        result.waiter === 'ready' && result.target === 'ready' && result.waiterRan === 1 && result.coordinator.indexOf('n16ById:ready') !== -1, result);
    });

    // --- N-17: cycles through coordinators other than the component's own one ---

    await block('N-17: through a component outside', async function () {
      _components(make('<div data-e-components="n17P" data-e-components-order="slow300N17, n17X"><div data-e-component="slow300N17"></div><div data-e-component="n17X" data-e-component-required="n17Z"></div></div>'));
      var outside = _components(make('<div data-e-component="n17Z" data-e-component-required="n17P"></div>')).ref();
      await waitFor(function () { return finished('n17P') && outside.status() !== 'loading'; }, 3000);
      var result = { child: status('n17X'), outside: outside.status(), coordinator: statesOf('n17P') };
      T.check('N-17: a cycle through a component outside the coordinator (X -> Z -> its coordinator) fails instead of waiting forever',
        result.child === 'failed' && result.outside === 'failed' && result.coordinator.indexOf('n17P:failed') !== -1 &&
        hasError(/Circular dependency: n17X -> n17Z -> n17P -> n17X/), result);
    });

    await block('N-17: coordinator above the own one', async function () {
      var inner = '<div data-e-components="n17S" data-e-components-order="n17Inner"><div data-e-component="n17Inner" data-e-component-required="n17GP"></div></div>';
      _components(make('<div data-e-components="n17GP" data-e-components-order="n17C"><div data-e-component="n17C" data-e-component-src="' + htmlSrc('n17C', inner) + '"></div></div>'));
      await waitFor(function () { return finished('n17GP'); }, 3000);
      var result = { inner: status('n17Inner'), sub: statesOf('n17S'), top: statesOf('n17GP'), innerRan: ran('n17Inner') };
      T.check('N-17: a component that requires a coordinator above its own coordinator fails instead of waiting forever',
        result.inner === 'failed' && result.innerRan === 0 && result.sub.indexOf('n17S:failed') !== -1 && result.top.indexOf('n17GP:failed') !== -1 &&
        hasError(/Circular dependency: n17Inner -> n17GP -> n17S -> n17Inner/), result);
    });

    await block('N-17: across two coordinators', async function () {
      _components(make('<div data-e-components="n17P2" data-e-components-order="slow300P2, n17PX"><div data-e-component="slow300P2"></div><div data-e-component="n17PX" data-e-component-required="n17Q2"></div></div>'));
      _components(make('<div data-e-components="n17Q2" data-e-components-order="slow300Q2, n17QY"><div data-e-component="slow300Q2"></div><div data-e-component="n17QY" data-e-component-required="n17P2"></div></div>'));
      await waitFor(function () { return finished('n17P2') && finished('n17Q2'); }, 3000);
      var result = { px: status('n17PX'), qy: status('n17QY'), p: statesOf('n17P2'), q: statesOf('n17Q2') };
      T.check('N-17: a cycle across two coordinators (each child requires the other coordinator) fails instead of waiting forever',
        result.px === 'failed' && result.qy === 'failed' && result.p.indexOf('n17P2:failed') !== -1 && result.q.indexOf('n17Q2:failed') !== -1 &&
        hasError(/Circular dependency: (n17PX -> n17Q2 -> n17QY -> n17P2 -> n17PX|n17QY -> n17P2 -> n17PX -> n17Q2 -> n17QY)/), result);
    });

    // --- N-22: a cycle that only closes when a coordinator reuses an instance that already exists ---

    await block('N-22: reused instance', async function () {
      // rP waits for its first step (slow) before it reaches rX. Meanwhile rX is started on its own and waits for rP,
      // which does not wait for it yet. In its second step rP reuses that instance, and then each waits for the other.
      var coordinator = make('<div data-e-components="n22P" data-e-components-order="slow300N22, n22X"><div data-e-component="slow300N22"></div><div data-e-component="n22X" data-e-component-required="n22P"></div></div>');
      _components(coordinator);
      await T.wait(50);
      var child = _components(coordinator.querySelector('[data-e-component="n22X"]')).ref();
      await waitFor(function () { return finished('n22P'); }, 3000);
      var result = { child: child.status(), sameInstance: _components.get('n22X') === child, coordinator: statesOf('n22P'), ran: ran('n22X') };
      T.check('N-22: a cycle closed by a coordinator that reuses an existing instance fails instead of waiting forever',
        result.child === 'failed' && result.sameInstance && result.ran === 0 && result.coordinator.indexOf('n22P:failed') !== -1 &&
        hasError(/Circular dependency: n22X -> n22P -> n22X/), result);
    });

    await block('Control: reused instance without cycle', async function () {
      var coordinator = make('<div data-e-components="n22Q" data-e-components-order="slow300N22Q, n22Y"><div data-e-component="slow300N22Q"></div><div data-e-component="n22Y" data-e-component-required="slow300N22Q"></div></div>');
      _components(coordinator);
      await T.wait(50);
      var child = _components(coordinator.querySelector('[data-e-component="n22Y"]')).ref();
      await waitFor(function () { return finished('n22Q'); }, 3000);
      var result = { child: child.status(), sameInstance: _components.get('n22Y') === child, coordinator: statesOf('n22Q'), ran: ran('n22Y') };
      T.check('Control: a coordinator that reuses an instance waiting for an earlier step finishes normally',
        result.child === 'ready' && result.sameInstance && result.ran === 1 && result.coordinator.indexOf('n22Q:ready') !== -1, result);
    });

    // --- Controls: waits through coordinators that are not cycles ---

    await block('Control: waits through coordinators', async function () {
      _components(make('<div data-e-components="ctlFree" data-e-components-order="slow300Free"><div data-e-component="slow300Free"></div></div>'));
      var waiter = _components(make('<div data-e-component="ctlWaiter" data-e-component-required="ctlFree"></div>')).ref();
      _components(make('<div data-e-components="ctlOther" data-e-components-order="slow300Other"><div data-e-component="slow300Other"></div></div>'));
      _components(make('<div data-e-component="ctlExt" data-e-component-required="ctlOther"></div>'));
      _components(make('<div data-e-components="ctlParent" data-e-components-order="ctlKid"><div data-e-component="ctlKid" data-e-component-required="ctlExt"></div></div>'));
      await waitFor(function () { return waiter.status() !== 'loading' && finished('ctlParent'); }, 3000);
      var result = { waiter: waiter.status(), ext: status('ctlExt'), kid: status('ctlKid'), parent: statesOf('ctlParent') };
      T.check('Control: a component that requires a coordinator it is not part of waits for it',
        result.waiter === 'ready', result);
      T.check('Control: a child that requires an outside component, which waits for another coordinator, loads (not a cycle)',
        result.ext === 'ready' && result.kid === 'ready' && result.parent.indexOf('ctlParent:ready') !== -1, result);
    });

    await block('Control: nested coordinator without cycle', async function () {
      var inner = '<div data-e-components="ctlS" data-e-components-order="ctlInner"><div data-e-component="ctlInner" data-e-component-required="ctlSibling"></div></div>';
      _components(make('<div data-e-components="ctlGP" data-e-components-order="ctlSibling, ctlC"><div data-e-component="ctlSibling"></div><div data-e-component="ctlC" data-e-component-src="' + htmlSrc('ctlC', inner) + '"></div></div>'));
      await waitFor(function () { return finished('ctlGP'); }, 3000);
      var result = { inner: status('ctlInner'), sub: statesOf('ctlS'), top: statesOf('ctlGP') };
      T.check('Control: a component of a nested coordinator that requires a component of an earlier step above it loads',
        result.inner === 'ready' && result.sub.indexOf('ctlS:ready') !== -1 && result.top.indexOf('ctlGP:ready') !== -1, result);
    });

    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
