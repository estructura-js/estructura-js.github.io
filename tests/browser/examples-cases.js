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
    page.doc.querySelector('[data-e-handler-id="ticket-form"] [type="submit"]').click();
  }

  // The contrast between two colors of the page, as WCAG measures it
  function contrast(a, b) {
    var luminance = [a, b].map(function (color) {
      var values = color.match(/[\d.]+/g).slice(0, 3).map(function (value) {
        value = value / 255;
        return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2] + 0.05;
    });
    return Math.max.apply(null, luminance) / Math.min.apply(null, luminance);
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

    T.check('EXA-1: the page says that what is typed is not sent', /not sent/.test(doc.querySelector('main .demo-note').textContent), doc.querySelector('main').textContent.slice(0, 200));
    var widths = ['main .demo-note', 'main section', 'main form input'].map(function (selector) {
      return Math.max.apply(null, Array.prototype.map.call(doc.querySelectorAll(selector), function (el) { return Math.round(el.getBoundingClientRect().width); }));
    });
    T.check('W-EXA-1: that text is as wide as the forms, whose fields fill them', widths[0] === widths[1] && widths[1] - widths[2] < 60, widths);

    var fieldStyle = win.getComputedStyle(doc.querySelector('#signin [name="user"]'));
    var backgrounds = [fieldStyle.backgroundColor, win.getComputedStyle(doc.body).backgroundColor];
    var ratios = backgrounds.map(function (color) { return contrast(fieldStyle.borderTopColor, color); });
    var placeholder = win.getComputedStyle(doc.querySelector('#signin [name="user"]'), '::placeholder');
    T.check('X-EXA-13: the edge of a field is seen on every background (3:1), and its placeholder is read (4.5:1)', ratios.every(function (ratio) { return ratio >= 3; }) && placeholder.opacity === '1' && contrast(placeholder.color, backgrounds[0]) >= 4.5,
      { edges: ratios, placeholder: [placeholder.opacity, contrast(placeholder.color, backgrounds[0])] });
    var group = doc.querySelector('[role="radiogroup"]');
    T.check('X-EXA-13: the group of the two types of account has a name', group.querySelectorAll('[type="radio"]').length === 2 && doc.getElementById(group.getAttribute('aria-labelledby')).textContent === 'Account type', group.outerHTML.slice(0, 200));
    var silent = Array.prototype.filter.call(doc.querySelectorAll('[data-e-handler="notification"]'), function (element) { return !element.parentNode.matches('[role="status"]') || win.getComputedStyle(element.parentNode).display === 'none' && doc.getElementById('signin').contains(element); });
    T.check('X-EXA-13: every notice is in a region that a screen reader follows, and that is there before the notice', silent.length === 0, silent.map(function (element) { return element.outerHTML; }));

    var signupBox = doc.getElementById('signup'), signupHeader = doc.querySelector('[data-e-handler-id="signup-header"]'), signinHeader = doc.querySelector('[data-e-handler-id="signin-header"]');
    var expanded = [signupHeader.getAttribute('aria-expanded'), signinHeader.getAttribute('aria-expanded')];
    signupHeader.click();
    expanded.push(signupHeader.getAttribute('aria-expanded'), signinHeader.getAttribute('aria-expanded'));

    // Low windows, with a row (wide) and with a column (narrow)
    var frame = win.frameElement, size = [frame.style.width, frame.style.height];
    var cut = [[1200, 500], [1200, 600], [375, 500], [375, 600]].map(function (low) {
      frame.style.width = low[0] + 'px';
      frame.style.height = low[1] + 'px';
      doc.querySelector('main').scrollTop = 0;
      return Math.round(doc.querySelector('main').getBoundingClientRect().top - doc.querySelector('main .demo-note').getBoundingClientRect().top);
    });
    frame.style.width = size[0];
    frame.style.height = size[1];
    T.check('X-EXA-1: with both forms open, that text is not cut in a low window', cut.every(function (hidden) { return hidden <= 0; }), cut);

    T.check('Control: a click on "Sign up" opens its box (accordion)', signupBox.getAttribute('data-hidden') === 'no', signupBox.outerHTML.slice(0, 120));
    T.check('EXA-5: the headers of the forms are buttons that say if their form is open',
      signupHeader.nodeName === 'BUTTON' && signupHeader.type === 'button' && expanded.join() === 'false,true,true,false', expanded);

    var warnings = [], consoleWarn = win.console.warn;
    win.console.warn = function () { warnings.push(text(arguments)); return consoleWarn.apply(this, arguments); };
    signinHeader.click();
    doc.querySelector('#signin [type="submit"]').focus();
    var signinForm = signIn(page), busy = signinForm.getAttribute('aria-busy');
    signIn(page);
    var shown = await until(function () { return signedIn(page) && tickets(page) >= 20; });
    T.check('Control: sign in mounts the signed-in section with its 20 tickets', shown && tickets(page) === 20, { signedIn: signedIn(page), tickets: tickets(page) });
    await until(function () { return win.location.pathname === AUTH + 'account'; });
    var signedInView = doc.querySelector('[data-e-handler-id="signedIn"]');
    T.check('X-EXA-13: the focus goes on in the view that has taken the place of the form', doc.activeElement === signedInView, doc.activeElement.outerHTML.slice(0, 200));
    T.check('X-EXA-2: a form that waits for its response says so, and a second click asks for nothing',
      busy === 'true' && !signinForm.hasAttribute('aria-busy') && win.performance.getEntriesByType('resource').filter(function (entry) { return /auth\/signin/.test(entry.name); }).length === 1, busy);
    T.check('X-EXA-3: the password does not stay in the form that has been used', signinForm.querySelector('[name="password"]').value === '' && signinForm.querySelector('[name="user"]').value === 'user', signinForm.querySelector('[name="password"]').value);
    T.check('T-EXA-3: sign in mounts the section once, with no warning in the console', warnings.length === 0, warnings);
    var unnamed = Array.prototype.filter.call(doc.querySelectorAll('main input'), function (field) { return !field.labels.length && !field.getAttribute('aria-label'); });
    T.check('T-EXA-4: every field says what it is for, also the one of the tickets', unnamed.length === 0, unnamed.map(function (field) { return field.outerHTML; }));
    var username = doc.querySelector('[data-e-handler-id="signedIn-username"]');
    T.check('Control: sign in shows the user name (textFromObject)', !!username && username.textContent === 'Username', username && username.textContent);
    T.check('Control: sign in goes to the /account route of the example', win.location.pathname === AUTH + 'account', win.location.pathname);

    var list = doc.querySelector('.tickets-list');
    T.check('X-EXA-14: the list of tickets, which scrolls, is reached with the keyboard and has a name', list.tabIndex === 0 && !!list.getAttribute('aria-label'), list.outerHTML.slice(0, 160));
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

    var input = doc.querySelector('[name="ticket-value"]'), notice = doc.querySelector('[data-e-handler-id="signedIn-message"]');
    // Without an ID, and with one that is not valid; then, what has been created replaces the error
    var said = [];
    createTicket(page, '');
    said.push(notice.textContent);
    doc.querySelector('[data-e-handler-id="update-ticket-btn"]').click();
    said.push(notice.textContent);
    createTicket(page, 'T!1');
    said.push(notice.textContent, notice.hasAttribute('data-error'), tickets(page));
    createTicket(page, 'T-1');
    said.push(notice.textContent, notice.hasAttribute('data-error'), notice.hasAttribute('data-success'));
    T.check('X-EXA-16: the notice says why a ticket is not created, and does not stay once it is', said.join('|') ===
      'Ticket ID must have at least 2 characters.|Enter the ticket ID.|Wrong ticket ID characters: !|true|20|Ticket created: T-1|false|true', said);
    await T.wait(300);
    T.check('Control: one click on "Create ticket" adds exactly one ticket and clears the input',
      tickets(page) === 21 && doc.querySelector('[name="ticket-value"]').value === '', { tickets: tickets(page), input: doc.querySelector('[name="ticket-value"]').value });

    // Without room for the columns, the data of a ticket go below its ID
    var visibleTexts = [900, 375].map(function (width) {
      win.frameElement.style.width = width + 'px';
      var first = list.querySelector('.ticket'), row = first.getBoundingClientRect();
      return Array.prototype.map.call(first.querySelectorAll('.n, .id, .attached > span'), function (part) {
        var box = part.getBoundingClientRect(), label = win.getComputedStyle(part, '::before').content;
        return [part.className, box.width > 0 && box.right <= row.right + 1 && box.bottom <= row.bottom + 1 && part.scrollWidth <= part.clientWidth + 1, label === 'none' ? '' : label].join(' ').trim();
      }).join();
    });
    win.frameElement.style.width = '1100px';
    T.check('X-EXA-6: every data of a ticket is also seen in a narrow window, with its name', visibleTexts.every(function (texts) {
      return texts === 'n true,id true,cost true "Cost" ": ",start true "Start" ": ",end true "End" ": ",note true' || texts === 'n true,id true,cost true "Cost: ",start true "Start: ",end true "End: ",note true';
    }), visibleTexts);

    // "Update ticket" with the ID of the last ticket, and with one that does not exist
    var last = list.lastElementChild, id = last.querySelector('.id').textContent, end = last.querySelector('.end').textContent;
    last.querySelector('.end').textContent = '';
    input.value = id;
    doc.querySelector('[data-e-handler-id="update-ticket-btn"]').click();
    await T.wait(100);
    var updated = list.firstElementChild === last && last.querySelector('.end').textContent !== '' && input.value === '' && tickets(page) === 21 && notice.textContent === 'Ticket updated: ' + id;
    input.value = 'none';
    doc.querySelector('[data-e-handler-id="update-ticket-btn"]').click();
    await until(function () { return notice.hasAttribute('data-error'); }, 3000);
    T.check('EXA-5: "Update ticket" ends the ticket with that ID, or says that there is none', updated && /none$/.test(notice.textContent), { updated: updated, end: end, notice: notice.textContent });
    doc.querySelector('[data-e-handler-id="report-btn"]').click();
    await T.wait(100);
    var report = doc.querySelector('[data-e-handler-id="report-view"]').textContent;
    T.check('EXA-5: "Report" shows the number of tickets and their cost', /^Tickets: 21 . Total cost: [\d.]+$/.test(report), report);
    var idle = Array.prototype.filter.call(doc.querySelectorAll('button:not([type="submit"])'), function (button) { return !button.hasAttribute('data-e-handler'); });
    T.check('EXA-5: every button has a handler', idle.length === 0, idle.map(function (button) { return button.outerHTML; }));
    input.value = 'draft';

    doc.querySelector('[data-e-handler-id="signout-btn"]').focus();
    doc.querySelector('[data-e-handler-id="signout-btn"]').click();
    var out = await until(function () { return !signedIn(page); });
    T.check('X-EXA-13: and after a sign-out, in the one of the forms', doc.activeElement === doc.querySelector('[data-e-handler-id="notSignedIn"]'), doc.activeElement.outerHTML.slice(0, 200));
    T.check('Control: sign out unmounts the signed-in section and goes back to the folder of the example',
      out && win.location.pathname === AUTH, { signedIn: signedIn(page), path: win.location.pathname });

    // The section is out of the page, but it is the same one that the next sign-in shows
    var kept = [list.children.length, input.value, username.textContent, notice.textContent, notice.hasAttribute('data-error')].join('|');
    signIn(page);
    shown = await until(function () { return signedIn(page) && tickets(page) >= 20; });
    var reportView = doc.querySelector('[data-e-handler-id="report-view"]');
    T.check('X-EXA-15: the data of a session leave the page with it', kept === '0|||Signed-in component.|false' && list.isConnected && reportView.textContent === 'The report of the tickets appears here.' && username.textContent === 'Username', [kept, reportView.textContent, username.textContent]);
    T.check('Control: sign in again (.end(node) + .start(node)) shows 20 tickets', shown && tickets(page) === 20, { signedIn: signedIn(page), tickets: tickets(page) });
    createTicket(page, 'T-2');
    await T.wait(300);
    T.check('Control: after the second sign in, one click on "Create ticket" adds exactly one ticket', tickets(page) === 21, tickets(page));

    doc.querySelector('[data-e-handler-id="signout-btn"]').click();
    out = await until(function () { return !signedIn(page); });
    T.check('Control: the second sign out unmounts the signed-in section again', out && win.location.pathname === AUTH, { signedIn: signedIn(page), path: win.location.pathname });

    await T.wait(1200); // the core writes its queued console messages a moment later
    T.check('Control: no uncaught error or console.error in the auth example after it loaded', page.errors.length === 0, page.errors);
  });

  // The address of the inner view, which the router writes, loaded again: with the session, and once it has ended
  for (var home of [AUTH, AUTH_ES]) {
    await scenario('X-EXA-5 ' + home, async function () {
      var page = await openAuth(home), frame = page.frame;
      signIn(page);
      await until(function () { return page.win.location.pathname === home + 'account' && tickets(page) >= 20; });
      var before = page.win.location.pathname;
      page.win.location.reload();
      var again = await until(function () { return frame.contentWindow !== null && frame.contentDocument.querySelectorAll('.tickets-list .ticket').length === 20 && frame.contentDocument !== page.doc; });
      T.check('X-EXA-5: the address of the inner view can be loaded again (' + home + ')', before === home + 'account' && again && frame.contentWindow.location.pathname === home + 'account', [before, frame.contentWindow.location.pathname, frame.contentDocument.title]);
      sessionStorage.clear();
      frame.contentWindow.location.reload();
      var forms = await until(function () { return frame.contentWindow.location.pathname === home && frame.contentDocument.querySelector('[data-e-handler-id="signin-form"]'); });
      T.check('Control: and without a session it shows the forms (' + home + ')', forms, frame.contentWindow.location.pathname);
    });
  }

  // A request that fails (there is no such file), one whose response is a page, and then one that goes well
  for (var language of [[AUTH, 'The request could not be completed. Try again.'], [AUTH_ES, 'No se ha podido completar la solicitud. Inténtelo de nuevo.']]) {
    await scenario('X-EXA-16 ' + language[0], async function () {
      var page = await openAuth(language[0]), notice = page.doc.querySelector('[data-e-handler-id="signin-notif"]'), steps = [], instead;
      var read = function () { return [notice.getAttribute('data-hidden'), notice.hasAttribute('data-error'), notice.textContent].join('|'); };
      var original = read(), openRequest = page.win.XMLHttpRequest.prototype.open;
      page.win.XMLHttpRequest.prototype.open = function (method, url) { return openRequest.call(this, method, instead || url, true); };
      for (instead of [language[0] + 'auth/none', language[0], '']) {
        var form = signIn(page);
        steps.push(read());
        await until(function () { return !form.hasAttribute('aria-busy'); });
        steps.push(read());
      }
      await until(function () { return signedIn(page); });
      var error = 'no|true|' + language[1];
      T.check('X-EXA-16: the notice of an attempt says what can be done, and goes away with the next one (' + language[0] + ')',
        steps.join() === [original, error, original, error, original, original].join() && signedIn(page), steps);
    });
  }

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
    var income = pos.doc.querySelector('[data-e-handler-id="section-income"]');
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
    T.check('EXA-6: POS: the page says that it is a layout demo', /placeholders/.test(pos.doc.querySelector('.demo-note').textContent), pos.doc.querySelector('.demo-note').textContent);
    var links = Array.from(pos.doc.querySelectorAll('.app-navigation a')), table = pos.doc.querySelector('[data-pvsp-table]');
    T.check('EXA-6: POS: the links have a destination and the table of the records has its headers',
      links.length === 8 && links.every(function (link) { return pos.doc.getElementById(link.hash.slice(1)); }) && table.querySelectorAll('thead th[scope="col"]').length === 8,
      { links: links.map(function (link) { return link.hash; }), headers: table.querySelectorAll('th').length });
    toggle.click();
    var closed = toggle.getAttribute('aria-expanded');
    toggle.click();
    T.check('EXA-6: POS: the state of a panel is in "aria-expanded"', closed === 'false' && toggle.getAttribute('aria-expanded') === 'true', closed);
    // R-EXA-2, R-EXA-3: the note is also there in "Settings", whose fields do nothing, and in the Spanish page
    var visibleNote = function (page) {
      var settings = page.doc.querySelector('[data-e-handler-id="section-settings"]'), note = page.doc.querySelector('.demo-note');
      settings.click();
      return settings.getAttribute('aria-current') === 'page' && note.getClientRects().length > 0 && /settings|configuración/.test(note.textContent) || note.outerHTML;
    };
    var posEs = await open('/es/examples/pos-services-and-products/');
    var cutHeadings = [];
    [pos, posEs].forEach(function (page) {
      page.doc.querySelector('[data-e-handler-id="section-invoicing"]').click();
      page.frame.style.width = '390px';
      [].forEach.call(page.doc.querySelectorAll('.app-data-table th'), function (heading) {
        if (!heading.clientWidth || heading.scrollWidth > heading.clientWidth) { cutHeadings.push(heading.textContent + ' ' + heading.scrollWidth + '/' + heading.clientWidth); }
      });
      page.frame.style.width = '1100px';
    });
    T.check('T-EXA-2: POS: the headings of the table are whole on a phone, in both languages', cutHeadings.length === 0, cutHeadings);
    var notes = [visibleNote(pos), visibleNote(posEs)];
    T.check('R-EXA-2: POS: in "Settings" the page still says that it is a layout demo, in both languages', notes[0] === true && notes[1] === true, notes);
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
