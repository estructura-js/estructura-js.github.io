// Components extension: loads of instances removed from the DOM (H-08.2), waits for dependencies that can never
// be ready (H-08.3), IDs, events and orders named like Object.prototype members (H-08.5a), and component +
// coordinator nodes with an empty data-e-components (H-08.5b). Components named "slow..." answer late (run.js).
(async function () {
  var stage = document.createElement('div');
  document.body.appendChild(stage);
  _components({ origin: '/c/' });

  // Every state change, as "id:state"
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

  function count(list, value) {
    return list.filter(function (entry) { return entry === value; }).length;
  }

  function styleInjected(name) {
    return [].some.call(document.head.querySelectorAll('style'), function (style) { return style.textContent === '/* ' + name + ' */'; });
  }

  async function waitFor(condition, ms) {
    var start = Date.now();
    while (!condition() && Date.now() - start < ms) { await T.wait(20); }
    return condition();
  }

  // A failed block is reported as a failed check instead of stopping the page
  async function block(name, fn) {
    try { await fn(); }
    catch (e) { T.check(name, false, { threw: String((e && e.stack) || e) }); }
  }

  // Messages of every "error" event emitted by the instances (the dependency errors happen while the
  // coordinator creates its children, before a listener can be added)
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
    // --- H-08.2: loads of instances that left the DOM ---

    await block('H-08.2: removed while loading', async function () {
      var el = make('<div data-e-component="slow300A"></div>');
      var inst = _components(el).ref();
      var events = [], callbacks = [];
      inst.on('ready', function () { events.push('ready'); });
      inst.on('error', function (err) { events.push('error ' + (err && err.message)); });
      inst.start(function () { callbacks.push('ready'); }, function (err) { callbacks.push('failure ' + (err && err.type)); });
      await T.wait(100);
      stage.removeChild(el);
      await T.wait(1300); // its three resources (3 x 300 ms) would have arrived by now
      var result = { ran: ran('slow300A'), html: el.innerHTML, style: styleInjected('slow300A'), get: typeof _components.get('slow300A'), status: inst.status(), states: statesOf('slow300A'), events: events, callbacks: callbacks };
      T.check('H-08.2: a component removed while it loads does not run its JS, apply its CSS or fill its element',
        result.ran === 0 && result.html === '' && !result.style && result.get === 'undefined', result);
      T.check('H-08.2: a component removed while it loads does not become ready or emit events',
        result.status === 'pending' && result.states.indexOf('slow300A:ready') === -1 && result.events.length === 0, result);
      T.check('H-08.2: the start() callbacks of a removed component receive a "destroyed" error, once',
        callbacks.length === 1 && callbacks[0] === 'failure destroyed', result);

      var dependent = make('<div data-e-component="needsRemoved" data-e-component-required="slow300A"></div>');
      var dependentInst = _components(dependent).ref();
      await T.wait(300);
      var after = { status: dependentInst.status(), ran: ran('needsRemoved') };
      T.check('H-08.2: a component that requires a removed component does not take it as ready',
        after.status === 'failed' && after.ran === 0, after);

      var again = make('<div data-e-component="slow300A"></div>');
      var againInst = _components(again).ref();
      await waitFor(function () { return againInst.status() === 'ready'; }, 2000);
      var reloaded = { status: againInst.status(), ran: ran('slow300A'), html: again.innerHTML, style: styleInjected('slow300A') };
      T.check('Control: the component loads normally after a removed instance of it',
        reloaded.status === 'ready' && reloaded.ran === 1 && reloaded.html === '<b>slow300A</b>' && reloaded.style, reloaded);
    });

    await block('H-08.2: same ID created again', async function () {
      var first = make('<div data-e-component="slow300B" data-e-component-id="sameId"></div>');
      _components(first);
      await T.wait(100);
      stage.removeChild(first);
      await T.wait(30);
      var second = make('<div data-e-component="slow900B" data-e-component-id="sameId"></div>');
      var inst = _components(second).ref();
      var received = [];
      inst.on('ping', function (data) { received.push(data); });
      _components.emit('sameId', 'ping', 1);
      await T.wait(1300); // the first one would have finished (3 x 300 ms), the second one not yet (3 x 900 ms)
      var mid = { status: inst.status(), firstRan: ran('slow300B'), received: received.slice() };
      await waitFor(function () { return inst.status() === 'ready'; }, 3000);
      var end = { status: inst.status(), secondRan: ran('slow900B'), received: received.slice(), states: statesOf('sameId') };
      T.check('H-08.2: a removed instance does not mark the new instance with its ID as ready',
        mid.status === 'loading' && mid.firstRan === 0, { mid: mid, end: end });
      T.check('H-08.2: a removed instance does not take the events queued for the new instance with its ID',
        end.status === 'ready' && end.secondRan === 1 && end.received.length === 1 && end.received[0] === 1, { mid: mid, end: end });
    });

    await block('H-08.2: fallback removed while loading', async function () {
      var el = make('<div data-e-component="throws" data-e-component-id="fallbackGone" data-e-component-fallback="slow300Fb"></div>');
      var inst = _components(el).ref();
      var callbacks = [];
      inst.start(function () { callbacks.push('ready'); }, function (err) { callbacks.push('failure ' + (err && err.type)); });
      var inFallback = await waitFor(function () { return statesOf('fallbackGone').indexOf('fallbackGone:loading-fallback') !== -1; }, 2000);
      await T.wait(50);
      stage.removeChild(el);
      await T.wait(1300);
      var result = { inFallback: inFallback, ran: ran('slow300Fb'), html: el.innerHTML, get: typeof _components.get('fallbackGone'), states: statesOf('fallbackGone'), callbacks: callbacks };
      T.check('H-08.2: a fallback removed while it loads is discarded too, and start() receives a "destroyed" error',
        result.inFallback && result.ran === 0 && result.get === 'undefined' && result.states.indexOf('fallbackGone:ready') === -1 &&
        callbacks.length === 1 && callbacks[0] === 'failure destroyed', result);
    });

    await block('H-08.2: removed coordinator', async function () {
      var co = make('<div data-e-components="coGone" data-e-components-order="slow300G1, g2"><div data-e-component="slow300G1"></div><div data-e-component="g2"></div></div>');
      _components(co);
      await T.wait(100);
      stage.removeChild(co);
      await T.wait(1300);
      var result = { firstRan: ran('slow300G1'), secondRan: ran('g2'), second: typeof _components.get('g2'), states: statesOf('coGone') };
      T.check('H-08.2: a coordinator removed while it loads does not start its following steps or become ready',
        result.firstRan === 0 && result.secondRan === 0 && result.second === 'undefined' && result.states.indexOf('coGone:ready') === -1, result);
    });

    await block('Control: removed child', async function () {
      var co = make('<div data-e-components="coKeep" data-e-components-order="slow300K1, k2"><div data-e-component="slow300K1" data-e-component-required="true"></div><div data-e-component="k2"></div></div>');
      _components(co);
      await T.wait(100);
      co.removeChild(co.firstElementChild);
      await waitFor(function () { return statesOf('coKeep').length > 1; }, 2000);
      var result = { states: statesOf('coKeep'), secondRan: ran('k2') };
      T.check('Control: a coordinator continues when one of its children (even a required one) is removed while loading',
        result.states.indexOf('coKeep:ready') !== -1 && result.secondRan === 1, result);
    });

    await block('Control: shared resource', async function () {
      var a = make('<div data-e-component="slow300S" data-e-component-id="shareA"></div>');
      var b = make('<div data-e-component="slow300S" data-e-component-id="shareB"></div>');
      _components(a);
      var instB = _components(b).ref();
      await T.wait(100);
      stage.removeChild(a);
      await waitFor(function () { return instB.status() === 'ready'; }, 2000);
      var result = { status: instB.status(), ran: ran('slow300S'), html: b.innerHTML, removedHtml: a.innerHTML, style: styleInjected('slow300S') };
      T.check('Control: when one of two components that share a resource is removed, the other one still loads it',
        result.status === 'ready' && result.ran === 1 && result.html === '<b>slow300S</b>' && result.style, result);
    });

    // --- H-08.3: dependencies that can never be ready ---

    await block('H-08.3: later step', async function () {
      _components(make('<div data-e-components="coLater" data-e-components-order="laterA, laterB"><div data-e-component="laterA" data-e-component-required="laterB"></div><div data-e-component="laterB"></div></div>'));
      await waitFor(function () { return statesOf('coLater').length > 1; }, 1000);
      var result = { laterA: status('laterA'), states: statesOf('coLater'), laterB: ran('laterB') };
      T.check('H-08.3: a dependency declared in a later step makes the component fail instead of waiting forever',
        result.laterA === 'failed' && result.states.indexOf('coLater:failed') !== -1 && hasError(/"laterB" is declared in a later step/), result);
    });

    await block('H-08.3: circular', async function () {
      _components(make('<div data-e-components="coCycle" data-e-components-order="cyA+cyB"><div data-e-component="cyA" data-e-component-required="cyB"></div><div data-e-component="cyB" data-e-component-required="cyA"></div></div>'));
      await waitFor(function () { return statesOf('coCycle').length > 1; }, 1000);
      var result = { cyA: status('cyA'), cyB: status('cyB'), states: statesOf('coCycle') };
      T.check('H-08.3: a circular dependency makes the components fail instead of waiting forever',
        result.cyA === 'failed' && result.cyB === 'failed' && result.states.indexOf('coCycle:failed') !== -1 && hasError(/Circular dependency: cyB -> cyA -> cyB/), result);

      var self = _components(make('<div data-e-component="selfDep" data-e-component-required="selfDep"></div>')).ref();
      await T.wait(50);
      var own = { status: self.status(), ran: ran('selfDep') };
      T.check('H-08.3: a component that requires itself fails',
        own.status === 'failed' && own.ran === 0 && hasError(/Circular dependency: selfDep -> selfDep/), own);

      _components(make('<div data-e-components="coParent" data-e-components-order="needsParent"><div data-e-component="needsParent" data-e-component-required="coParent"></div></div>'));
      await waitFor(function () { return statesOf('coParent').length > 1; }, 1000);
      var parent = { child: status('needsParent'), states: statesOf('coParent'), ran: ran('needsParent') };
      T.check('H-08.3: a component that requires its own coordinator fails (the coordinator waits for it)',
        parent.child === 'failed' && parent.ran === 0 && parent.states.indexOf('coParent:failed') !== -1 && hasError(/Circular dependency: needsParent -> coParent -> needsParent/), parent);
    });

    await block('H-08.3: dependency destroyed', async function () {
      _components(make('<div data-e-component="slow300Gate"></div>'));
      var middle = make('<div data-e-component="midDep" data-e-component-required="slow300Gate"></div>');
      _components(middle);
      var top = _components(make('<div data-e-component="topDep" data-e-component-required="midDep"></div>')).ref();
      await T.wait(100);
      stage.removeChild(middle);
      await T.wait(1300); // the gate (3 x 300 ms) is ready by now
      var result = { top: top.status(), topRan: ran('topDep'), middleRan: ran('midDep'), gate: status('slow300Gate') };
      T.check('H-08.3: a component fails when a dependency it waits for is destroyed before it is ready',
        result.top === 'failed' && result.topRan === 0 && result.middleRan === 0 && hasError(/"midDep" was destroyed before it was ready/), result);
    });

    await block('H-08.3: earlier step without that ID', async function () {
      _components(make('<div data-e-components="coEarlier" data-e-components-order="earlyName, earlyUser"><div data-e-component="earlyName" data-e-component-id="early_id"></div><div data-e-component="earlyUser" data-e-component-required="earlyName"></div></div>'));
      await waitFor(function () { return statesOf('earlyUser').length > 1; }, 1000);
      var result = { earlyUser: status('earlyUser'), earlyName: status('early_id'), states: statesOf('earlyUser') };
      T.check('H-08.3: a dependency named after an earlier step with no component of that ID fails ("required" uses IDs)',
        result.earlyUser === 'failed' && result.earlyName === 'ready' && hasError(/"earlyName" is declared in an earlier step/), result);
    });

    await block('H-08.3: dependency fails', async function () {
      _components(make('<div data-e-component="slow200Throws" data-e-component-id="depFails"></div>'));
      _components(make('<div data-e-component="waitsFailing" data-e-component-required="depFails"></div>'));
      await waitFor(function () { return status('depFails') === 'failed'; }, 2000);
      await T.wait(50);
      var result = { failedNotices: count(states, 'waitsFailing:failed'), status: status('waitsFailing') };
      T.check('H-08.3: a component whose dependency fails fails once (its wait ends before it is notified)',
        result.status === 'failed' && result.failedNotices === 1, result);
    });

    await block('H-08.3: ready from cache', async function () {
      _components(make('<div data-e-component="baseR"></div>'));
      _components(make('<div data-e-component="cardR" data-e-component-id="cardR1"></div>'));
      await waitFor(function () { return status('baseR') === 'ready' && status('cardR1') === 'ready'; }, 2000);
      var second = _components(make('<div data-e-component="cardR" data-e-component-id="cardR2" data-e-component-required="baseR"></div>')).ref();
      await T.wait(50);
      var result = { readyNotices: count(states, 'cardR2:ready'), status: second.status() };
      T.check('H-08.3: a cached component whose dependency is ready becomes ready once',
        result.status === 'ready' && result.readyNotices === 1, result);
    });

    await block('Control: dependencies in the same or an earlier step', async function () {
      _components(make('<div data-e-components="coSame" data-e-components-order="okA+okB, okD+okC"><div data-e-component="okA"></div><div data-e-component="okB" data-e-component-required="okA"></div><div data-e-component="okC"></div><div data-e-component="okD" data-e-component-required="okC"></div></div>'));
      _components(make('<div data-e-components="coById" data-e-components-order="layoutX+menuX, panelX"><div data-e-component="layoutX"></div><div data-e-component="menuX" data-e-component-id="left_menu_x"></div><div data-e-component="panelX" data-e-component-required="left_menu_x"></div></div>'));
      await waitFor(function () { return statesOf('coSame').indexOf('coSame:ready') !== -1 && statesOf('coById').indexOf('coById:ready') !== -1; }, 2000);
      var result = { okA: status('okA'), okB: status('okB'), okC: status('okC'), okD: status('okD'), coSame: statesOf('coSame'), panelX: status('panelX'), coById: statesOf('coById') };
      T.check('Control: a dependency in the same step still works, in either position (okA+okB, okD+okC)',
        result.okA === 'ready' && result.okB === 'ready' && result.okC === 'ready' && result.okD === 'ready' && result.coSame.indexOf('coSame:ready') !== -1, result);
      T.check('Control: a dependency on an earlier step, by its ID, still works',
        result.panelX === 'ready' && result.coById.indexOf('coById:ready') !== -1, result);
    });

    // --- H-08.5a: keys named like Object.prototype members ---

    await block('H-08.5a: lookups', async function () {
      var result = { getToString: typeof _components.get('toString'), getConstructor: typeof _components.get('constructor'), orderValueOf: typeof _components.order('valueOf') };
      T.check('H-08.5a: _components.get() and _components.order() do not return Object.prototype members',
        result.getToString === 'undefined' && result.getConstructor === 'undefined' && result.orderValueOf === 'undefined', result);
    });

    await block('H-08.5a: component named toString', async function () {
      var inst = _components(make('<div data-e-component="toString"></div>')).ref();
      await waitFor(function () { return inst.status() === 'ready'; }, 1000);
      var result = { id: inst.id, status: inst.status(), registered: _components.get('toString') === inst };
      T.check('H-08.5a: a component named "toString" keeps its ID and loads',
        result.id === 'toString' && result.status === 'ready' && result.registered, result);

      var received = [], threw = null;
      try {
        inst.on('constructor', function (data) { received.push(data); });
        inst.on('hasOwnProperty', function (data) { received.push(data); });
        inst.emit('constructor', 1);
        inst.emit('hasOwnProperty', 2);
      } catch (e) { threw = String(e); }
      T.check('H-08.5a: events named "constructor" or "hasOwnProperty" can be listened to and emitted',
        threw === null && received.join() === '1,2', { threw: threw, received: received });
    });

    await block('H-08.5a: orders', async function () {
      _components.order('valueOf', 'html');
      var el = make('<div data-e-component="aliasProto" data-e-component-order="valueOf"></div>');
      var inst = _components(el).ref();
      await waitFor(function () { return inst.status() === 'ready'; }, 1000);
      var alias = { status: inst.status(), html: el.innerHTML, ran: ran('aliasProto') };
      T.check('H-08.5a: an order alias named "valueOf" is applied',
        alias.status === 'ready' && alias.html === '<b>aliasProto</b>' && alias.ran === 0, alias);

      var results = Object.create(null); // a plain object would take "__proto__" as its prototype
      ['constructor', '__proto__', 'unknownOrder'].forEach(function (name) {
        var entry = results[name] = { threw: null };
        try { entry.inst = _components(make('<div data-e-component="ord' + name.replace(/_/g, '') + '" data-e-component-order="' + name + '"></div>')).ref(); }
        catch (e) { entry.threw = String(e); }
      });
      await T.wait(300);
      Object.keys(results).forEach(function (name) {
        results[name].status = results[name].inst ? results[name].inst.status() : 'none';
        delete results[name].inst;
      });
      T.check('H-08.5a: orders named "constructor" or "__proto__" behave like any other unknown name',
        results.constructor.threw === null && results.__proto__.threw === null &&
        results.constructor.status === results.unknownOrder.status && results.__proto__.status === results.unknownOrder.status, results);
    });

    await block('H-08.5a: queue', async function () {
      _components.emit('constructor', 'hello', 7);
      var inst = _components(make('<div data-e-component="queueProto" data-e-component-id="constructor"></div>')).ref();
      var received = [];
      inst.on('hello', function (data) { received.push(data); });
      await waitFor(function () { return inst.status() === 'ready'; }, 1000);
      var result = { id: inst.id, status: inst.status(), received: received };
      T.check('H-08.5a: events queued for the ID "constructor" are delivered when it is ready',
        result.id === 'constructor' && result.status === 'ready' && received.join() === '7', result);
    });

    // --- H-08.5b: component + coordinator with an empty data-e-components ---

    await block('H-08.5b', async function () {
      _components(make('<div data-e-components="coDualEmpty" data-e-components-order="dualEmpty"><div data-e-component="dualEmpty" data-e-components data-e-components-order="inner_dualEmpty"></div></div>'));
      _components(make('<div data-e-components="coDualNamed" data-e-components-order="dualNamed"><div data-e-component="dualNamed" data-e-components="dualNamedCoord" data-e-components-order="inner_dualNamed"></div></div>'));
      await waitFor(function () { return ran('inner_dualEmpty') > 0 && ran('inner_dualNamed') > 0; }, 1500);
      var result = { innerOfEmpty: ran('inner_dualEmpty'), coDualEmpty: statesOf('coDualEmpty'), innerOfNamed: ran('inner_dualNamed'), dualNamedCoord: statesOf('dualNamedCoord') };
      T.check('H-08.5b: a child that is a component and a coordinator with an empty data-e-components starts its coordinator',
        result.innerOfEmpty === 1 && result.coDualEmpty.indexOf('coDualEmpty:ready') !== -1, result);
      T.check('Control: a child that is a component and a named coordinator starts its coordinator',
        result.innerOfNamed === 1 && result.dualNamedCoord.indexOf('dualNamedCoord:ready') !== -1, result);

      var lone = make('<div data-e-components data-e-components-order="loneChild"><div data-e-component="loneChild"></div></div>');
      var ref = _components(lone).ref();
      await T.wait(300);
      T.check('Control: _components(element) still needs a non-empty data-e-components to start a coordinator',
        ref === undefined && ran('loneChild') === 0, { ref: typeof ref, ran: ran('loneChild') });
    });

    // Last: the reset destroys every instance of the page and removes the state observers
    await block('H-08.2: resetCache', async function () {
      var el = make('<div data-e-component="slow300R"></div>');
      var inst = _components(el).ref();
      var callbacks = [];
      inst.start(function () { callbacks.push('ready'); }, function (err) { callbacks.push('failure ' + (err && err.type)); });
      _components(make('<div data-e-components="coReset" data-e-components-order="slow300R2, r3"><div data-e-component="slow300R2"></div><div data-e-component="r3"></div></div>'));
      await T.wait(100);
      _components.resetCache();
      var after = [];
      _components._registerStateObserver(function (id, state) { after.push(id + ':' + state); });
      await T.wait(1300);
      var result = { ran: ran('slow300R'), html: el.innerHTML, coordinatorChildRan: ran('slow300R2'), nextStepRan: ran('r3'), nextStep: typeof _components.get('r3'), statesAfterReset: after, callbacks: callbacks };
      T.check('H-08.2: _components.resetCache() discards the loads in progress: no JS runs, no state is written, no step starts',
        result.ran === 0 && result.html === '' && result.coordinatorChildRan === 0 && result.nextStepRan === 0 && result.nextStep === 'undefined' &&
        after.length === 0 && callbacks.join() === 'failure destroyed', result);
    });

    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
