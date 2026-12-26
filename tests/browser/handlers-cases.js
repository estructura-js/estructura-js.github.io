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
    T.check('H-07.3a: a click outside the handlers walks the DOM once at most', reads <= oneWalk, { reads: reads, oneWalk: oneWalk });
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

    // HND-9: the copies of initialElement
    var constructed = 0;
    customElements.define('x-counted', class extends HTMLElement { constructor() { super(); constructed++; } });
    var LEVELS = 6, INNER = 200, opening = '';
    for (i = 0; i < LEVELS; i++) { opening += '<div data-e-handler="keep" data-e-handler-id="level' + i + '" class="level' + i + '">'; }
    var media = location.origin + '/tests/browser/hnd9-' + Date.now();
    var nested = scope(opening + '<x-counted></x-counted><a href="relative/page">link</a><video preload="auto" src="' + media + '.mp4"></video><img src="' + media + '.png">' +
      new Array(INNER + 1).join('<p>text</p>') + new Array(LEVELS + 1).join('</div>'));
    var keepHandlers = { keep: function () {} };
    _handlers(keepHandlers).start(nested);
    var copies = new Set(), attributes = [];
    for (i = 0; i < LEVELS; i++) {
      var copy = keepHandlers.keep['level' + i].initialElement;
      attributes.push(copy.className);
      copies.add(copy);
      copy.querySelectorAll('*').forEach(function (node) { copies.add(node); });
    }
    T.check('HND-9: the elements of nested handlers are copied once, not once per level', copies.size === nested.querySelectorAll('*').length, { copies: copies.size, elements: nested.querySelectorAll('*').length });
    nested.querySelector('.level3').className = 'changed';
    T.check('HND-9: each copy keeps the initial attributes and content', attributes.join() === 'level0,level1,level2,level3,level4,level5' && keepHandlers.keep.level3.initialElement.className === 'level3' &&
      keepHandlers.keep.level5.initialElement.querySelectorAll('p').length === INNER, attributes);
    T.check('HND-9: the relative URLs of the copy are the ones of the page', keepHandlers.keep.level0.initialElement.querySelector('a').href === nested.querySelector('a').href, keepHandlers.keep.level0.initialElement.querySelector('a').href);
    await new Promise(function (resolve) { setTimeout(resolve, 500); });
    var requested = performance.getEntriesByType('resource').filter(function (entry) { return entry.name.indexOf(media) === 0; }).map(function (entry) { return entry.name.slice(-3); }).sort();
    T.check('HND-9: the copies do not run the constructor of custom elements or request media again', constructed === 1 && requested.length <= 2, { constructed: constructed, requested: requested });
    _handlers(keepHandlers).end(nested);
    stage.removeChild(nested);

    // Y-HND-2: a document made by DOMParser without a doctype is in quirks mode, where the classes ignore the case
    var cased = scope('<div data-e-handler="keep" data-e-handler-id="cased"><i class="Item"></i><b class="item"></b></div>');
    _handlers(keepHandlers).start(cased);
    var casedCopy = keepHandlers.keep.cased.initialElement;
    T.check('Y-HND-2: the selectors find the same in the copy as in the page', casedCopy.querySelectorAll('.item').length === 1 && casedCopy.querySelector('.item').tagName === 'B' &&
      casedCopy.ownerDocument.compatMode === document.compatMode && casedCopy.ownerDocument.defaultView === null, casedCopy.ownerDocument.compatMode);
    _handlers(keepHandlers).end(cased);
    stage.removeChild(cased);

    // Y-HND-2: a page in XML with its own <base>, where createElement() does not make HTML elements
    var scripts = ['estructura.umd.js', 'extensions/events/estructura.events.js', 'extensions/handlers/estructura.handlers.js'].map(function (file) { return '<script src="' + location.origin + '/' + file + '"></' + 'script>'; }).join('');
    var xml = '<html xmlns="http://www.w3.org/1999/xhtml"><head><base href="' + location.origin + '/dir/"/>' + scripts + '</head><body><a href="page" data-e-handler="keep" data-e-handler-id="k">x</a>' +
      '<script>var g = { keep: function () {} }, result; try { _handlers(g).start(); result = g.keep.k.initialElement.href; } catch (e) { result = String(e.message); } parent.postMessage({ xml: result }, "*");</' + 'script></body></html>';
    var frame = document.createElement('iframe'), answer = new Promise(function (resolve) {
      window.addEventListener('message', function (event) { if (event.data && event.data.xml) { resolve(event.data.xml); } });
    });
    frame.src = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
    document.body.appendChild(frame);
    var href = await Promise.race([answer, T.wait(5000)]);
    T.check('Y-HND-2: the copies are also made in an XML page with a <base>', href === location.origin + '/dir/page', String(href));
    frame.remove();

    // R-HND-7: the error of a handler run by an event reaches the page as the error of Events, and its chain of
    // "cause" leads to what the handler threw
    var failing = scope('<button data-e-handler="fail" data-e-handler-id="failing" data-e-handler-event="click"></button>');
    var original = new TypeError('original failure'), reported = null, failRuns = 0;
    var onError = function (event) { reported = event.error; event.preventDefault(); };
    var failHandlers = { fail: function () { failRuns++; throw original; } };
    _handlers(failHandlers).start(failing);
    window.addEventListener('error', onError);
    failing.firstChild.click();
    window.removeEventListener('error', onError);
    var middle = reported && reported.cause;
    T.check('R-HND-7: the error of a handler run by an event keeps what the handler threw in its chain of "cause"', !!reported && reported.name === '_events' && !!middle && middle.cause === original,
      [failRuns, reported && reported.name, reported && String(reported.message).slice(0, 160), middle && middle.name, !!middle && middle.cause === original]);
    _handlers(failHandlers).end(failing);
    stage.removeChild(failing);

    // Each element is apart: the error of its handlers stops neither the handlers of the elements around it nor the
    // others of the same event, and the page gets one error with all the messages
    var around = scope('<section data-e-handler="fail" data-e-handler-id="around" data-e-handler-event="click"><button data-e-handler="fail" data-e-handler-id="inside" data-e-handler-event="click" data-e-handler-propagation></button></section>');
    var failed = [];
    failHandlers = { fail: function () { failed.push(this.liveElement.nodeName); throw new Error('failure of ' + this.liveElement.nodeName); } };
    _handlers(failHandlers).start(around);
    reported = null;
    window.addEventListener('error', onError);
    around.querySelector('button').click();
    window.removeEventListener('error', onError);
    T.check('An error in the handlers of an element does not stop the ones of the elements around it', failed.join() === 'BUTTON,SECTION' && !!reported && /failure of BUTTON[^]*failure of SECTION/.test(reported.message),
      [failed, reported && String(reported.message)]);
    _handlers(failHandlers).end(around);
    stage.removeChild(around);

    // .off() on <html> takes away the delegated listener: the next .start(), of any element, registers it again
    var lost = scope('<button data-e-handler="tap" data-e-handler-id="tap-first" data-e-handler-event="click"></button><p></p>'), taps = [];
    var tapGroup = _handlers({ tap: function () { taps.push(this.liveElement.getAttribute('data-e-handler-id')); } });
    tapGroup.start(lost);
    _events(document.documentElement).off('click');
    lost.firstChild.click();
    var withoutListener = taps.join();
    lost.querySelector('p').innerHTML = '<button data-e-handler="tap" data-e-handler-id="tap-second" data-e-handler-event="click"></button>';
    tapGroup.start(lost.querySelector('p'));
    lost.firstChild.click();
    lost.querySelector('p').firstChild.click();
    T.check('After _events(html).off(), the next .start() registers the listener again for every element', withoutListener === '' && taps.join() === 'tap-first,tap-second', [withoutListener, taps]);
    tapGroup.end(lost);
    T.check('Control: and .end() removes it', rootListeners === 0, { rootListeners: rootListeners });
    stage.removeChild(lost);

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
