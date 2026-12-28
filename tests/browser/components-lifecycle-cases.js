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

  // "ms" is for a computer with little else to do: a busy one has three times longer
  async function waitFor(condition, ms) {
    var start = Date.now();
    while (!condition() && Date.now() - start < ms * 3) { await T.wait(20); }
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
    // A component can throw a value that cannot be read (Y-CMP-1)
    if (event === 'error') { try { errorMessages.push(String(data && data.message)); } catch (e) { errorMessages.push('unreadable'); } }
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

    // --- Listeners, failures and calls that cannot start anything ---

    // resetCache(), above, has removed the observers
    _components._registerStateObserver(function (id, state) { states.push(id + ':' + state); });

    // Runs fn with the console captured: [{ type, text }]
    async function captured(fn) {
      var saved = { warn: console.warn, error: console.error }, messages = [];
      ['warn', 'error'].forEach(function (type) {
        console[type] = function () { messages.push({ type: type, text: [].slice.call(arguments).map(String).join(' ') }); };
      });
      try { await fn(); }
      finally { console.warn = saved.warn; console.error = saved.error; }
      return messages;
    }

    await block('CMP-1: listeners that throw', async function () {
      var added = [];
      function on_loading(id, state) {
        if (state !== 'loading' || !/^cmp1_/.test(id)) { return; }
        ['ready', 'error'].forEach(function (event) {
          _components.get(id).on(event, function () { added.push(id + ' ' + event); throw new Error('in the listener'); });
        });
      }
      _components._registerStateObserver(on_loading);
      var messages = await captured(async function () {
        _components(make('<div data-e-components="cmp1co" data-e-components-order="cmp1_a, cmp1_b, cmp1_c">' +
          '<i data-e-component="cmp1_a" data-e-component-order="html"></i>' +
          '<i data-e-component="cmp1_b" data-e-component-src="/none/"></i>' +
          '<i data-e-component="cmp1_c"></i></div>'));
        await waitFor(function () { return count(states, 'cmp1co:ready'); }, 5000);
      });
      var texts = messages.map(function (message) { return message.text; });
      var result = { states: statesOf('cmp1co'), added: added, texts: texts };
      T.check('CMP-1: a "ready" or "error" listener that throws does not stop the coordinator',
        count(states, 'cmp1co:ready') === 1 && added.join() === 'cmp1_a ready,cmp1_b error,cmp1_c ready', result);
      T.check('CMP-1: the error of the listener is in the console, and it is not taken for one of the resource',
        texts.filter(function (text) { return /in the listener/.test(text); }).length === 3 && !texts.some(function (text) { return /Non-critical.*in the listener/.test(text); }), result);
      T.check('CMP-2: a component that fails says its ID and the file in the console',
        messages.some(function (message) { return message.type === 'error' && /"cmp1_b" failed\. .*\/none\/\.js/.test(message.text) && message.text.split('/none/.js').length === 2; }), result);
      _components._unregisterStateObserver(on_loading);
    });

    await block('Y-CMP-1: JS that throws a value without text', async function () {
      var results = {}, names = ['throwsNoText', 'throwsUnreadable'];
      for (var i = 0; i < names.length; i++) {
        var name = names[i], id = 'ycmp1_' + i, again;
        var messages = await captured(async function () {
          _components(make('<div data-e-components="' + id + '" data-e-components-order="' + name + ', fbk">' +
            '<i data-e-component="' + name + '" data-e-component-id="' + id + '_a" data-e-component-order="js">kept</i><i data-e-component="fbk" data-e-component-id="' + id + '_b"></i></div>'));
          make('<div data-e-component="' + name + '" data-e-component-id="' + id + '_c" data-e-component-order="js" data-e-component-fallback="fbk"></div>');
          _components(stage.lastElementChild);
          await waitFor(function () { return count(states, id + ':ready') && _components.get(id + '_c').status() !== 'loading'; }, 5000);
          await waitFor(function () { return _components.get(id + '_c').status() === 'ready'; }, 5000);
          // The failed file left the cache: the component can be tried again
          again = _components(make('<div data-e-component="' + name + '" data-e-component-id="' + id + '_d" data-e-component-order="js"></div>'));
          await waitFor(function () { return status(id + '_d') === 'failed'; }, 5000);
        });
        results[name] = [status(id + '_a'), status(id + '_b'), status(id + '_c'), !!(again && again.ref), status(id + '_d'), count(states, id + ':ready'),
          messages.filter(function (message) { return message.text.indexOf('"' + id) !== -1; }).length];
      }
      T.check('Y-CMP-1: the component fails, its coordinator goes on, its fallback is loaded, and it can be tried again',
        names.every(function (name) { return results[name].join() === 'failed,ready,ready,true,failed,1,3'; }), results);
    });

    await block('Y-CMP-2: a coordinator without a name inside another one', async function () {
      var messages = await captured(async function () {
        var holder = make('<div><div data-e-components="ycmp2" data-e-components-order="fbk"><i data-e-component="fbk" data-e-component-id="ycmp2_a"></i>' +
          '<div data-e-components data-e-components-order="fbk"><i data-e-component="fbk" data-e-component-id="ycmp2_b"></i></div></div></div>');
        _components.scan(holder);
        await waitFor(function () { return status('ycmp2_b') === 'ready'; }, 5000);
        _components.scan(holder);
      });
      T.check('Y-CMP-2: scan() leaves it to the coordinator above, without saying that nothing was started', status('ycmp2_b') === 'ready' && messages.length === 0, messages);

      // The ones that no coordinator starts: alone, inside one that is not in the scanned part, and added to one that has
      // finished. The second one, inside another one without a name, is started by it (X-CMP-8)
      var counts = [];
      async function scanned(html, select) {
        var holder = make(html), found = await captured(async function () { _components.scan(select ? holder.querySelector(select) : holder); });
        counts.push(found.filter(function (message) { return /nothing was started/.test(message.text); }).length);
        return holder;
      }
      await scanned('<div><div data-e-components><i data-e-component="fbk" data-e-component-id="ycmp2_c"></i></div></div>');
      await scanned('<div><div data-e-components="ycmp2d" data-e-components-order="fbk"><i data-e-component="fbk" data-e-component-id="ycmp2_d"></i><div data-e-components><div data-e-components></div></div></div></div>');
      await waitFor(function () { return count(states, 'ycmp2d:ready'); }, 5000);
      await scanned('<div><div data-e-components="ycmp2e"><section><div data-e-components></div></section></div></div>', 'section');
      messages = await captured(async function () {
        _components.get('ycmp2d').element.appendChild(document.createElement('div')).setAttribute('data-e-components', '');
        _components.scan(_components.get('ycmp2d').element.parentNode);
      });
      counts.push(messages.length);
      T.check('Control: when nobody starts it, scan() says it', status('ycmp2_c') === 'none' && counts.join() === '1,0,1,1', counts);
    });

    await block('CMP-3: content of a component that fails', async function () {
      var el = make('<div data-e-component="cmp3" data-e-component-required="nowhere"><button>x</button></div>'), button = el.firstChild;
      var missing = make('<div data-e-component="cmp3c" data-e-component-src="/none/" data-e-component-order="js"><input></div>'), input = missing.firstChild;
      var changed = make('<div data-e-component="throws" data-e-component-id="cmp3b" data-e-component-order="html, js"><u>old</u></div>');
      input.value = 'typed';
      await captured(async function () {
        _components(el);
        _components(missing);
        _components(changed);
        await waitFor(function () { return status('cmp3b') === 'failed' && status('cmp3c') === 'failed'; }, 5000);
      });
      T.check('CMP-3: an element that nothing has changed keeps its nodes', status('cmp3') === 'failed' && el.firstChild === button, status('cmp3'));
      T.check('CMP-3: also after a request that fails', status('cmp3c') === 'failed' && missing.firstChild === input && input.value === 'typed', [status('cmp3c'), missing.innerHTML]);
      T.check('Control: one that got its HTML recovers its content', changed.innerHTML === '<u>old</u>', changed.innerHTML);
    });

    await block('CMP-4: on, off and once', async function () {
      var inst = _components(make('<div data-e-component="cmp4" data-e-component-order="html"></div>')).ref(), log = [], started = [];
      inst.start(function () { started.push('ready'); });
      inst.off('ready');
      var messages = await captured(async function () {
        await waitFor(function () { return inst.status() === 'ready'; }, 5000);
        inst.on('a', function () { log.push('on'); });
        inst.once('a', function () { log.push('once'); });
        inst.off('a');
        inst.emit('a');
        inst.on('b', function () { throw new Error('one'); });
        inst.on('b', function () { log.push('two'); });
        _components.emit('cmp4', 'b');
        inst.on('c');
        inst.once('c', 5);
        inst.emit('c');
      });
      var times = [], kept = function () { times.push('on'); }, removed = function () { times.push('removed'); };
      inst.once('d', function () { times.push('once'); });
      inst.on('d', kept);
      inst.on('d', removed);
      inst.once('d', removed);
      inst.off('d', removed);
      inst.emit('d');
      inst.emit('d');
      T.check('REP-3: a once() listener runs one time, and off() with a callback removes only that one', times.join() === 'once,on,on', times);
      T.check('CMP-4: off() without a callback removes every listener, and not the callbacks of start()', log.join() === 'two' && started.join() === 'ready', { log: log, started: started });
      T.check('CMP-4: a listener that is not a function is reported when it is added', messages.filter(function (message) { return /not a function/.test(message.text); }).length === 2, messages);
    });

    await block('CMP-5, CMP-6: configuration', async function () {
      var before = JSON.stringify(_components({}).config());
      var messages = await captured(function () {
        _components(document.querySelectorAll('div'));
        _components(window);
        _components(new (function Options() { this.origin = '/x/'; })());
        _components({ orign: '/x/' });
        _components({}).config().files.js = 'changed';
      });
      var after = JSON.stringify(_components({}).config());
      T.check('CMP-5: only a plain object with known options changes the configuration', before === after && messages.length === 4, { before: before, after: after, messages: messages });

      // What the caller keeps, and the public options of an instance, are not the configuration itself
      var previous = _components({}).config(), list = ['https://a.example'], files = { css: '.css', html: '.html', js: '.js' };
      _components({ allowedOrigins: list, files: files });
      list.push('https://b.example');
      files.js = 'changed';
      var own = _components(make('<div data-e-component="cmp5" data-e-component-order="html"></div>')).ref();
      own.options.files.css = 'changed';
      var kept = _components({}).config();
      _components({ allowedOrigins: previous.allowedOrigins, files: previous.files });
      T.check('CMP-5: the configuration keeps copies of the lists and maps that it receives and gives', kept.allowedOrigins.join() === 'https://a.example' && JSON.stringify(kept.files) === '{"css":".css","html":".html","js":".js"}' &&
        JSON.stringify(_components({}).config()) === before, { kept: kept, after: _components({}).config() });

      var timeouts = [], started = 0, send = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function () { timeouts.push(this.timeout); return send.apply(this, arguments); };
      function start(attribute, options) {
        return _components(make('<div data-e-component="cmp6" data-e-component-src="/c/cmp6_' + (started++) + '/" data-e-component-order="html"' + attribute + '></div>'), options).ref();
      }
      messages = await captured(async function () {
        start(' data-e-component-timeout="0"');
        start('', { timeout: 0 });
        start(' data-e-component-timeout="2500"');
        start(' data-e-component-timeout="5s"');
        start('', { timeout: 'x' });
        var brief = [start(' data-e-component-timeout="0.5"'), start('', { timeout: 1.2 })];
        // Their requests end at once (1 and 2 ms), in time or not: what they report stays in this block
        await waitFor(function () { return brief.every(function (inst) { return inst.status() === 'ready'; }); }, 5000);
      });
      var invalid = messages.filter(function (message) { return /Invalid timeout/.test(message.text); }).length;
      T.check('CMP-6: 0 is no limit in the attribute and in the option, and an invalid value keeps the global one', timeouts.slice(0, 5).join() === '0,0,2500,10000,10000' && invalid === 2, { timeouts: timeouts, invalid: invalid });
      T.check('CMP-6: a decimal is rounded up, so that only 0 means no limit', timeouts.slice(5).join() === '1,2', timeouts);

      // The global one is checked when it is set
      var rejected = await captured(function () {
        _components({ timeout: '10s' });
        _components({ timeout: null });
        _components({ timeout: -1 });
      });
      var unchanged = _components({}).config().timeout;
      _components({ timeout: ' 2500.5 ' });
      var normalized = _components({}).config().timeout;
      timeouts = [];
      var later = await captured(function () {
        start('');
        start(' data-e-component-timeout=""');
      });
      XMLHttpRequest.prototype.send = send;
      _components({ timeout: previous.timeout });
      T.check('CMP-6: an invalid global timeout is rejected with one warning when it is set, and a valid one is kept as a number',
        rejected.length === 3 && rejected.every(function (message) { return /Invalid global timeout/.test(message.text); }) && unchanged === 10000 && normalized === 2501 &&
        timeouts.join() === '2501,2501' && !later.some(function (message) { return /Invalid/.test(message.text); }) && JSON.stringify(_components({}).config()) === before,
        { rejected: rejected, unchanged: unchanged, normalized: normalized, timeouts: timeouts, later: later });
    });

    await block('CMP-7: calls that start nothing', async function () {
      var messages = await captured(async function () {
        _components(null);
        _components(make('<div></div>'));
        _components(make('<div data-e-components="cmp7" data-e-components-order="cmp7_a, misspelled"><i data-e-component="cmp7_a"></i></div>'));
        await waitFor(function () { return count(states, 'cmp7:ready'); }, 5000);
        // Numbers in descending order: the oldest ID is not the first key of an object
        for (var i = 0; i < 1010; i++) { _components.emit(String(5000 - i), 'x'); }
        _components.emit('4990', 'x');
      });
      var texts = messages.map(function (message) { return message.text; });
      T.check('CMP-7: each one is reported, and the queues of unknown IDs have a limit',
        texts.length === 13 && /Expected an element/.test(texts[0]) && /has no "data-e-component"/.test(texts[1]) && /"misspelled" is in the order of the coordinator "cmp7"/.test(texts[2]) && /Limit of IDs.*"5000"\.$/.test(texts[3]) && /"4991"\.$/.test(texts[12]), texts.slice(0, 5).concat(texts.length));

      // An empty data-e-components is an attribute that the element has
      var empty = make('<div><div data-e-components data-e-components-order="cmp7_a"></div></div>');
      messages = await captured(function () { _components.scan(empty); });
      stage.removeChild(empty);
      T.check('CMP-7: an element with an empty data-e-components is told that it needs a value', messages.length === 1 && /no non-empty "data-e-components"/.test(messages[0].text), messages);

      // The limit is for the IDs without a component. The 1000 that are queued above do not take the queue of a
      // component that is loading, and the components that get those IDs receive what was sent to them, except the oldest
      // ones, which left their place to the last ones
      var many = make('<div></div>'), html = '', early = [], received = 0, known = 0;
      for (var n = 0; n < 150; n++) { html += '<i data-e-component="cmp7_many" data-e-component-id="' + (5000 - n) + '" data-e-component-order="html"></i>'; }
      many.innerHTML = html;
      messages = await captured(async function () {
        var real = _components(make('<div data-e-component="cmp7_real" data-e-component-order="html"></div>')).ref();
        real.on('early', function (data) { early.push(data); });
        _components.emit('cmp7_real', 'early', 'real');
        [].forEach.call(many.children, function (child) {
          var inst = _components(child).ref();
          inst.on('x', function () { known++; });
          inst.on('data', function () { received++; });
        });
        for (var j = 0; j < 150; j++) { _components.emit(String(5000 - j), 'data', j); }
        await waitFor(function () { return real.status() === 'ready' && status('4851') === 'ready'; }, 5000);
        // Their queues have been emptied: an unknown ID can have one again without taking the place of another
        _components.emit('cmp7_late', 'early', 'late');
        var late = _components(make('<div data-e-component="cmp7_late" data-e-component-order="html"></div>')).ref();
        late.on('early', function (data) { early.push(data); });
        await waitFor(function () { return late.status() === 'ready'; }, 5000);
      });
      stage.removeChild(many);
      T.check('CMP-7: with 1000 unknown IDs queued, a component that is loading still receives what was sent before "ready"', early.join() === 'real,late' && messages.length === 0,
        { early: early, messages: messages });
      T.check('CMP-7: 150 components that are loading receive what was sent before "ready"', received === 150 && known === 141, { received: received, known: known });

      // Nor do they take the queue of a component that does not exist yet, also if it is loading when more IDs come
      var detail = [];
      messages = await captured(async function () {
        for (var k = 0; k < 1000; k++) { _components.emit('cmp7_gone' + k, 'x'); }
        _components.emit('cmp7_detail', 'data', 'record 1');
        var inst = _components(make('<div data-e-component="cmp7_detail" data-e-component-order="html"></div>')).ref();
        inst.on('data', function (data) { detail.push(data); });
        for (k = 0; k < 1000; k++) { _components.emit('cmp7_left' + k, 'x'); }
        await waitFor(function () { return inst.status() === 'ready'; }, 5000);
      });
      T.check('W-CMP-1: a component receives what was sent to it before it existed, although the IDs of others that are no longer there fill the queues',
        detail.join() === 'record 1' && messages.every(function (message) { return /Discarding the events of the oldest one/.test(message.text); }), { detail: detail, messages: messages.slice(-2) });
    });

    await block('REP-3: a component that is also a coordinator', async function () {
      var el = make('<div data-e-component="both" data-e-component-order="js" data-e-components="bothco" data-e-components-order="both_child">' +
        '<i data-e-component="both_child"></i><section><div data-e-components="bothfree" data-e-components-order="both_free"><i data-e-component="both_free"></i></div></section></div>');
      _components(el);
      await waitFor(function () { return count(states, 'bothfree:ready') && count(states, 'bothco:ready'); }, 5000);
      T.check('REP-3: it starts the coordinators inside that no child component starts', ran('both') === 1 && ran('both_child') === 1 && ran('both_free') === 1 && count(states, 'bothfree:ready') === 1,
        { ran: [ran('both'), ran('both_child'), ran('both_free')], states: statesOf('both') });
    });

    await block('REP-3: autoScan()', async function () {
      // It scans the whole page: the coordinators of the previous tests, which resetCache() has forgotten, would load
      // again during the next ones
      stage.textContent = '';
      var el = make('<div data-e-components="auto" data-e-components-order="auto_a"><i data-e-component="auto_a"></i></div>');
      _components({ autoScan: false });
      var before = typeof _components.get('auto');
      _components.autoScan();
      await waitFor(function () { return count(states, 'auto:ready'); }, 5000);
      var inst = _components.get('auto');
      _components.autoScan();
      var is_same = _components.get('auto') === inst;
      await T.wait(100);
      T.check('REP-3: autoScan() starts the coordinators of a page already loaded, once', before === 'undefined' && is_same && ran('auto_a') === 1 && count(states, 'auto:ready') === 1,
        { before: before, same: is_same, ran: ran('auto_a'), html: el.outerHTML });
    });

    await block('T-CMP-2: the names of the files', async function () {
      var open = XMLHttpRequest.prototype.open, urls = [], files = _components({}).config().files;
      XMLHttpRequest.prototype.open = function (method, url) {
        var path = new URL(url, location.href).pathname;
        if (/tcmp2_/.test(path)) { urls.push(path); }
        return open.apply(this, arguments);
      };
      function load(name, options) { return _components(make('<div data-e-component="' + name + '" data-e-component-order="css, html"></div>'), options).ref(); }
      try {
        await captured(async function () {
          var loads = [load('tcmp2_own', { files: { html: 'view.html' } })];
          _components({ files: { css: 'global.css' } });
          loads.push(load('tcmp2_global'));
          await waitFor(function () { return loads.every(function (inst) { return /ready|failed/.test(inst.status()); }); }, 5000);
        });
      }
      finally {
        XMLHttpRequest.prototype.open = open;
        _components({ files: files });
      }
      T.check('T-CMP-2: "files" gives the names of the files, for all the components or for one; a type that it does not have is "." and the type',
        urls.sort().join() === '/c/tcmp2_global/.html,/c/tcmp2_global/global.css,/c/tcmp2_own/.css,/c/tcmp2_own/view.html', urls);
    });

    await block('T-CMP-2: fallbacks', async function () {
      var log = {}, messages = await captured(async function () {
        [['tcmp2_failed', 'slow200Throws'], ['tcmp2_replaced', 'slow200Fallback']].forEach(function (names) {
          var inst = _components(make('<div data-e-component="throws" data-e-component-id="' + names[0] + '" data-e-component-fallback="' + names[1] + '"></div>')).ref(), entries = log[names[0]] = [];
          inst.on('error', function (err) { entries.push('event: ' + err.message); });
          // The load has already started: these callbacks wait for it
          inst.start(function () { entries.push('ready'); }, function (err) { entries.push('start: ' + err.message); });
        });
        await waitFor(function () { return log.tcmp2_failed.length >= 2 && log.tcmp2_replaced.length; }, 5000);
        await T.wait(50);
      });
      var result = { log: log, messages: messages.map(function (message) { return message.text; }).sort(), status: [status('tcmp2_failed'), status('tcmp2_replaced')] };
      T.check('T-CMP-2: a component whose fallback fails too fails with the error of the fallback, and the console says it once', JSON.stringify(result) === JSON.stringify({
        log: { tcmp2_failed: ['event: boom', 'start: boom'], tcmp2_replaced: ['ready'] },
        messages: [
          '_components: "tcmp2_failed" failed, loading its fallback "slow200Throws". /c/throws/.js: boom',
          '_components: "tcmp2_failed" failed. /c/slow200Throws/.js: boom',
          '_components: "tcmp2_replaced" failed, loading its fallback "slow200Fallback". /c/throws/.js: boom'
        ],
        status: ['failed', 'ready']
      }), result);
    });

    await block('T-CMP-2: what was sent before "ready" is received once', async function () {
      var received = [], loads = 0;
      async function load() {
        var el = make('<div data-e-component="tcmp2_queue" data-e-component-order="html"></div>'), inst = _components(el).ref();
        inst.on('early', function (data) { received.push(data); });
        loads += await waitFor(function () { return inst.status() === 'ready'; }, 5000);
        return el;
      }
      _components.emit('tcmp2_queue', 'early', 1);
      await load();
      // One that takes the ID of the previous one, and another after that one is removed
      (await load()).remove();
      await waitFor(function () { return !_components.get('tcmp2_queue'); }, 5000);
      await load();
      T.check('T-CMP-2: what was sent before "ready" is received once, and not by the next component with that ID', loads === 3 && received.join() === '1', { loads: loads, received: received });
    });

    await block('T-CMP-1: options that are not text', async function () {
      var results = {}, messages = [], n = 0;
      async function start(name, options) {
        var id = options.id === undefined ? 'tcmp' + (++n) : options.id;
        var entries = await captured(async function () {
          var out = _components(make('<div></div>'), Object.assign({ component: 'tcmp', id: id, componentOrder: 'html' }, options));
          var ref = out && out.ref && out.ref();
          await waitFor(function () { return ref && /ready|failed/.test(ref.status()); }, 5000);
          results[name] = ref ? ref.status() : 'no instance';
        });
        messages = messages.concat(entries.map(function (entry) { return entry.text; }));
      }
      await start('required: true', { required: true });
      await start('required: false', { required: false });
      await start('required: list', { required: ['tcmp1', 'tcmp2'] });
      await start('id: 77, with JS', { id: 77, component: 'tcmp_js', componentOrder: 'js' });
      await start('id: 0', { id: 0 });
      await start('componentOrder: list', { componentOrder: ['css', 'html'] });
      await start('src: URL', { src: new URL('/c/tcmp_url', location.href) });
      _components({ origin: new URL('/c/', location.href) });
      try { await start('global origin: URL', { component: 'tcmp_origin' }); }
      finally { _components({ origin: '/c/' }); }
      T.check('T-CMP-1: "required", "id", "componentOrder", "src" and the global "origin" are read as the text of their attributes',
        Object.keys(results).every(function (name) { return results[name] === 'ready'; }) && ran('tcmp_js') === 1 && messages.length === 0, { results: results, messages: messages });
      T.check('T-CMP-1: an ID given as a number is found with the number and with its text',
        !!_components.get(77) && _components.get(77) === _components.get('77') && !!_components.get('0'), Object.keys(results));
      _components.order('tcmp_steps', ['tcmp_a', 'tcmp_b']);
      _components(make('<div data-e-components="tcmp_coord" data-e-components-order="tcmp_steps"><i data-e-component="tcmp_a"></i><i data-e-component="tcmp_b"></i></div>'));
      await waitFor(function () { return count(states, 'tcmp_coord:ready'); }, 5000);
      T.check('T-CMP-1: an order can be registered as a list of steps', states.indexOf('tcmp_a:ready') > -1 && states.indexOf('tcmp_a:ready') < states.indexOf('tcmp_b:loading') && status('tcmp_coord') === 'coordinator',
        states.filter(function (entry) { return /^tcmp_/.test(entry); }));
    });

    await block('CMP-10: same element initialized again', async function () {
      var el = make('<div data-e-component="cmp10" data-e-component-order="html"></div>');
      var first = _components(el).ref();
      await waitFor(function () { return first.status() === 'ready'; }, 5000);
      var second;
      await captured(function () { second = _components(el).ref(); });
      T.check('Control: the new instance replaces the previous one of its element', _components.get('cmp10') !== first && _components.get(second.id) === second && first._destroyed === true, { second: second.id });
    });

    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
