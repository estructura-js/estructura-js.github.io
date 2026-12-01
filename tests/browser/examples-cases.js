// The example apps and the live demos of the documentation, each one in a frame and used as a person would. The auth
// example (examples/auth-multiuser-interface): sign up, sign in, create tickets and sign out, in English, in Spanish and
// from the URL that ends in /index.html. Then the point of sale example and the demos of the Events and Handlers pages.
// The frames share the sessionStorage of this page: it is cleared before each one, so no session signs it in.
(async function () {
  var AUTH = '/examples/auth-multiuser-interface/', AUTH_ES = '/es/examples/auth-multiuser-interface/';

  function until(condition, ms) {
    var end = Date.now() + (ms || 8000);
    return new Promise(function (resolve) {
      (function poll() {
        var ok = false;
        try { ok = !!condition(); } catch (e) {}
        if (ok || Date.now() > end) { resolve(ok); return; }
        setTimeout(poll, 50);
      })();
    });
  }

  // The arguments of a console call as text; the handlers also log objects without a prototype
  function text(args) {
    return Array.prototype.map.call(args, function (value) {
      try { return String(value); }
      catch (e) { return Object.prototype.toString.call(value); }
    }).join(' ');
  }

  // Opens url in a new frame and records the uncaught errors, console.error and console.log calls of the page after
  // it loaded
  var opened = [];
  async function open(url) {
    sessionStorage.clear();
    var frame = document.createElement('iframe');
    frame.style.width = '1100px';
    frame.style.height = '900px';
    document.body.appendChild(frame);
    opened.push(frame);
    await new Promise(function (resolve) { frame.onload = resolve; frame.src = url; });
    var win = frame.contentWindow, page = { frame: frame, win: win, doc: frame.contentDocument, errors: [], logs: [] };
    win.addEventListener('error', function (e) { page.errors.push('uncaught: ' + e.message); });
    var consoleError = win.console.error, consoleLog = win.console.log;
    win.console.error = function () { page.errors.push('console.error: ' + text(arguments)); return consoleError.apply(this, arguments); };
    win.console.log = function () { page.logs.push(text(arguments)); return consoleLog.apply(this, arguments); };
    return page;
  }

  // Runs a group of checks and then removes its frames; an exception fails the group without hiding the groups that
  // follow
  async function scenario(name, fn) {
    try { await fn(); }
    catch (e) { T.check(name + ': ended with an exception', false, String((e && e.stack) || e)); }
    finally {
      opened.splice(0).forEach(function (frame) { document.body.removeChild(frame); });
    }
  }

  // The auth example, once its handlers started: the signed-in section (data-e-handler-ignore) leaves the DOM
  async function openAuth(url) {
    var page = await open(url);
    await until(function () { return !page.doc.querySelector('[data-e-handler-id="signedIn"]'); }, 3000);
    return page;
  }

  function signedIn(page) { return !!page.doc.getElementById('app'); }
  function tickets(page) { return page.doc.querySelectorAll('.tickets-list .ticket').length; }

  // Fills a form of the page and submits it, as its button does
  function submit(page, id, values) {
    var form = page.doc.querySelector('[data-e-handler-id="' + id + '"]');
    for (var name in values) { form.querySelector('[name="' + name + '"]').value = values[name]; }
    form.requestSubmit();
    return form;
  }

  function signIn(page) { return submit(page, 'signin-form', { user: 'user', password: 'secret', workspace: 'ws' }); }

  function createTicket(page, value) {
    page.doc.querySelector('[name="ticket-value"]').value = value;
    page.doc.querySelector('[data-e-handler-id="ticket-btn"]').click();
  }

  // Box sizes and computed styles that differ between two elements or between their descendants
  function differences(win, a, b) {
    var properties = ['display', 'position', 'width', 'height', 'margin', 'padding', 'border-bottom', 'font', 'line-height', 'color', 'background-color', 'list-style-type', 'text-align', 'cursor'];
    var nodesA = [a].concat(Array.from(a.querySelectorAll('*'))), nodesB = [b].concat(Array.from(b.querySelectorAll('*')));
    if (nodesA.length !== nodesB.length) { return ['different descendants']; }
    var found = [];
    nodesA.forEach(function (node, i) {
      var styleA = win.getComputedStyle(node), styleB = win.getComputedStyle(nodesB[i]);
      properties.forEach(function (property) {
        if (styleA.getPropertyValue(property) !== styleB.getPropertyValue(property)) {
          found.push(node.className + ' ' + property + ': ' + styleA.getPropertyValue(property) + ' / ' + styleB.getPropertyValue(property));
        }
      });
      var boxA = node.getBoundingClientRect(), boxB = nodesB[i].getBoundingClientRect();
      if (boxA.width !== boxB.width || boxA.height !== boxB.height) {
        found.push(node.className + ' box: ' + boxA.width + 'x' + boxA.height + ' / ' + boxB.width + 'x' + boxB.height);
      }
    });
    return found;
  }

  // Signs up in the auth example at url: the notice, the message of the response and what is left of the form
  async function signUp(url) {
    var expected = (await (await fetch(url + 'auth/signup/')).json())['signup-form'].success;
    var page = await openAuth(url);
    page.doc.querySelector('[data-e-handler-id="signup-header"]').click();
    var form = submit(page, 'signup-form', { user: 'new-user', password: 'secret', workspace: 'ws' });
    var notice = page.doc.querySelector('[data-e-handler-id="signup-notif"]');
    await until(function () { return notice.hasAttribute('data-success') || !form.querySelector('[name="user"]'); }, 5000);
    var user = form.querySelector('[name="user"]');
    return {
      notice: notice.isConnected && notice.hasAttribute('data-success') && notice.getAttribute('data-hidden') === 'no' ? notice.textContent : null,
      expected: expected,
      inputs: form.querySelectorAll('input').length,
      user: user && user.value
    };
  }

  await scenario('Auth example', async function () {
    var page = await openAuth(AUTH);
    var doc = page.doc, win = page.win;
    T.check('Control: at start the signed-in section is unmounted (data-e-handler-ignore) and the sign-in form is shown',
      !signedIn(page) && !!doc.querySelector('[data-e-handler-id="signin-form"]'), doc.body.innerHTML.slice(0, 300));

    var signupBox = doc.getElementById('signup');
    doc.querySelector('[data-e-handler-id="signup-header"]').click();
    T.check('Control: a click on "Sign up" opens its box (accordion)', signupBox.getAttribute('data-hidden') === 'no', signupBox.outerHTML.slice(0, 120));

    signIn(page);
    var shown = await until(function () { return signedIn(page) && tickets(page) >= 20; });
    T.check('Control: sign in mounts the signed-in section with its 20 tickets', shown && tickets(page) === 20, { signedIn: signedIn(page), tickets: tickets(page) });
    var username = doc.querySelector('[data-e-handler-id="signedIn-username"]');
    T.check('Control: sign in shows the user name (textFromObject)', !!username && username.textContent === 'Username', username && username.textContent);
    T.check('Control: sign in goes to the /account route of the example', win.location.pathname === AUTH + 'account', win.location.pathname);

    var list = doc.querySelector('.tickets-list');
    var items = Array.prototype.map.call(list.children, function (child) { return child.nodeName + '.' + child.className; });
    T.check('H-12.1d: the tickets are <li> elements of their <ol>', list.nodeName === 'OL' && items.length === 20 && items.every(function (item) { return item === 'LI.ticket'; }), items.slice(0, 3));

    // The look does not depend on the element: the former markup, a <div class="ticket">, next to a ticket
    var ticket = list.querySelector('.ticket'), different = ['no ticket'];
    if (ticket) {
      var former = doc.createElement('div');
      former.className = 'ticket';
      former.innerHTML = ticket.innerHTML;
      list.insertBefore(former, ticket.nextSibling);
      different = differences(win, ticket, former);
      list.removeChild(former);
    }
    T.check('Control: a ticket looks the same as the <div class="ticket"> of the former markup (boxes and styles)', different.length === 0, different);

    createTicket(page, 'T-1');
    await T.wait(300);
    T.check('Control: one click on "Create ticket" adds exactly one ticket and clears the input',
      tickets(page) === 21 && doc.querySelector('[name="ticket-value"]').value === '', { tickets: tickets(page), input: doc.querySelector('[name="ticket-value"]').value });

    doc.querySelector('[data-e-handler-id="signout-btn"]').click();
    var out = await until(function () { return !signedIn(page); });
    T.check('Control: sign out unmounts the signed-in section and goes back to the folder of the example',
      out && win.location.pathname === AUTH, { signedIn: signedIn(page), path: win.location.pathname });

    signIn(page);
    shown = await until(function () { return signedIn(page) && tickets(page) >= 41; });
    T.check('Control: sign in again (.end(node) + .start(node)) adds 20 tickets and keeps the previous 21', shown && tickets(page) === 41, { signedIn: signedIn(page), tickets: tickets(page) });
    createTicket(page, 'T-2');
    await T.wait(300);
    T.check('Control: after the second sign in, one click on "Create ticket" adds exactly one ticket', tickets(page) === 42, tickets(page));

    doc.querySelector('[data-e-handler-id="signout-btn"]').click();
    out = await until(function () { return !signedIn(page); });
    T.check('Control: the second sign out unmounts the signed-in section again', out && win.location.pathname === AUTH, { signedIn: signedIn(page), path: win.location.pathname });

    await T.wait(1200); // the core writes its queued console messages a moment later
    T.check('Control: no uncaught error or console.error in the auth example after it loaded', page.errors.length === 0, page.errors);
  });

  await scenario('H-12.1a', async function () {
    var signup = await signUp(AUTH);
    T.check('H-12.1a: after a sign-up the notice shows the message of the response and the form keeps its fields',
      signup.notice === signup.expected && signup.inputs === 5 && signup.user === 'new-user', signup);
  });
  await scenario('H-12.1a (Spanish)', async function () {
    var signup = await signUp(AUTH_ES);
    T.check('H-12.1a: the same in the Spanish page', signup.notice === signup.expected && signup.inputs === 5 && signup.user === 'new-user', signup);
  });

  // Static hosts such as GitHub Pages and local servers also serve the example by its file name
  await scenario('H-12.1d (index.html)', async function () {
    var page = await openAuth(AUTH + 'index.html');
    var notice = page.doc.querySelector('[data-e-handler-id="signin-notif"]');
    signIn(page);
    await until(function () { return (signedIn(page) && tickets(page) >= 20) || notice.hasAttribute('data-error'); }, 5000);
    var state = { signedIn: signedIn(page), path: page.win.location.pathname, error: notice.hasAttribute('data-error') ? notice.textContent : null };
    if (state.signedIn) {
      page.doc.querySelector('[data-e-handler-id="signout-btn"]').click();
      await until(function () { return !signedIn(page); });
      state.afterSignOut = page.win.location.pathname;
    }
    T.check('H-12.1d: from ".../index.html" sign in requests auth/signin and goes to /account in the folder of the example, and sign out comes back to it',
      state.signedIn && state.path === AUTH + 'account' && state.afterSignOut === AUTH, state);
  });

  // Point of sale example: delegated clicks on the section links and the accordion handler of the shared file
  await scenario('POS example', async function () {
    var pos = await open('/examples/pos-services-and-products/');
    var income = pos.doc.querySelector('[data-e-handler-id="section-ingresos"]');
    var title = pos.doc.getElementById('app-content-title');
    income.click();
    T.check('Control: POS: a click on a section link selects it', income.getAttribute('aria-current') === 'page' && title.textContent === income.textContent.trim(), title.textContent);
    T.check('Control: POS: the link click does not navigate (preventDefault in the handler)', pos.win.location.hash === '', pos.win.location.hash);
    var toggle = pos.doc.querySelector('[data-e-handler-id="summary-toggle"]');
    var content = pos.doc.getElementById('summary-content');
    var states = [content.getAttribute('data-hidden')];
    toggle.click();
    states.push(content.getAttribute('data-hidden'));
    toggle.click();
    states.push(content.getAttribute('data-hidden'));
    T.check('Control: POS: the accordion hides and shows its content', states[0] !== states[1] && states[2] === states[0], states);
    await T.wait(1200);
    T.check('Control: POS: no uncaught error or console.error', pos.errors.length === 0, pos.errors);
  });

  await scenario('Events page demo', async function () {
    var events = await open('/extensions/events/');
    var output = events.doc.getElementById('test_output');
    events.doc.querySelector('h1').click();
    T.check('Control: Events page demo: a click shows the name of the clicked element', output.textContent === ': H1', output.textContent);
    events.win._events(events.doc.body).on('.customEvent');
    T.check('Control: Events page demo: .on(".customEvent") runs the callback of that namespace', events.logs.indexOf('Custom event.') !== -1, events.logs);
  });

  await scenario('Handlers page demo', async function () {
    var handlers = await open('/extensions/handlers/');
    var demo = handlers.doc.getElementById('test');
    var texts = [demo.textContent];
    demo.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    texts.push(demo.textContent);
    demo.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    texts.push(demo.textContent);
    var added = function (text) { return (text.match(/, added: \d+/g) || []).length; };
    T.check('Control: Handlers page demo: each double-click runs the chain of middlewares once',
      texts[1].indexOf(texts[0]) === 0 && added(texts[1]) === 1 && texts[2].indexOf(texts[1]) === 0 && added(texts[2]) === 2, texts);
  });

  sessionStorage.clear();
  T.done();
})();
