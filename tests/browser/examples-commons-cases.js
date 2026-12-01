// The handlers shared by the example apps (examples/shared/estructura.handlers.commons.js), called one by one. The file
// is loaded with stand-ins for the extensions it uses: _handlers keeps the handlers object that the file registers,
// and _routing and _http record their calls. The sessions go to the sessionStorage of this page, with a clock set
// by the test. This page is /test/examples-commons.html, so the folder of the page is "/test/".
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
    commons.signout.call({ initialElement: { dataset: {} } });
  }

  try {
    sessionStorage.clear();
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
    T.check('H-12.1c: signing out an hour after signing in removes the session (data.del)', sessionStorage.length === 0, sessionStorage.length);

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

    // forms, as the sign-in form runs it, with the given response text
    var form = document.createElement('form');
    form.innerHTML = '<input name="user" value="user"><input name="password" value="secret">';
    document.body.appendChild(form);
    var submit = function (responseText) {
      var ctx = { liveElement: form, initialElement: { dataset: { eHandlerId: 'signin-form', eHandlerData: '/auth/signin' } }, delivered: [] };
      ctx.connect = function (state, data) { ctx.delivered.push([state, data instanceof Error ? data.message : data]); };
      var error;
      request = null;
      respond = function (options) { options.onSuccess(responseText); };
      try { commons.forms.call(ctx, { preventDefault: function () {} }); }
      catch (e) { error = describe(e); }
      finally { respond = null; }
      return { url: request && request.url, delivered: ctx.delivered, thrown: error };
    };

    var sent = submit('{"signin-form": {"success": "Access granted."}}');
    T.check('H-12.1d: forms requests its route from the folder of the page ("/test/auth/signin", without the file name)', sent.url === '/test/auth/signin', sent.url);
    T.check('Control: forms delivers the object of its ID as success', JSON.stringify(sent.delivered) === '[["success",{"success":"Access granted."}]]', sent);
    sent = submit('{"error": "Wrong password."}');
    T.check('Control: forms delivers {"error": ...} as an error', !sent.thrown && JSON.stringify(sent.delivered) === '[["error","forms: Wrong password."]]', sent);
    sent = submit('null');
    T.check('H-12.1d: a "null" JSON response is delivered as an error instead of throwing a TypeError',
      !sent.thrown && JSON.stringify(sent.delivered) === '[["error","forms: Response format not supported, Object required."]]', sent);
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
