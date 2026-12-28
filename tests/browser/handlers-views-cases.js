// Handlers on a real DOM: a view whose HTML is replaced before .end() and .start(), where .end(node) looks for what
// it ends, what a handler throws (a DOMException, which cannot be modified), native events that do not bubble
// (toggle, invalid), forms whose fields have the name of a property of the DOM, and the document of an <iframe>.
(async function () {
  _handlers.console(false);

  var stage = document.body.appendChild(document.createElement('div'));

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

  var errors = [];
  var onError = function (event) {
    errors.push(event.message);
    event.preventDefault();
  };
  window.addEventListener('error', onError);

  try {
    // The page starts the whole document; later each view is written over the previous one, then ended and started
    var view = scope(''), seen = [], texts = [];
    view.id = 'view';
    var painter = {
      paint: function () {
        this.liveElement.textContent = 'painted';
        seen.push(this.initialElement.getAttribute('data-v') + ' ' + this.liveElement.isConnected);
      }
    };
    var show = function (value) {
      view.innerHTML = '<b data-e-handler="paint" data-e-handler-id="i" data-e-handler-event="click" data-v="' + value + '">not painted</b>';
    };
    show('one');
    _handlers(painter).start();
    view.firstChild.click();
    texts.push(view.textContent);
    ['two', 'three'].forEach(function (value) {
      show(value);
      _handlers(painter).end('#view');
      _handlers(painter).start('#view');
      view.firstChild.click();
      texts.push(view.textContent);
    });
    T.check('R-HND-1: a view replaced before .end(view) and .start(view) is painted every time',
      texts.join() === 'painted,painted,painted' && seen.join() === 'one true,two true,three true', { texts: texts, seen: seen });

    _handlers(painter).end('#view');
    show('four');
    _handlers(painter).start('#view');
    view.firstChild.click();
    T.check('R-HND-1: and the documented order (end, replace, start) works afterwards', view.textContent === 'painted' && seen[3] === 'four true', { text: view.textContent, seen: seen });

    // Another ID, started from another start node, and removed without .end(): no element takes its place
    view.innerHTML = '<b data-e-handler="paint" data-e-handler-id="j" data-e-handler-event="click" data-v="five">not painted</b>';
    _handlers(painter).start(view);
    view.innerHTML = '';
    _handlers(painter).end();
    T.check('R-HND-1: .end() of the document releases the elements that left it without .end()', Object.keys(painter.paint).length === 0, Object.keys(painter.paint));
    stage.removeChild(view);

    var work = [20, 400].map(function (outside) {
      var html = '';
      for (var i = 0; i < outside; i++) { html += '<p><button data-e-handler="a" data-e-handler-id="o' + i + '" data-e-handler-event="click"></button></p>'; }
      var big = scope(html + '<div class="view"><button data-e-handler="a" data-e-handler-id="v" data-e-handler-event="click"></button></div>');
      var group = { a: function () {} };
      _handlers(group).start(big);
      var reads = countReads(function () { _handlers(group).end(big.querySelector('.view')); });
      var left = Object.keys(group.a).length;
      _handlers(group).end(big);
      stage.removeChild(big);
      return { reads: reads, left: left };
    });
    T.check('R-HND-3: .end(node) does the same work with 20 and with 400 elements started outside the node',
      work[0].reads === work[1].reads && work[0].left === 20 && work[1].left === 400, work);

    var thrown = null;
    var failing = {
      dom: function () {
        try { document.querySelector('##'); }
        catch (e) {
          thrown = e;
          throw e;
        }
      }
    };
    var clicked = scope('<button data-e-handler="dom" data-e-handler-id="i" data-e-handler-event="click"></button>');
    _handlers(failing).start(clicked);
    clicked.firstChild.click();
    T.check('HND-3: a DOMException thrown by a handler: the error names the handler and has the original message',
      errors.length === 1 && /"dom" sequential: /.test(errors[0]) && errors[0].indexOf(thrown.message) !== -1, errors);
    T.check('HND-3: the DOMException is not modified', thrown instanceof DOMException && thrown.name === 'SyntaxError' && /##/.test(thrown.message), thrown && [thrown.name, thrown.message]);
    _handlers(failing).end(clicked);
    stage.removeChild(clicked);

    var started = scope('<i data-e-handler="dom" data-e-handler-id="k" data-e-handler-start></i>'), caught = null;
    _handlers.config({ errors: 'throw' });
    try { _handlers(failing).start(started); }
    catch (e) { caught = e; }
    finally { _handlers.config({ errors: 'console' }); }
    var cause = caught;
    for (var step = 0; step < 10 && cause && cause !== thrown && cause.cause; step++) { cause = cause.cause; }
    T.check('HND-3: in .start(), the error of the library names the handler and carries the DOMException in its "cause"',
      !!caught && /"dom" sequential: /.test(caught.message) && cause === thrown, caught && caught.message);
    _handlers(failing).end(started);
    stage.removeChild(started);

    var native = scope(
      '<details id="d1" data-e-handler="opened" data-e-handler-id="d1" data-e-handler-event="toggle"><summary>1</summary><details id="d2"><summary>2</summary></details></details>' +
      '<form id="form1" data-e-handler="opened" data-e-handler-id="f1" data-e-handler-event="invalid"><input id="field" required></form>'
    );
    var opened = [];
    var nativeGroup = { opened: function (event) { opened.push(event.type + ' of ' + event.target.id); } };
    _handlers(nativeGroup).start(native);
    native.querySelector('#d2').open = true;
    native.querySelector('#field').checkValidity();
    await T.wait(150);
    T.check('HND-7: toggle and invalid of a descendant do not run the handlers of its ancestors', opened.length === 0, opened);
    native.querySelector('#d1').open = true;
    await T.wait(150);
    T.check('Control: the toggle of the element itself runs its handler', opened.join() === 'toggle of d1', opened);
    _handlers(nativeGroup).end(native);
    stage.removeChild(native);

    // A field of a form hides the property of the form that has its name. Each name on its own: the form, a button
    // inside it and an element around it have handlers, and the form is unmounted and mounted
    var names = ['parentNode', 'hasAttribute', 'getAttribute', 'setAttribute', 'removeAttribute', 'querySelectorAll', 'contains', 'isConnected', 'getRootNode',
      'nodeType', 'nodeName', 'childNodes', 'firstChild', 'ownerDocument', 'replaceChild', 'isEqualNode', 'cloneNode', 'host', 'composedPath'];
    var ran = [], problems = [];
    var note = function (name) { return function () { ran.push(name + ' ' + (this.liveElement.isConnected === false ? 'out' : 'in')); }; };
    var formGroup = { page: note('page'), send: note('send'), hidden: function () {}, press: note('press') };
    names.forEach(function (name) {
      var box = scope('<section data-e-handler="page" data-e-handler-id="page" data-e-handler-event="click"><form data-e-handler="send" data-e-handler-id="form" data-e-handler-event="click" data-e-handler-propagation>' +
        '<input name="' + name + '"><button type="button" data-e-handler="press" data-e-handler-id="button" data-e-handler-event="click" data-e-handler-propagation>x</button></form>' +
        '<form data-e-handler="hidden" data-e-handler-id="hidden" data-e-handler-ignore><input name="' + name + '"></form></section>');
      ran = [];
      _handlers(formGroup).start(box);
      var button = box.querySelector('button'), before = errors.length;
      button.click();
      var hidden = box.querySelectorAll('form').length === 1 && formGroup.hidden.hidden.mount() && box.querySelectorAll('form').length === 2;
      var unmounted = formGroup.send.form && formGroup.send.form.unmount() && box.querySelectorAll('form').length === 1 && formGroup.send.form.mount() && box.querySelectorAll('form').length === 2;
      _handlers(formGroup).end(box);
      button.click();
      var left = Object.keys(formGroup.page).length + Object.keys(formGroup.send).length + Object.keys(formGroup.press).length;
      if (ran.join() !== 'press in,send in,page in' || !hidden || !unmounted || left || errors.length !== before) { problems.push([name, ran.join(), !!hidden, !!unmounted, left, errors.slice(before)]); }
      stage.removeChild(box);
    });
    T.check('T-HND-7: a form works whatever the names of its fields', problems.length === 0, problems);

    // A notice that hides itself with what the person typed in it. The section where it was is ended and started again
    // meanwhile, but not the start node of the notice.
    var noticeBox = scope('<section><p data-e-handler="notice" data-e-handler-id="notice" data-e-handler-event="click"><input><button data-e-handler="hide" data-e-handler-id="hide" data-e-handler-event="click"' +
      ' data-e-handler-propagation>x</button></p></section>'), noticed = [], show = null;
    var noticeGroup = {
      notice: function () { noticed.push('notice'); },
      hide: function () { noticed.push('hide'); var context = noticeGroup.notice.notice; context.unmount(); show = function () { return context.mount(); }; }
    };
    var hideButton = noticeBox.querySelector('button'), typed = noticeBox.querySelector('input');
    _handlers(noticeGroup).start(noticeBox);
    typed.value = 'typed';
    hideButton.click();
    _handlers(noticeGroup).end(noticeBox.firstChild);
    _handlers(noticeGroup).start(noticeBox.firstChild);
    var hiddenNow = noticeBox.querySelector('p') === null && noticed.join();
    var returned = show();
    hideButton.click();
    show();
    T.check('U-HND-1: an element that was unmounted during .end() and .start() comes back as it was, and responds',
      hiddenNow === 'hide,notice' && returned === typed.parentNode && noticeBox.contains(typed) && typed.value === 'typed' && noticed.join() === 'hide,notice,hide,notice', { ran: noticed, value: typed.value });
    // Ended by its start node, the same notice is shown for something else: it runs the functions of its last .start()
    hideButton.click();
    _handlers(noticeGroup).end(noticeBox);
    var kept = Object.keys(noticeGroup.notice).concat(Object.keys(noticeGroup.hide)).join();
    var nextNotice = { notice: function () { noticed.push('next notice'); }, hide: function () { noticed.push('next hide'); } };
    returned = show();
    _handlers(nextNotice).start(noticeBox);
    noticed = [];
    hideButton.click();
    T.check('V-HND-1: an unmounted element is ended by its start node, and mounted and started again with another group', kept === '' && returned === typed.parentNode && typed.value === 'typed' && noticed.join() === 'next hide,next notice', [kept, noticed]);
    nextNotice.notice.notice.unmount();
    noticeBox.innerHTML = '';
    _handlers(nextNotice).end();
    kept = Object.keys(nextNotice.notice).concat(Object.keys(nextNotice.hide)).join();
    T.check('U-HND-1: and .end() ends it once its comment is out of the page', kept === '', kept);
    stage.removeChild(noticeBox);

    // A button closes the dialog that it is inside. The dialog has no data-e-handler-propagation: the page must not get
    // the click, whatever the button does with the dialog.
    var ways = {
      'end': function (dialog) { _handlers(dialogGroup).end(dialog); },
      'end, remove': function (dialog) { _handlers(dialogGroup).end(dialog); dialog.parentNode.removeChild(dialog); },
      'unmount': function () { dialogGroup.dialog.dialog.unmount(); },
      'replace': function (dialog) {
        var next = dialog.cloneNode(true);
        next.setAttribute('data-v', '2');
        _handlers(dialogGroup).end(dialog);
        dialog.parentNode.replaceChild(next, dialog);
        _handlers(dialogGroup).start(next);
      }
    };
    var closing = null, closed = [], closedBy = {};
    var dialogGroup = {
      page: function () { closed.push('page'); },
      dialog: function () { closed.push('dialog ' + this.liveElement.getAttribute('data-v')); },
      close: function () { closed.push('close'); closing(this.liveElement.parentNode); }
    };
    Object.keys(ways).forEach(function (way) {
      var dialogBox = scope('<main data-e-handler="page" data-e-handler-id="page" data-e-handler-event="click"><div data-e-handler="dialog" data-e-handler-id="dialog" data-e-handler-event="click" data-v="1">' +
        '<button data-e-handler="close" data-e-handler-id="close" data-e-handler-event="click" data-e-handler-propagation>x</button></div></main>');
      closing = ways[way];
      closed = [];
      _handlers(dialogGroup).start(dialogBox);
      dialogBox.querySelector('button').click();
      closedBy[way] = closed.join();
      dialogBox.innerHTML = '';
      _handlers(dialogGroup).end(dialogBox);
      stage.removeChild(dialogBox);
    });
    T.check('U-HND-2: a handler that closes or replaces the dialog around it does not change which elements get the click',
      closedBy.end === 'close' && closedBy['end, remove'] === 'close' && closedBy.unmount === 'close,dialog 1' && closedBy.replace === 'close,dialog 2', closedBy);

    // this.initialElement of a field, when the handler of an element around it has filled it in during the same .start()
    var fillBox = scope('<form data-e-handler="fill" data-e-handler-id="form" data-e-handler-start><input data-e-handler="field" data-e-handler-id="text"><input type="checkbox" data-e-handler="field" data-e-handler-id="check">' +
      '<select data-e-handler="field" data-e-handler-id="select"><option>a</option><option>b</option></select></form>');
    var fillGroup = {
      fill: function () { var form = this.liveElement; form.elements[0].value = 'filled'; form.elements[1].checked = true; form.elements[2].value = 'b'; },
      field: function () {}
    };
    _handlers(fillGroup).start(fillBox);
    var initial = [fillGroup.field.text.initialElement.value, fillGroup.field.check.initialElement.checked, fillGroup.fill.form.initialElement.elements[0].value];
    T.check('U-HND-3: initialElement has the value that a field had when it was started', initial.join() === 'filled,true,', initial);
    _handlers(fillGroup).end(fillBox);
    stage.removeChild(fillBox);

    // The page pauses the clicks of <html> with Events
    var pauseBox = scope('<p data-e-handler="tell" data-e-handler-id="one" data-e-handler-event="click"></p><p data-e-handler="tell" data-e-handler-id="two" data-e-handler-event="click"></p>'), told = [];
    var pauseGroup = { tell: function () { told.push(this.liveElement.getAttribute('data-e-handler-id')); } }, root = document.documentElement;
    function clickBoth() {
      told = [];
      pauseBox.firstChild.click();
      pauseBox.lastChild.click();
      return told.join();
    }
    _handlers(pauseGroup).start(pauseBox.firstChild);
    var steps = [clickBoth()];
    _events(root).off('click', { pause: true });
    _handlers(pauseGroup).start(pauseBox.firstChild);
    steps.push(clickBoth());
    _handlers(pauseGroup).start(pauseBox.lastChild);
    steps.push(clickBoth());
    _events(root).on('click', { resume: true });
    steps.push(clickBoth());
    _events(root).off('click');
    steps.push(clickBoth());
    _handlers(pauseGroup).start(pauseBox);
    steps.push(clickBoth());
    _handlers(pauseGroup).end(pauseBox);
    steps.push(clickBoth());
    T.check('U-HND-4: .start() respects what the page paused with Events, and registers again what it removed', steps.join('|') === 'one||two|one,two||one,two|', steps);
    stage.removeChild(pauseBox);

    // The document of an <iframe>
    var frame = stage.appendChild(document.createElement('iframe')), inFrame = [];
    frame.contentDocument.body.innerHTML = '<p data-e-handler="log" data-e-handler-id="p" data-e-handler-event="click"><b>x</b></p>';
    var frameGroup = { log: function (event) { inFrame.push(event.type + ' of ' + event.target.nodeName); } };
    _handlers(frameGroup).start(frame.contentDocument);
    frame.contentDocument.querySelector('b').click();
    document.body.click();
    T.check('T-HND-15: the handlers of the document of an <iframe> run with its events', inFrame.join() === 'click of B', inFrame);
    _handlers(frameGroup).end(frame.contentDocument);
    frame.contentDocument.querySelector('b').click();
    T.check('Control: and .end() with that document ends them', inFrame.length === 1 && Object.keys(frameGroup.log).length === 0, inFrame);
    stage.removeChild(frame);

    // Each document that an <iframe> loads has the same HTML, with the same ID, and it is started as the previous ones
    frame = document.createElement('iframe');
    var painted = [], pageGroup = { mark: function () { painted.push(this.liveElement === frame.contentDocument.querySelector('p')); } };
    var loadFrame = function () { return new Promise(function (resolve) { frame.onload = resolve; if (frame.parentNode) { frame.contentWindow.location.reload(); } else { stage.appendChild(frame); } }); };
    frame.srcdoc = '<p data-e-handler="mark" data-e-handler-id="mark" data-e-handler-event="click">x</p>';
    for (var visit = 0; visit < 3; visit++) {
      await loadFrame();
      _handlers(pageGroup).start(frame.contentDocument);
      frame.contentDocument.querySelector('p').click();
    }
    T.check('Z-HND-2: the element of the document that an <iframe> has loaded takes the place of the one of the previous document', painted.join() === 'true,true,true', painted);
    stage.removeChild(frame);
    _handlers(pageGroup).end();
    T.check('Z-HND-2: .end() without arguments also ends the ones of a document that is no longer in the page', !Object.keys(pageGroup.mark).length, Object.keys(pageGroup.mark));

    // Chrome fires "blur" while it takes out the element that has the focus
    var editBox = scope('<input data-e-handler="edit" data-e-handler-id="edit" data-e-handler-event="keydown blur">'), edits = [];
    var editGroup = { edit: function (event) { this.unmount(); edits.push(event.type + ' ' + this.mounted); } };
    _handlers(editGroup).start(editBox);
    errors.length = 0;
    editBox.firstChild.focus();
    editBox.firstChild.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    T.check('Z-HND-8: unmount() of the element that has the focus, whose "blur" handler unmounts it too', /^(blur false,)?keydown false$/.test(edits.join()) && !errors.length && editBox.firstChild.nodeType === 8, [edits, errors]);
    T.check('Control: and mount() returns it to its place', editGroup.edit.edit.mount() === editBox.firstChild && editBox.firstChild.nodeName === 'INPUT', editBox.innerHTML);
    _handlers(editGroup).end(editBox);
    stage.removeChild(editBox);

    T.done();
  }
  catch (e) {
    T.done(e);
  }
  finally {
    window.removeEventListener('error', onError);
  }
})();
