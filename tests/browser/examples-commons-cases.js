// The handlers shared by the example apps (examples/shared/estructura.handlers.commons.js), called one by one. The file
// is loaded with the core, the DOM extension and stand-ins for the others that it uses: _handlers keeps the handlers
// object that the file registers, and _routing and _http record their calls. The sessions go to the sessionStorage of
// this page, with a clock set by the test. This page is /test/examples-commons.html, so the folder of the page is
// "/test/".
(async function () {
  var commons, routingCalls = [], request = null, respond = null;

  window._handlers = function (handlers) {
    commons = handlers;
    return { public: function () {} };
  };
  window._routing = {
    start: function (options) { routingCalls.push(['start', options]); return false; },
    base: function (path) { routingCalls.push(['base', path]); },
    redirect: function (path) { routingCalls.push(['redirect', path]); }
  };
  window._http = function (options) {
    request = options;
    if (respond) { respond(options); }
  };
  // The listeners of window by their registered name, as "online.checkConnection"
  var listeners = {};
  window._events = function () {
    return {
      on: function (name, fn) { (listeners[name] = listeners[name] || []).push(fn); },
      off: function (name) { delete listeners[name]; }
    };
  };

  function load(src) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = function () { reject(new Error('could not load ' + src)); };
      document.head.appendChild(script);
    });
  }

  // Runs fn with the clock of the page at the given time (new Date() and Date.now())
  var RealDate = Date;
  function at(time, fn) {
    window.Date = class extends RealDate {
      constructor(...args) {
        if (args.length) { super(...args); }
        else { super(time); }
      }
      static now() { return time; }
    };
    try { return fn(); }
    finally { window.Date = RealDate; }
  }

  function describe(e) {
    return e ? e.name + ': ' + e.message : e;
  }

  // The data of the sign-in response that signedInSession saves (auth/signin of the auth example)
  function signInData(user) {
    return { success: 'Access granted.', token: 'abcdefghijklmnopqrstuvwxyz1234567890', handler: 'signedIn', user: user };
  }

  // signedInCheck, as the sign-in and the start of the page run it: the session that it connects, or the error
  function readSession() {
    var ctx = { liveElement: { dataset: { eHandlerId: 'notSignedIn' } }, connected: null };
    ctx.connect = function (session) { ctx.connected = session; };
    commons.signedInCheck.call(ctx, { test: true });
    return { session: ctx.connected, error: ctx.error };
  }

  function signOut() {
    var connected = [];
    commons.signout.call({ initialElement: { dataset: {} }, connect: function (value) { connected.push(value); } });
    return connected;
  }

  try {
    sessionStorage.clear();
    await load('/estructura.umd.js');
    await load('/extensions/dom/estructura.dom.js');
    await load('/examples/shared/estructura.handlers.commons.js');
    if (!commons) { throw new Error('the file did not register its handlers'); }
    // signedInCheck shows the route of the session: the "signedIn" route of the auth example, already mounted
    commons.routes.signedIn = { mounted: true, initialElement: { dataset: { eHandlerRoute: '/account' } } };

    var thrown;
    try { commons.notification.call({}, { success: 'Done.' }); }
    catch (e) { thrown = e; }
    T.check('H-12.1b: notification without its element throws its own message instead of a ReferenceError',
      !!thrown && thrown.name === 'Error' && thrown.message === 'notification: "data-e-handler-id" required.', describe(thrown));

    // routesStart, as <main> of the auth example runs it: the views of the routes are inside the element
    var main = document.createElement('main');
    main.setAttribute('data-e-handler-id', 'routesContainer');
    main.innerHTML = '<div><div data-e-current-route data-e-handler-route="/"></div></div>';
    document.body.appendChild(main);
    var routesContext = { initialElement: main, liveElement: main };
    commons.routesStart.call(routesContext);
    var bases = routingCalls.filter(function (call) { return call[0] === 'base'; }).map(function (call) { return call[1]; });
    T.check('H-12.1d: routesStart takes the folder of the page as the base of the routes ("/test/", without the file name)', bases.join() === '/test/', bases);

    main.removeChild(main.firstChild);
    var message;
    try { commons.routesStart.call(routesContext); }
    catch (e) { message = e.message; }
    T.check('H-12.1b: a later routesStart names "data-e-current-route" when the views of the routes have left the DOM',
      message === 'routesStart: "data-e-current-route" Node is disconnected from DOM.', message);
    document.body.removeChild(main);

    var empty = document.createElement('main');
    empty.setAttribute('data-e-handler-id', 'empty');
    document.body.appendChild(empty);
    message = undefined;
    try { commons.routesStart.call({ initialElement: empty, liveElement: empty }); }
    catch (e) { message = e.message; }
    T.check('Control: routesStart reports a container without data-e-current-route', message === 'routesStart: "data-e-current-route" not found.', message);
    document.body.removeChild(empty);

    // Sessions. The former key changed at the start of each hour: the saved times are one second before one.
    var HOUR = 3600000;
    var saved = Date.UTC(2026, 0, 15, 10, 59, 59);
    at(saved, function () { commons.signedInSession(signInData('Username')); });
    var read = at(saved + 1000, readSession);
    T.check('H-12.1c: a session saved at 10:59:59 is found at 11:00:00', !!read.session && read.session.user === 'Username', read);
    read = at(saved + 3 * HOUR - 60000, readSession);
    T.check('H-12.1c: the session lasts 3 hours: it is found 2 h 59 min after it was saved', !!read.session && read.session.user === 'Username', read);
    read = at(saved + 3 * HOUR + 60000, readSession);
    T.check('H-12.1c: 3 hours after it was saved the session has expired and is removed from the store',
      !read.session && sessionStorage.length === 0, { read: read, stored: sessionStorage.length });

    sessionStorage.clear();
    at(saved, function () { commons.signedInSession(signInData('Username')); });
    at(saved + HOUR, signOut);
    T.check('H-12.1c: signing out an hour after signing in removes the session', sessionStorage.length === 0, sessionStorage.length);

    sessionStorage.clear();
    var halfPast = Date.UTC(2026, 0, 15, 10, 30, 0);
    at(halfPast, function () { commons.signedInSession(signInData('Username')); });
    routingCalls.length = 0;
    read = at(halfPast + 60000, readSession);
    T.check('Control: a session is found a minute after it was saved, with its fields and the route of its handler',
      !!read.session && read.session.user === 'Username' && read.session.handler === 'signedIn' && read.session.token === '********' &&
      JSON.stringify(routingCalls) === '[["redirect","/account"]]', { read: read, routing: routingCalls });
    routingCalls.length = 0;
    at(halfPast + 120000, signOut);
    T.check('Control: signing out in the same hour removes the session and goes to "/"',
      sessionStorage.length === 0 && JSON.stringify(routingCalls) === '[["redirect","/"]]', { stored: sessionStorage.length, routing: routingCalls });

    // signedInSession checks that the fields are there, but JSON leaves a function out: the stored session has no "user"
    sessionStorage.clear();
    commons.signedInSession(signInData(function () {}));
    read = readSession();
    T.check('H-12.1c: a stored session without a required field ("user") is rejected', !read.session && read.error === '"user" required.', read);

    sessionStorage.clear();
    var name = String.fromCharCode(0x141) + 'ukasz ' + String.fromCharCode(0xD83D, 0xDE00);
    var saveError;
    try { commons.signedInSession(signInData(name)); }
    catch (e) { saveError = describe(e); }
    read = readSession();
    var stored = sessionStorage.length === 1 ? JSON.parse(atob(sessionStorage.getItem(sessionStorage.key(0)))) : null;
    T.check('H-12.1c: a user name with characters above U+00FF (L with stroke, an emoji) is saved and read back, also with atob() and JSON.parse()',
      !saveError && !!read.session && read.session.user === name && !!stored && stored.user === name, { saveError: saveError, read: read, stored: stored });

    sessionStorage.clear();
    var latin = 'Jos' + String.fromCharCode(0xE9) + ' Nu' + String.fromCharCode(0xF1) + 'ez';
    commons.signedInSession(signInData(latin));
    read = readSession();
    T.check('Control: a user name with Latin-1 characters is saved and read back', !!read.session && read.session.user === latin, read);
    sessionStorage.clear();

    // A session whose content was changed by hand
    commons.signedInSession(signInData('Username'));
    var key = sessionStorage.key(0), altered = JSON.parse(atob(sessionStorage.getItem(key)));
    altered.user = 'Another';
    sessionStorage.setItem(key, btoa(JSON.stringify(altered)));
    read = readSession();
    T.check('EXA-3: a session whose content has changed is rejected and removed', !read.session && read.error === 'Session altered.' && sessionStorage.length === 0, { read: read, stored: sessionStorage.length });
    sessionStorage.setItem(key, 'not a session');
    signOut();
    T.check('EXA-3: sign out removes the session, whatever its content is', sessionStorage.length === 0, sessionStorage.length);

    // T-EXA-1: the store is full. Its error, a DOMException, does not allow another name to be written in it
    var setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function () { throw new DOMException('The store is full.', 'QuotaExceededError'); };
    message = undefined;
    try { commons.signedInSession(signInData('Username')); }
    catch (e) { message = e.message; }
    finally { Storage.prototype.setItem = setItem; }
    T.check('T-EXA-1: an error of the store keeps its message', message === 'The store is full.', message);
    var unreadable = ['%%%', btoa('{'), btoa('null'), btoa('{}'), btoa('{"checksum":1}'), btoa('{"timestamp":' + new Date().getTime() + '}')].map(function (content) {
      sessionStorage.setItem(btoa('handlers.commons.session'), content);
      return [readSession().error, sessionStorage.length];
    });
    T.check('T-EXA-1: a session that cannot be read is rejected and removed', unreadable.every(function (result) { return result.join() === 'Session altered.,0'; }), unreadable);

    // notification: the text that it shows for each kind of data, the state of its element and the one that it passes on
    var notice = document.createElement('p');
    function notify(event) {
      var ctx = { initialElement: notice, liveElement: notice }, passed;
      ['success', 'error'].forEach(function (state) { Object.defineProperty(ctx, state, { set: function (value) { passed = state + ' ' + value; } }); });
      commons.notification.call(ctx, event);
      return [notice.textContent, Object.keys(notice.dataset).sort().join(' '), passed].join('|');
    }
    var notices = [
      { loading: 'Wait.', message: 'm' }, { loading: true, message: 'm' }, { loading: true }, { error: 'Wrong.', message: 'm' }, { error: true, message: 'm' }, { error: true },
      { success: 'Done.', message: 'm' }, { message: 'm' }, {}, 'text', new Error('failed'), Object.assign(new Error('failed'), { notice: 'n' })
    ].map(notify);
    T.check('T-EXA-6: notification shows the text of the data, its message or a default one, and marks its element', notices.join() === [
      'Wait.|hidden loading|success Wait.', 'm|hidden loading|success m', 'Loading…|hidden loading|success Loading…',
      'Wrong.|error hidden|error Wrong.', 'm|error hidden|error m', 'Error.|error hidden|error Error.',
      'Done.|hidden success|success Done.', 'm|hidden success|success m', 'Success.|hidden success|success Success.',
      'text|error hidden|error text', 'failed|error hidden|error failed', 'n|error hidden|error n'
    ].join(), notices);

    // null: there is nothing to say
    var original = document.createElement('p');
    original.textContent = 'Original.';
    commons.notification.call({ initialElement: original, liveElement: notice }, null);
    T.check('X-EXA-16: with null, notification hides the notice and leaves its original text', notice.outerHTML === '<p data-hidden="">Original.</p>', notice.outerHTML);

    // originalContent, for what a session leaves in the page: the sign out runs the handlers of its -connect
    var used = document.createElement('p');
    used.innerHTML = 'Report of <b>Ana</b>';
    commons.originalContent.call({ initialElement: original, liveElement: used });
    T.check('X-EXA-15: originalContent leaves the element as it was, and signout runs its connected handlers', used.innerHTML === 'Original.' && signOut().join('|') === [null].join('|'), used.outerHTML);

    // textFromObject: only the texts
    var field = document.createElement('p');
    field.dataset.eHandlerField = 'name';
    field.textContent = 'before';
    var texts = [{ other: 'x' }, { name: 3 }, { name: 'Eva' }, { name: '' }].map(function (data) {
      commons.textFromObject.call({ initialElement: field, liveElement: field }, data);
      return field.textContent;
    });
    T.check('T-EXA-6: textFromObject writes the field if it is a text', texts.join() === 'before,before,Eva,', texts);

    // checkConnection, as each sign in runs it
    var connection = { connect: function () {} };
    commons.checkConnection.call(connection);
    commons.checkConnection.call(connection);
    var registered = Object.keys(listeners).map(function (name) { return name + ' ' + listeners[name].length; }).sort();
    signOut();
    T.check('EXA-2: a second sign in does not add listeners, and sign out removes them',
      registered.join() === 'offline.checkConnection 1,online.checkConnection 1' && Object.keys(listeners).length === 0, { registered: registered, left: Object.keys(listeners) });

    // listFromObjectsArray: what it delivers for each object
    function list(fields, objects) {
      var delivered = [], ctx = { initialElement: { dataset: { eListFromObjectsArrayFields: fields } } };
      Object.defineProperty(ctx, 'success', { set: function (value) { delivered.push(value); } });
      commons.listFromObjectsArray.call(ctx, objects);
      return delivered;
    }
    var delivered = list('n, id, active', [{ n: 0, id: '', active: false, other: 1 }, null, { other: 1 }]);
    T.check('EXA-4: listFromObjectsArray delivers the fields with an empty or false value', JSON.stringify(delivered) === '[{"n":0,"id":"","active":false}]', delivered);
    message = undefined;
    try { list(undefined, [{ n: 1 }]); }
    catch (e) { message = e.message; }
    T.check('EXA-4: without a list of fields it says so', message === 'listFromObjectsArray: Fields list must have comma separated values.', message);

    // The storage of the tab is blocked: the session is kept in memory
    var storage = Object.getOwnPropertyDescriptor(window, 'sessionStorage'), former = commons, blockedError = null, inMemory = [];
    Object.defineProperty(window, 'sessionStorage', { configurable: true, get: function () { throw new DOMException('Access is denied for this document.', 'SecurityError'); } });
    try {
      await load('/examples/shared/estructura.handlers.commons.js?blocked');
      commons.routes.signedIn = former.routes.signedIn;
      inMemory.push(readSession().error);
      commons.signedInSession(signInData('Username'));
      read = readSession();
      inMemory.push(read.session && read.session.user);
      signOut();
      inMemory.push(readSession().error);
    }
    catch (e) { blockedError = describe(e); }
    finally {
      Object.defineProperty(window, 'sessionStorage', storage);
      T.check('X-EXA-4: with the storage of the tab blocked, the handlers work and the session is kept in memory',
        !blockedError && commons !== former && inMemory.join() === 'Session not found or expired.,Username,Session not found or expired.', [blockedError, inMemory]);
      commons = former;
    }

    // An error stays for longer than what went well
    var realTimeout = window.setTimeout, times = [];
    window.setTimeout = function (callback, time) { times.push(time); return 0; };
    try {
      notify({ success: 'Done.' });
      commons.temporalShow.call({ initialElement: notice, liveElement: notice });
      notify({ error: 'Wrong.' });
      commons.temporalShow.call({ initialElement: notice, liveElement: notice });
    }
    finally { window.setTimeout = realTimeout; }
    T.check('X-EXA-11: each notice has its own time, and an error more than the others', times.length === 2 && times[1] > times[0], times);

    // forms, as the sign-in form runs it, with the given response text
    var form = document.createElement('form');
    form.innerHTML = '<input name="user" value="user"><input name="password" type="password" value="secret">';
    document.body.appendChild(form);
    var submit = function (responseText) {
      var ctx = { liveElement: form, initialElement: { dataset: { eHandlerId: 'signin-form', eHandlerData: '/auth/signin' } }, delivered: [] };
      // The first one removes the notice of the previous attempt
      ctx.connect = function (state, data) { ctx.delivered.push([state, data instanceof Error ? data.message + '|' + data.notice : data]); };
      var error;
      request = null;
      // As _http delivers it with { responseType: 'json' }
      respond = function (options) {
        if (options.responseType === 'json') { options.onSuccess(JSON.parse(responseText)); }
      };
      try { commons.forms.call(ctx, { preventDefault: function () {} }); }
      catch (e) { error = describe(e); }
      finally { respond = null; }
      return { url: request && request.url, delivered: ctx.delivered, thrown: error };
    };

    var absolute = document.createElement('i');
    absolute.dataset.eHandlerData = 'auth/signin?next=https://example.com';
    respond = null;
    var waiting = { liveElement: form, initialElement: absolute, connect: function (state) { waiting.delivered.push(state); }, delivered: [] };
    commons.forms.call(waiting, { preventDefault: function () {} });
    T.check('EXA-7: a relative address with a URL in its query is still relative', request.url === '/test/auth/signin?next=https://example.com', request.url);

    // X-EXA-2: a second click before the response, and after it
    var first = request, states = [form.getAttribute('aria-busy')];
    commons.forms.call(waiting, { preventDefault: function () {} });
    states.push(request === first);
    first.onError(new Error('late'));
    states.push(form.getAttribute('aria-busy'));
    commons.forms.call(waiting, { preventDefault: function () {} });
    states.push(request === first);
    request.onError(new Error('late'));
    // Two connections for each request: the notice that is removed, and the new one
    T.check('X-EXA-2: a form sends nothing else until its response arrives, or until the time limit', states.join() === 'true,true,,false' && waiting.delivered.join() === 'error,error,error,error' && first.timeout > 0, [states, waiting.delivered, first.timeout]);

    var sent = submit('{"signin-form": "Wrong password."}'), password = form.querySelector('[type="password"]'), kept = password.value;
    sent = submit('{"signin-form": {"success": "Access granted."}}');
    T.check('X-EXA-3: the password stays while it has to be corrected, and leaves the form once it has been used', kept === 'secret' && password.value === '' && form.querySelector('[name="user"]').value === 'user', [kept, password.value]);
    T.check('H-12.1d: forms requests its route from the folder of the page ("/test/auth/signin", without the file name)', sent.url === '/test/auth/signin', sent.url);
    T.check('Control: forms delivers the object of its ID as success', JSON.stringify(sent.delivered) === '[["error",null],["success",{"success":"Access granted."}]]', sent);
    sent = [submit('{"error": "Wrong password."}'), submit('{"signin-form": "Wrong password."}')];
    T.check('Control: forms delivers what the server rejects as an error, with the words of the server', sent.every(function (one) {
      return !one.thrown && JSON.stringify(one.delivered) === '[["error",null],["error","Wrong password.|Wrong password."]]';
    }), sent);
    // X-EXA-17: one that is stopped with the browser, and data with which the session cannot be opened
    var stopped = request;
    form.setAttribute('aria-busy', 'true');
    stopped.onAbort();
    T.check('X-EXA-17: a request that is stopped with the browser lets the form be sent again', !form.hasAttribute('aria-busy'));
    password.value = 'secret';
    var unopened = { liveElement: form, initialElement: { dataset: { eHandlerId: 'signin-form', eHandlerData: '/auth/signin' } }, delivered: [] }, warning, warnOnce = console.warn;
    unopened.connect = function (state, data) {
      if (state === 'success') { throw new Error('no token'); }
      unopened.delivered.push(data && data.message + '|' + data.notice);
    };
    respond = function (options) { options.onSuccess({ 'signin-form': {} }); };
    console.warn = function (label, text) { warning = label + ' ' + text; };
    try { commons.forms.call(unopened, { preventDefault: function () {} }); }
    catch (e) { unopened.delivered.push(describe(e)); }
    finally { respond = null; console.warn = warnOnce; }
    T.check('X-EXA-17: an answer with which the session cannot be opened is an error with its notice, and the password stays', unopened.delivered.join(',') === ',no token|The request could not be completed. Try again.' && warning === 'forms: no token' && password.value === 'secret' && !form.hasAttribute('aria-busy'), [unopened.delivered, warning, password.value]);

    // What is not an answer for the person who uses the page is in the console, for whoever develops it
    var warned = [], realWarn = console.warn, wrong = ['null', '"text"', '3', '[]', '{}', '{"signin-form": 3}', '{"signin-form": null}', '{"signin-form": ""}', '{"error": ""}', '{"error": null}', '{"error": {"code": 1}}'];
    console.warn = function (label, text) { warned.push(label + ' ' + text); };
    try { sent = wrong.map(submit); }
    finally { console.warn = realWarn; }
    T.check('H-12.1d: a "null" JSON response, or another one that is not the expected one, is delivered as an error, with a notice that can be understood', sent.every(function (one) {
      return !one.thrown && one.delivered.length === 2 && one.delivered[1][0] === 'error' && /\|The request could not be completed\. Try again\.$/.test(one.delivered[1][1]);
    }) && warned.length === wrong.length && warned[0] === 'forms: Response format not supported, Object required.' && warned[4] === 'forms: Response Object."signin-form" required as Object.', [sent, warned]);
    var failed = { liveElement: form, initialElement: absolute, connect: function (state, data) { failed.delivered = [state, data]; } }, networkError = new Error('offline');
    respond = function (options) { options.onError(networkError); };
    commons.forms.call(failed, { preventDefault: function () {} });
    respond = null;
    T.check('REP-3: forms delivers a request that fails as an error', failed.delivered[0] === 'error' && failed.delivered[1] === networkError, failed.delivered);
    T.check('X-EXA-12: its notice is for the person who uses the page', notify(networkError).split('|')[0] === 'The request could not be completed. Try again.', notify(networkError));
    document.body.removeChild(form);

    T.done();
  }
  catch (e) {
    T.done(e);
  }
  finally {
    window.Date = RealDate;
    sessionStorage.clear();
  }
})();
