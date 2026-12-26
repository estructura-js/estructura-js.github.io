// Handlers with elements inside a ShadowRoot: the ShadowRoot, or a node inside it, as the start node of .start() and
// .end(); which handlers run, and in which order, when an event goes out of a ShadowRoot whose elements and whose
// host have handlers; and the native listeners that .end() removes, also during _events.pause().
(async function () {
  _handlers.console(false);

  var stage = document.body.appendChild(document.createElement('div'));

  // The native listeners of the nodes that are in place, as "node:type"
  var live = [];
  var add = EventTarget.prototype.addEventListener, remove = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function (type, fn) {
    if (this.nodeType) { live.push([this, type, fn]); }
    return add.apply(this, arguments);
  };
  EventTarget.prototype.removeEventListener = function (type, fn) {
    for (var i = 0; i < live.length; i++) {
      if (live[i][0] === this && live[i][1] === type && live[i][2] === fn) { live.splice(i, 1); break; }
    }
    return remove.apply(this, arguments);
  };
  function listeners() {
    return live.map(function (entry) {
      var node = entry[0];
      return (node === document.documentElement ? 'html' : node.nodeType === 11 ? 'shadow' : node.nodeName.toLowerCase()) + ':' + entry[1];
    }).sort().join();
  }

  // <main> with the "outer" handler and, inside it, a host (with that handler too if hostAttributes says so) whose
  // ShadowRoot has a <p> with a button with the "inner" handler
  function page(mode, buttonAttributes, hostAttributes) {
    var box = document.createElement('div');
    box.innerHTML = '<main data-e-handler="outer" data-e-handler-id="main" data-e-handler-event="click custom"><div class="host"' + (hostAttributes || '') + '></div></main>';
    stage.appendChild(box);
    var shadow = box.querySelector('.host').attachShadow({ mode: mode });
    shadow.innerHTML = '<p><button data-e-handler="inner" data-e-handler-id="button" data-e-handler-event="click custom mouseenter"' + (buttonAttributes || '') + '>x</button></p>';
    return { box: box, shadow: shadow, paragraph: shadow.firstChild, button: shadow.querySelector('button') };
  }

  // Each handler notes its element and the target of the event as it sees it
  var ran = [];
  function note(name) {
    return function (event) { ran.push(name + ' ' + this.liveElement.nodeName.toLowerCase() + '<' + event.target.nodeName.toLowerCase()); };
  }
  var handlers = { outer: note('outer'), inner: note('inner') };
  function after(action) {
    ran = [];
    action();
    return ran.join();
  }
  function close(parts) {
    _handlers(handlers).end(parts.box);
    _handlers(handlers).end(parts.shadow);
    stage.removeChild(parts.box);
  }

  try {
    var open = page('open'), result;
    _handlers(handlers).start(open.shadow);
    result = after(function () { open.button.click(); });
    T.check('HND-11: a ShadowRoot as start node: the click runs the handler of its button', result === 'inner button<button', result);
    T.check('Control: the listeners of a ShadowRoot are on it, on <html> and, for mouseenter, on the element', listeners() === 'button:mouseenter,html:click,html:custom,shadow:click,shadow:custom', listeners());

    _handlers(handlers).start(open.box);
    result = after(function () { open.button.click(); });
    T.check('R-HND-5: without data-e-handler-propagation inside the ShadowRoot, the handlers outside it do not run', result === 'inner button<button', result);

    result = after(function () { open.paragraph.click(); });
    T.check('Control: a click inside the ShadowRoot, outside its handlers, runs the ones outside with the host as target', result === 'outer main<div', result);

    _handlers(handlers).end();
    result = after(function () { open.button.click(); });
    T.check('R-HND-11: .end() of the document does not end the elements of a ShadowRoot', result === 'inner button<button', result);
    _handlers(handlers).end(open.shadow);
    result = after(function () { open.button.click(); });
    T.check('R-HND-11: .end(shadowRoot) ends them', result === '' && listeners() === '', { ran: result, listeners: listeners() });
    close(open);

    var passing = page('open', ' data-e-handler-propagation');
    _handlers(handlers).start(passing.box);
    _handlers(handlers).start(passing.shadow);
    result = after(function () { passing.button.click(); });
    T.check('R-HND-5: with data-e-handler-propagation inside, the handlers outside run too, and before (as documented)', result === 'outer main<div,inner button<button', result);
    close(passing);

    var closed = page('closed');
    _handlers(handlers).start(closed.box);
    _handlers(handlers).start(closed.shadow);
    result = after(function () { closed.button.click(); });
    T.check('R-HND-5: in a closed ShadowRoot the handlers outside always run, and before (as documented)', result === 'outer main<div,inner button<button', result);
    close(closed);

    var inside = page('closed');
    _handlers(handlers).start(inside.paragraph);
    result = after(function () { inside.button.click(); });
    T.check('R-HND-11: a node inside a ShadowRoot as start node starts its elements', result === 'inner button<button', result);
    _handlers(handlers).end(inside.paragraph);
    result = after(function () { inside.button.click(); });
    T.check('R-HND-11: and .end() with that node ends them', result === '' && listeners() === '', { ran: result, listeners: listeners() });
    close(inside);

    // An event that does not bubble is only for its target: the button, or the host when the target has no handlers
    var single = page('open', ' data-e-handler-propagation', ' data-e-handler="outer" data-e-handler-id="host" data-e-handler-event="custom"');
    _handlers(handlers).start(single.box);
    _handlers(handlers).start(single.shadow);
    result = after(function () { single.button.dispatchEvent(new Event('custom', { composed: true })); });
    T.check('R-HND-5: an event that does not bubble runs only the handlers of its target inside the ShadowRoot', result === 'inner button<button', result);
    result = after(function () { single.paragraph.dispatchEvent(new Event('custom', { composed: true })); });
    T.check('Control: and the ones of the host when its target inside has none', result === 'outer div<div', result);
    result = after(function () { single.button.dispatchEvent(new Event('custom', { composed: true, bubbles: true })); });
    T.check('Control: when it bubbles, the host runs too, and before; without data-e-handler-propagation on it, its ancestor does not', result === 'outer div<div,inner button<button', result);
    // It stays inside the ShadowRoot, and the page uses the same object for another node
    var again = new Event('custom', { bubbles: true });
    result = [single.paragraph, single.button, single.paragraph, single.button].map(function (node) { return after(function () { node.dispatchEvent(again); }); });
    T.check('An event that is dispatched again runs the handlers of its new target', result.join('|') === '|inner button<button||inner button<button', result);
    close(single);

    // .end() during _events.pause(): Events ignores .off() then, and the native listeners must not stay
    var paused = page('open');
    _handlers(handlers).start(paused.box);
    _handlers(handlers).start(paused.shadow);
    var before = listeners();
    _events.pause();
    _handlers(handlers).end(paused.box);
    _handlers(handlers).end(paused.shadow);
    var during = listeners();
    _events.resume();
    result = after(function () { paused.button.click(); });
    T.check('R-HND-9: .end() during _events.pause() removes the native listeners of the page, the ShadowRoot and the elements',
      before === 'button:mouseenter,html:click,html:custom,shadow:click,shadow:custom' && during === '' && result === '', { before: before, during: during, ran: result });
    close(paused);

    // Content of the page shown in a <slot>: a <menu> of the ShadowRoot is around it. Everything is started, the page
    // and the ShadowRoot, in both orders
    ['open', 'closed'].forEach(function (mode) {
      [true, false].forEach(function (pageFirst) {
        var slotted = document.createElement('div');
        slotted.innerHTML = '<main data-e-handler="outer" data-e-handler-id="main" data-e-handler-event="click"><div class="host"><button data-e-handler="inner" data-e-handler-id="slotted" data-e-handler-event="click" data-e-handler-propagation>x</button><i>plain</i></div></main>';
        stage.appendChild(slotted);
        var around = slotted.querySelector('.host').attachShadow({ mode: mode });
        around.innerHTML = '<menu data-e-handler="wrap" data-e-handler-id="menu" data-e-handler-event="click" data-e-handler-propagation><slot></slot></menu>';
        var group = { outer: note('outer'), inner: note('inner'), wrap: note('wrap') };
        [slotted, around].sort(function () { return pageFirst ? 0 : -1; }).forEach(function (node) { _handlers(group).start(node); });
        if (!pageFirst) { _handlers(group).start(slotted); }
        var name = mode + ', ' + (pageFirst ? 'the page first' : 'the ShadowRoot first');

        result = after(function () { slotted.querySelector('button').click(); });
        T.check('T-HND-1: a click on a slotted element runs once the handlers of each element around it (' + name + ')', result.split(',').sort().join() === 'inner button<button,outer main<button,wrap menu<button', result);
        result = after(function () { slotted.querySelector('i').click(); });
        T.check('T-HND-1: and one on slotted content without handlers, too (' + name + ')', result.split(',').sort().join() === 'outer main<i,wrap menu<i', result);

        _handlers(group).end(slotted);
        _handlers(group).end(around);
        stage.removeChild(slotted);
      });
    });

    // The handler of a slotted element without data-e-handler-propagation ends its element. The ShadowRoot gets the event
    // after <html>, when that element has no handlers any more, and must not run the <menu> around the <slot>
    ['open', 'closed'].forEach(function (mode) {
      var slotted = document.createElement('div');
      slotted.innerHTML = '<div class="host"><button data-e-handler="leave" data-e-handler-id="leave" data-e-handler-event="click">x</button></div>';
      stage.appendChild(slotted);
      var around = slotted.querySelector('.host').attachShadow({ mode: mode });
      around.innerHTML = '<menu data-e-handler="wrap" data-e-handler-id="menu" data-e-handler-event="click"><slot></slot></menu>';
      var leave = note('leave'), group = { wrap: note('wrap'), leave: function (event) { leave.call(this, event); _handlers(group).end(this.liveElement); } };
      _handlers(group).start(slotted);
      _handlers(group).start(around);

      result = after(function () { slotted.querySelector('button').click(); });
      T.check('T-HND-1: an element that ends itself still stops the event before the ShadowRoot around it (' + mode + ')', result === 'leave button<button', result);
      result = after(function () { slotted.querySelector('button').click(); });
      T.check('Control: once it has ended, the event goes on to the ShadowRoot (' + mode + ')', result === 'wrap menu<button', result);

      _handlers(group).end(around);
      stage.removeChild(slotted);
    });

    // An element started in one place and moved to another runs once wherever it is, except inside a closed ShadowRoot
    // that is not the one where it was started: there it needs .end() and .start(). In an open one that is not its own
    // it runs from <html>, where the target of the event is the host.
    var places = ['page', 'open', 'other', 'closed'], failed = [];
    ['fragment'].concat(places).forEach(function (from) {
      places.forEach(function (to) {
        [false, true].forEach(function (withOthers) {
          var box = document.createElement('div');
          box.innerHTML = '<div></div><div></div><div></div><div></div>';
          stage.appendChild(box);
          var at = { fragment: document.createDocumentFragment(), page: box.childNodes[0] };
          ['open', 'other', 'closed'].forEach(function (place, i) { at[place] = box.childNodes[i + 1].attachShadow({ mode: place === 'closed' ? 'closed' : 'open' }); });
          if (withOthers) { places.forEach(function (place) { at[place].innerHTML = '<i data-e-handler="other" data-e-handler-id="' + place + '" data-e-handler-event="click"></i>'; }); }
          var holder = document.createElement('div');
          holder.innerHTML = '<button data-e-handler="inner" data-e-handler-id="moved" data-e-handler-event="click">x</button>';
          var moved = at[from].appendChild(holder.firstChild), group = { inner: note('inner'), other: note('other') };
          Object.keys(at).forEach(function (place) { _handlers(group).start(at[place]); });

          at[to].appendChild(moved);
          var ran = after(function () { moved.click(); }), expected = to === 'closed' && from !== 'closed' ? '' : to === 'page' || to === from ? 'inner button<button' : 'inner button<div';
          _handlers(group).end(moved);
          _handlers(group).start(moved);
          var again = after(function () { moved.click(); });
          if (ran !== expected || again !== 'inner button<button') { failed.push([from, to, withOthers, ran, again]); }

          _handlers(group).end(moved);
          Object.keys(at).forEach(function (place) { _handlers(group).end(at[place]); });
          stage.removeChild(box);
        });
      });
    });
    T.check('T-HND-9: a started element that is moved to another place of the page, or to an open ShadowRoot, runs once there', failed.length === 0, failed);

    // A panel of a ShadowRoot that hides itself when it is started, and is mounted later
    ['open', 'closed'].forEach(function (mode) {
      var parts = page(mode, ' data-e-handler-propagation');
      parts.shadow.innerHTML = '<div><section data-e-handler="panel" data-e-handler-id="panel" data-e-handler-start="hide"><button data-e-handler="inner" data-e-handler-id="button" data-e-handler-event="click">x</button></section></div>';
      var group = { panel: note('panel'), hide: function () { this.unmount(); }, inner: note('inner') };
      _handlers(group).start(parts.shadow);
      group.hide.panel.mount();
      result = after(function () { parts.shadow.querySelector('button').click(); });
      T.check('T-HND-9: the content of a panel that was unmounted by its -start handler runs once it is mounted (' + mode + ')', result === 'inner button<button', result);
      _handlers(group).end(parts.shadow);
      close(parts);
    });

    // The handlers outside an open ShadowRoot run first, and can end or start elements inside it: the ones that get the
    // event are the ones that had to get it when it arrived at the page
    var acting = null;
    var actions = {
      nothing: [function () {}, 'outer main<div,inner button<button'],
      'end of the element inside': [function (parts, group) { _handlers(group).end(parts.button); }, 'outer main<div'],
      'start of another one around it': [function (parts, group) { _handlers(group).start(parts.paragraph); }, 'outer main<div,inner button<button', 'outer main<div,inner button<button,wrap p<button']
    };
    Object.keys(actions).forEach(function (name) {
      var parts = page('open', ' data-e-handler-propagation'), outer = note('outer');
      parts.box.querySelector('main').setAttribute('data-e-handler-propagation', '');
      ['handler" wrap', 'handler-id" wrap', 'handler-event" click'].forEach(function (text) { parts.paragraph.setAttribute('data-e-' + text.split('" ')[0], text.split('" ')[1]); });
      parts.paragraph.setAttribute('data-e-handler-propagation', '');
      var group = { outer: function (event) { outer.call(this, event); acting(parts, group); }, inner: note('inner'), wrap: note('wrap') };
      acting = actions[name][0];
      _handlers(group).start(parts.box);
      _handlers(group).start(parts.button);

      result = after(function () { parts.button.click(); });
      T.check('U-HND-2: an element inside a ShadowRoot gets the event as decided when it arrived at the page (' + name + ')', result === actions[name][1], result);
      acting = function () {};
      result = after(function () { parts.button.click(); });
      T.check('Control: and the next one as its elements are now (' + name + ')', result === (actions[name][2] || actions[name][1]), result);
      acting = null;
      _handlers(group).end(parts.box);
      _handlers(group).end(parts.shadow);
      stage.removeChild(parts.box);
    });

    // An unmounted panel of a ShadowRoot is as in the page: .end() of another start node leaves it as it was
    var panelPage = page('open');
    panelPage.shadow.innerHTML = '<div><section data-e-handler="wrap" data-e-handler-id="panel" data-e-handler-event="click"><button>x</button></section></div>';
    var panelGroup = { wrap: note('wrap') }, panelButton = panelPage.shadow.querySelector('button');
    _handlers(panelGroup).start(panelPage.shadow);
    panelGroup.wrap.panel.unmount();
    _handlers(panelGroup).end(panelPage.shadow.firstChild);
    _handlers(panelGroup).start(panelPage.shadow.firstChild);
    _handlers(panelGroup).end();
    panelGroup.wrap.panel.mount();
    result = after(function () { panelButton.click(); });
    T.check('U-HND-1: a panel of a ShadowRoot that was unmounted while others were ended and started can be mounted, and it responds', result === 'wrap section<button', result);
    var panelContext = panelGroup.wrap.panel;
    panelContext.unmount();
    _handlers(panelGroup).end(panelPage.shadow);
    var panelLeft = Object.keys(panelGroup.wrap).length;
    var panelReturned = panelContext.mount();
    _handlers(panelGroup).start(panelReturned);
    result = after(function () { panelButton.click(); });
    T.check('V-HND-1: its start node ends it, and what has its context can still mount it and start it again', panelLeft === 0 && panelReturned && result === 'wrap section<button', [panelLeft, result]);
    panelGroup.wrap.panel.unmount();
    stage.removeChild(panelPage.box);
    _handlers(panelGroup).end();
    T.check('U-HND-1: and .end() ends it with a ShadowRoot that is out of the page', Object.keys(panelGroup.wrap).length === 0, Object.keys(panelGroup.wrap));

    // An element inside the ShadowRoot of an unmounted one is also where that one is
    var hostPage = page('open', ' data-e-handler-propagation'), hostGroup = { outer: note('outer'), inner: note('inner') };
    _handlers(hostGroup).start(hostPage.box);
    _handlers(hostGroup).start(hostPage.shadow);
    hostGroup.outer.main.unmount();
    _handlers(hostGroup).end();
    hostGroup.outer.main.mount();
    result = after(function () { hostPage.button.click(); });
    T.check('V-HND-1: .end() of the document does not end what is inside the ShadowRoot of an unmounted element, nor that element', result === 'outer main<div,inner button<button', result);
    hostGroup.outer.main.unmount();
    hostPage.box.textContent = '';
    _handlers(hostGroup).end();
    var hostLeft = Object.keys(hostGroup.outer).concat(Object.keys(hostGroup.inner));
    T.check('V-HND-1: once its comment is not in the page, it ends the two', hostLeft.length === 0, hostLeft);
    stage.removeChild(hostPage.box);

    T.check('Control: no listener is left', listeners() === '', listeners());
    T.done();
  }
  catch (e) {
    T.done(e);
  }
  finally {
    EventTarget.prototype.addEventListener = add;
    EventTarget.prototype.removeEventListener = remove;
  }
})();
