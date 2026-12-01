// Handlers extension on a real DOM: the delegated listener of bubbling events (one walk per event and scope),
// the names in data-e-handler-event, pointerenter/pointerleave (they do not bubble), the start node of .start(),
// .end(node) followed by .start(node) on a section that was unmounted, as the auth example does, and instance
// IDs that are names of properties of functions. Also checks that Events detects the options object here.
(async function () {
  _handlers.console(false);

  var stage = document.createElement('div');
  document.body.appendChild(stage);

  // A container with the given HTML, used as the scope of .start() and .end()
  function scope(html) {
    var box = document.createElement('div');
    box.innerHTML = html;
    stage.appendChild(box);
    return box;
  }

  // Reads of parentNode made by the library: the browser itself does not go through the getter
  var parentNode = Object.getOwnPropertyDescriptor(Node.prototype, 'parentNode');
  function countReads(fn) {
    var reads = 0;
    Object.defineProperty(Node.prototype, 'parentNode', {
      configurable: true, enumerable: parentNode.enumerable,
      get: function () { reads++; return parentNode.get.call(this); }
    });
    try { fn(); }
    finally { Object.defineProperty(Node.prototype, 'parentNode', parentNode); }
    return reads;
  }

  // Native listeners added to and removed from <html>
  var rootListeners = 0;
  var add = EventTarget.prototype.addEventListener, remove = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function () {
    if (this === document.documentElement) { rootListeners++; }
    return add.apply(this, arguments);
  };
  EventTarget.prototype.removeEventListener = function () {
    if (this === document.documentElement) { rootListeners--; }
    return remove.apply(this, arguments);
  };

  try {
    // Events detects the options object of addEventListener once, when it loads: this browser has it
    var optionsTarget = document.createElement('div'), thirdArgument;
    var targetAdd = optionsTarget.addEventListener;
    optionsTarget.addEventListener = function (type, fn, options) { thirdArgument = options; return targetAdd.call(this, type, fn, options); };
    _events(optionsTarget).on('scroll', function () {}, { passive: true });
    T.check('Control: Events passes the options object to addEventListener in this browser', !!thirdArgument && typeof thirdArgument === 'object' && thirdArgument.passive === true, thirdArgument);
    _events(optionsTarget).off();

    var i, many = '';
    for (i = 0; i < 30; i++) { many += '<button data-e-handler="count" data-e-handler-id="many' + i + '" data-e-handler-event="click"></button>'; }
    var box = scope(many + '<div><div><div><span id="plain"></span></div></div></div>');
    var runs = 0;
    var group = _handlers({ count: function () { runs++; } });
    group.start(box);
    var plain = box.querySelector('#plain');
    var oneWalk = 0;
    for (var node = plain; node; node = parentNode.get.call(node)) { oneWalk++; }
    var reads = countReads(function () { plain.click(); });
    T.check('H-07.3a: a click outside the handlers walks the DOM once', reads === oneWalk, { reads: reads, oneWalk: oneWalk });
    reads = countReads(function () { box.querySelector('button').click(); });
    T.check('Control: a click on a handler runs it once and stops there', runs === 1 && reads === 0, { runs: runs, reads: reads });
    T.check('Control: one native listener on <html> for the click of 30 elements', rootListeners === 1, { rootListeners: rootListeners });
    group.end(box);
    T.check('Control: .end() removes the delegated listener', rootListeners === 0, { rootListeners: rootListeners });
    stage.removeChild(box);

    var names = ['CLICK', 'onclick', 'Click.ns'], html = '';
    for (i = 0; i < names.length; i++) { html += '<button data-e-handler="hit" data-e-handler-id="name' + i + '" data-e-handler-event="' + names[i] + '"></button>'; }
    var named = scope(html + '<input data-e-handler="hit" data-e-handler-id="focus" data-e-handler-event="FOCUS">');
    var hits = [];
    var namedGroup = _handlers({ hit: function (event) { hits.push(this.liveElement.getAttribute('data-e-handler-event') + ':' + event.type); } });
    namedGroup.start(named);
    var buttons = named.querySelectorAll('button');
    for (i = 0; i < buttons.length; i++) { buttons[i].click(); }
    named.querySelector('input').dispatchEvent(new FocusEvent('focus'));
    T.check('H-07.3b: "CLICK", "onclick", "Click.ns" and "FOCUS" run the handler', hits.join() === 'CLICK:click,onclick:click,Click.ns:click,FOCUS:focus', hits);
    namedGroup.end(named);
    stage.removeChild(named);

    var hover = scope(
      '<div id="pointer" data-e-handler="enter" data-e-handler-id="pointer" data-e-handler-event="pointerenter pointerleave"><span>child</span></div>' +
      '<div id="mouse" data-e-handler="enter" data-e-handler-id="mouse" data-e-handler-event="mouseenter mouseleave"><span>child</span></div>'
    );
    var seen = [];
    var hoverGroup = _handlers({ enter: function (event) { seen.push(event.type + (event.target === this.liveElement ? '' : ' from child')); } });
    hoverGroup.start(hover);
    var pointer = hover.querySelector('#pointer'), mouse = hover.querySelector('#mouse');
    pointer.dispatchEvent(new PointerEvent('pointerenter'));
    pointer.firstChild.dispatchEvent(new PointerEvent('pointerenter'));
    pointer.firstChild.dispatchEvent(new PointerEvent('pointerleave'));
    pointer.dispatchEvent(new PointerEvent('pointerleave'));
    T.check('H-07.3c: pointerenter and pointerleave of a child do not run the handler of its parent', seen.join() === 'pointerenter,pointerleave', seen);
    seen = [];
    mouse.dispatchEvent(new MouseEvent('mouseenter'));
    mouse.firstChild.dispatchEvent(new MouseEvent('mouseenter'));
    mouse.firstChild.dispatchEvent(new MouseEvent('mouseleave'));
    mouse.dispatchEvent(new MouseEvent('mouseleave'));
    T.check('Control: the same with mouseenter and mouseleave', seen.join() === 'mouseenter,mouseleave', seen);
    hoverGroup.end(hover);
    stage.removeChild(hover);

    _handlers.config({ errors: 'throw' });
    var thrown = '';
    try { _handlers({ count: function () {} }).start(document.getElementById('missing')); }
    catch (e) { thrown = e.message; }
    finally { _handlers.config({ errors: 'console' }); }
    T.check('H-07.4a: .start(null) is an error instead of a start over the whole document', /Start Node must be a Node or a CSS selector, not: Null/.test(thrown), thrown);

    // As in the auth example: a section with data-e-handler-ignore is mounted later and started again with
    // .end(section) and .start(section), each time it is shown.
    var page = scope(
      '<section data-e-handler="route" data-e-handler-id="later" data-e-handler-ignore>' +
      '<button data-e-handler="press" data-e-handler-id="later-button" data-e-handler-event="click" data-e-handler-start="boot"></button>' +
      '</section>'
    );
    var presses = 0, boots = [];
    var pageHandlers = { route: function () {}, press: function () { presses++; }, boot: function () { boots.push(this); } };
    _handlers(pageHandlers).start(page);
    var shown = [];
    for (i = 0; i < 2; i++) {
      var section = pageHandlers.route.later.mount();
      _handlers(pageHandlers).end(section);
      _handlers(pageHandlers).start(section);
      section.querySelector('button').click();
      shown.push(presses);
      pageHandlers.route.later.unmount();
    }
    T.check('Control: a mounted section started again runs its click handler once each time', shown.join() === '1,2', shown);
    T.check('H-07.4b: each .start(section) after .end(section) creates a new context for the -start handler', boots.length === 2 && boots[0] !== boots[1], boots.length);
    _handlers(pageHandlers).end(pageHandlers.route.later.mount());
    stage.removeChild(page);

    T.check('Control: no listener is left on <html>', rootListeners === 0, { rootListeners: rootListeners });

    var moving = scope('<div data-e-handler="moved" data-e-handler-id="moved" data-e-handler-event="webkitTransitionEnd"><span>child</span></div>');
    var moved = 0;
    var movingGroup = _handlers({ moved: function () { moved++; } });
    movingGroup.start(moving);
    moving.querySelector('span').dispatchEvent(new Event('webkitTransitionEnd', { bubbles: true }));
    T.check('H-06.4b: a delegated webkitTransitionEnd event runs its handler', moved === 1, moved);
    movingGroup.end(moving);
    stage.removeChild(moving);

    var properties = scope(
      '<button data-e-handler="act" data-e-handler-id="name" data-e-handler-event="click"></button>' +
      '<button data-e-handler="act" data-e-handler-id="call" data-e-handler-event="click"></button>'
    );
    var acted = [];
    var actHandlers = { act: function () { acted.push(this.liveElement.getAttribute('data-e-handler-id')); } };
    _handlers(actHandlers).start(properties);
    var actButtons = properties.querySelectorAll('button');
    for (i = 0; i < actButtons.length; i++) { actButtons[i].click(); }
    T.check('N-14: the instance IDs "name" and "call" get their own contexts', acted.join() === 'name,call', acted);
    _handlers(actHandlers).end(properties);
    T.check('N-14: .end() gives the handler function its name back', actHandlers.act.name === 'act' && typeof actHandlers.act.call === 'function', actHandlers.act.name);
    stage.removeChild(properties);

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
