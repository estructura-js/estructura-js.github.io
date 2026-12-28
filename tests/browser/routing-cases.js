// The router with the real history of a browser, in an iframe (tests/browser/routing-app/). Each case runs with the
// Navigation API and without it, as in the browsers that do not have it.
(async function () {
  var BASE = '/test/routing-app';

  // Opens the application at an address. setup(win, app) runs in each load, also when it is reloaded; by default,
  // a view that depends on the whole address, and base, start and click as an application has them
  async function open(address, setup) {
    var frame = document.createElement('iframe'), app = { seen: [], errors: [] };
    frame.style.cssText = 'width: 400px; height: 300px;';
    window.routingStart = function (win) {
      app.win = win;
      app.R = win._routing;
      win.addEventListener('error', function (e) { app.errors.push(e.message); });
      win._routing.base(BASE);
      if (setup) { return setup(win, app); }
      win._routing('*', function (ctx) { app.seen.push(ctx.path); app.paint(ctx.path); });
      win._routing.start();
    };
    app.paint = function (text) { app.win.document.getElementById('view').textContent = text; };
    app.address = function () { var l = app.win.location; return l.pathname.slice(BASE.length) + l.search + l.hash; };
    app.view = function () { return app.win.document.getElementById('view').textContent; };
    app.state = function () { return [app.address(), app.view()]; };
    app.take = function () { return app.seen.splice(0); };
    app.go = async function (delta) {
      var arrived = new Promise(function (resolve) { app.win.addEventListener('popstate', resolve, { once: true }); });
      app.win.history.go(delta);
      await Promise.race([arrived, T.wait(3000)]);
      await T.wait(20);
    };
    app.back = function () { return app.go(-1); };
    app.forward = function () { return app.go(1); };
    // An anchor that the router leaves to the browser. Firefox follows it a moment after the click, and an anchor whose
    // "href" is set to the value that it has can keep the address that it had before pushState().
    app.anchor = async function (hash) {
      var a = app.win.document.getElementById('native'), is_same = app.win.location.hash === hash;
      var followed = new Promise(function (resolve) { app.win.addEventListener('hashchange', resolve, { once: true }); });
      a.removeAttribute('href');
      a.setAttribute('href', hash);
      a.click();
      await Promise.race([followed, T.wait(is_same ? 40 : 3000)]);
      await T.wait(20);
    };
    app.link = function (href) { var a = app.win.document.getElementById('link'); a.setAttribute('href', BASE + href); a.click(); };
    app.foreign = function (state, path) { app.win.history.pushState(state, '', path === undefined ? undefined : BASE + path); };
    app.reload = async function () {
      var loaded = new Promise(function (resolve) { frame.onload = resolve; });
      app.win.location.reload();
      await loaded;
      await T.wait(30);
    };
    var loaded = new Promise(function (resolve) { frame.onload = resolve; });
    frame.src = BASE + address;
    document.body.appendChild(frame);
    await loaded;
    await T.wait(20);
    return app;
  }

  // Address and view after the steps; both have to be the expected one
  async function check(name, address, expected, steps) {
    var app = await open(address);
    await steps(app);
    var state = app.state();
    T.check(name + mode, state[0] === expected && state[1] === expected && !app.errors.length, { address: state[0], view: state[1], expected: expected, errors: app.errors });
    app.win.frameElement.remove();
  }

  var mode, app, doc;
  try {
    for (var without of [false, true]) {
      window.routingWithoutNavigation = without;
      mode = without ? ' (without the Navigation API)' : ' (with the Navigation API)';

      // ROU-7: the fragment changes without the router
      app = await open('/?p=1');
      T.check('Control: the browser of the test' + mode, !app.win.navigation === without, String(app.win.navigation));
      doc = app.win.document;
      app.take();
      doc.getElementById('field').value = 'typed';
      await app.anchor('#a');
      await app.anchor('#a');
      await app.anchor('#');
      await app.anchor('#a');
      T.check('ROU-7: an anchor that the router leaves to the browser does not run the routes' + mode,
        app.take().length === 0 && app.address() === '/?p=1#a' && app.view() === '/?p=1' && doc.getElementById('field').value === 'typed', app.state());
      if (without) {
        // Only the click is sure: in the other cases the routes run, as with any other navigation
        await app.back();
        app.win.location.hash = '#b';
        await T.wait(40);
        T.check('U-ROU-4: going back from it and other changes do' + mode, app.take().join() === '/?p=1,/?p=1#b', app.state());
      } else {
        app.win.location.hash = '#b';
        await T.wait(40);
        for (var i = 0; i < 4; i++) { await app.back(); }
        await app.forward();
        T.check('ROU-7: nor another change of fragment without the router, nor going back from it' + mode,
          app.take().length === 0 && app.address() === '/?p=1#a' && doc.getElementById('field').value === 'typed', app.state());
        app.R.show('/virtual', null, true, false);
        app.take();
        await app.anchor('#b');
        await app.back();
        T.check('T-ROU-5: nor on a view that is not in the history' + mode, app.take().length === 0 && app.view() === '/virtual', app.state());
      }
      app.win.frameElement.remove();

      await check('Control: a link of the application runs the routes of its address', '/', '/y?p=1', async function (app) { app.link('/y?p=1'); });

      // The changes of fragment of the router are navigations, also when they are undone
      await check('R-ROU-1: opened with a fragment, show() with another one, back', '/#one', '/#one', async function (app) { app.R.show('/#two'); await app.back(); });
      await check('R-ROU-1: and forward', '/#one', '/#two', async function (app) { app.R.show('/#two'); await app.back(); await app.forward(); });

      // T-ROU-1: after a change of fragment without the router
      await check('T-ROU-1: native #a, link to /y, back', '/', '/#a', async function (app) { await app.anchor('#a'); app.link('/y'); await app.back(); });
      await check('T-ROU-1: native #a, link to /y, back, back', '/', '/', async function (app) { await app.anchor('#a'); app.link('/y'); await app.back(); await app.back(); });
      await check('T-ROU-1: native #a, show(/#b), back, back', '/', '/', async function (app) { await app.anchor('#a'); app.R.show('/#b'); await app.back(); await app.back(); });
      await check('T-ROU-1: native #a, replace(/#b), back', '/', '/', async function (app) { await app.anchor('#a'); app.R.replace('/#b'); await app.back(); });
      await check('T-ROU-1: native #a, reload, back', '/', '/', async function (app) { await app.anchor('#a'); await app.reload(); await app.back(); });
      await check('T-ROU-1: show(/y), native #a, history.go(-2)', '/', '/', async function (app) { app.R.show('/y'); await app.anchor('#a'); await app.go(-2); });

      // Entries of other scripts
      await check('H-10.3: opened with a parameter, another script adds an entry with the same address, back', '/?p=1', '/?p=1',
        async function (app) { app.foreign({ modal: true }); app.paint('MODAL'); await app.back(); });
      await check('T-ROU-1: another script adds /#gallery, back', '/', '/', async function (app) { app.foreign({}, '/#gallery'); app.paint('GALLERY'); await app.back(); });
      await check('T-ROU-1: opened with a fragment, another script adds an entry with the same address, back', '/?p=1#sec', '/?p=1#sec',
        async function (app) { app.foreign({ modal: true }); app.paint('MODAL'); await app.back(); });
      await check('T-ROU-1: opened with a fragment, another script adds /other, back', '/#sec', '/#sec',
        async function (app) { app.foreign(null, '/other'); app.paint('OTHER'); await app.back(); });
      await check('T-ROU-1: show(/docs#one), another script adds /docs#two, back, forward', '/', '/docs#two',
        async function (app) { app.R.show('/docs#one'); app.foreign(null, '/docs#two'); await app.back(); await app.forward(); });
      await check('U-ROU-2: show(/list), native #a, another script replaces it with /list?red and paints, back', '/', '/list',
        async function (app) { app.R.show('/list'); await app.anchor('#a'); app.win.history.replaceState(null, '', BASE + '/list?red'); app.paint('RED'); await app.back(); });
      await check('U-ROU-4: show(/list), native #a, another script adds /card, back', '/', '/list#a',
        async function (app) { app.R.show('/list'); await app.anchor('#a'); app.foreign({ card: 5 }, '/card'); app.paint('CARD'); await app.back(); });
      await check('T-ROU-1: native #a and #b, link to /y, back, back', '/', '/#a',
        async function (app) { await app.anchor('#a'); await app.anchor('#b'); app.link('/y'); await app.back(); await app.back(); });
      await check('U-ROU-3: the base changes, back, back, forward', '/', '/x#a', async function (app) {
        app.R.show('/x');
        await app.anchor('#a');
        app.R.base('/test/other-base');
        app.R.show('/y');
        await app.back();
        await app.back();
        await app.back();
        await app.forward();
        await app.forward();
      });
      await check('U-ROU-6: a path that does not take the base, native #a, show(/y), back', '/', '/x#a', async function (app) {
        // This page is served in any address under the base; here the base is a longer one
        app.R.base(BASE + '/long');
        app.R.show(BASE.slice(1) + '/x');
        app.paint('/x');
        await app.anchor('#a');
        app.R.show('/y');
        app.seen.length = 0;
        await app.back();
        app.paint(app.take().join().replace(BASE, ''));
      });
      // A section of an application, that one of its routes loads, sets a base of its own. Here the section is the
      // folder of the page, the only address where the server of the tests has it.
      app = await open('/?cart', function (win, app) {
        var R = win._routing;
        R.base('/test');
        R('/routing-app', function (ctx) {
          app.seen.push('load ' + ctx.path);
          R.off();
          R.base(BASE);
          R('/', function (section) { app.seen.push(section.path); });
          R.replace('/?' + ctx.querystring);
        });
        R('*', function (ctx) { app.seen.push('404 ' + ctx.path); });
        R.start();
      });
      app.R.show('/?pay');
      await app.reload();
      var ran = app.take().join();
      T.check('V-ROU-1: the page is loaded again in an address of a section with its own base' + mode,
        app.address() === '/?pay' && ran === 'load /routing-app?cart,/?cart,/?pay,load /routing-app?pay,/?pay' && !app.errors.length, [app.address(), ran, app.errors]);
      await app.back();
      ran = app.take().join();
      T.check('Control: and going back in it' + mode, app.address() === '/?cart' && ran === '/?cart' && !app.errors.length, [app.address(), ran, app.errors]);
      app.win.frameElement.remove();
      // The first page of that application. Its entry has no state, and the router does not know it once the page has been
      // loaded again. The server of the tests does not have that address: it is written before the router starts.
      var loads = 0;
      app = await open('/', function (win, app) {
        var R = win._routing;
        if (!loads++) { win.history.replaceState(null, '', '/test/home'); }
        R.base('/test');
        R('/home', function (ctx) { app.seen.push('home ' + ctx.path); });
        R('/routing-app', function () {
          R.base(BASE);
          R('/', function (section) { app.seen.push(section.path); });
          R.replace('/?cart');
        });
        R.start();
      });
      app.R.show('/routing-app/');
      await app.reload();
      await app.back();
      ran = app.take().join();
      T.check('W-ROU-1: the page is loaded again in a section with its own base, and going back to the first page runs its route' + mode,
        app.win.location.pathname === '/test/home' && ran === 'home /home,/?cart,/?cart,home /home' && !app.errors.length, [app.win.location.pathname, ran, app.errors]);
      app.win.frameElement.remove();
      await check('T-ROU-1: another script writes the address and fires "popstate"', '/', '/#x', async function (app) {
        app.foreign(null, '/#x');
        app.win.dispatchEvent(new app.win.PopStateEvent('popstate', { state: null }));
      });
      await check('T-ROU-5: another listener of "popstate" writes in the entry before the router', '/', '/', async function (app) {
        app.R.stop();
        app.win.addEventListener('popstate', function () { app.win.history.replaceState({ scroll: app.win.scrollY }, ''); });
        app.R.start();
        app.R.show('/y');
        await app.back();
      });

      // The application writes an address without running its routes (dispatch false) and paints it by itself: it is
      // another view, that a change of fragment keeps, and leaving it runs the routes. Without the Navigation API,
      // going back always runs them.
      async function own(name, expected, routes, steps) {
        if (without && !routes) return;
        var own_app = await open('/');
        own_app.take();
        await steps(own_app);
        var ran = own_app.take().length;
        T.check(name + mode, own_app.state().join() === expected && ran === routes, { state: own_app.state(), expected: expected, ran: ran });
        own_app.win.frameElement.remove();
      }
      await own('An address painted by the application, native #a, back: its view stays', '/own,OWN', 0,
        async function (app) { app.R.show('/own', null, false); app.paint('OWN'); await app.anchor('#a'); await app.back(); });
      await own('Native #a, an entry with the same address painted by the application, native #b, back: its view stays', '/#a,OWN', 0,
        async function (app) { await app.anchor('#a'); app.R.show('/#a', null, false); app.paint('OWN'); await app.anchor('#b'); await app.back(); });
      await own('Native #a, the application replaces it with another address and paints it, back: the routes run', '/,/', 1,
        async function (app) { await app.anchor('#a'); app.R.replace('/own', null, false); app.paint('OWN'); await app.back(); });
      await own('And also if only the fragment is another one', '/,/', 1,
        async function (app) { await app.anchor('#a'); app.R.replace('/#b', null, false); app.paint('OWN'); await app.back(); });
      await own('Native #a, the application saves something in its state, back: the view is still the same', '/,/', 0,
        async function (app) { await app.anchor('#a'); app.R.replace('/#a', { scroll: 10 }, false); await app.back(); });

      // T-ROU-2: a callback that waits, adjusts its address and goes on
      app = await open('/', function (win, app) {
        win._routing('/callback', function (ctx, next) {
          win.setTimeout(function () { win._routing.replace('/callback', null, false); next(); }, 10);
        }, function (ctx) { app.seen.push('page'); });
        win._routing.start();
      });
      app.R.show('/callback?code=1');
      await T.wait(60);
      T.check('T-ROU-2: a callback that waits, removes a parameter of its address and calls next() goes on' + mode,
        app.take().join() === 'page' && app.address() === '/callback', app.address());
      app.win.frameElement.remove();

      app = await open('/', function (win, app) {
        win._routing('*', function (ctx) { app.seen.push(ctx.path + ' ' + ctx.state.from); });
        win._routing.start();
      });
      app.R.show('/?item', { from: 'search' });
      app.take();
      await app.reload();
      ran = app.take().join();
      T.check('X-ROU-3: the entry has its state when the page is loaded again' + mode, ran === '/?item search', [ran, app.win.history.state]);

      doc = app.win.document;
      doc.body.insertAdjacentHTML('beforeend', '<div id="draft" contenteditable="true">Draft <a href="' + BASE + '/?other">link</a> <i contenteditable="false"><a href="' + BASE + '/?chip">chip</a></i></div>');
      // The browser does follow an editable link that a script clicks, unlike the user: this listener, after the one of
      // the router, notes what the router has done with the click and stops it there
      var intercepted = [];
      app.win.addEventListener('click', function (e) { intercepted.push(e.defaultPrevented); e.preventDefault(); });
      doc.querySelector('#draft > a').click();
      T.check('X-ROU-4: a click on a link inside an editable content is not of the router' + mode, intercepted.join() === 'false' && app.take().length === 0, intercepted);
      doc.querySelector('#draft i a').click();
      ran = app.take().join();
      T.check('Control: a link in a part of it that is not editable is' + mode, intercepted.join() === 'false,true' && ran === '/?chip undefined', [intercepted, ran]);
      app.win.frameElement.remove();
    }

    // It takes the Navigation API to tell this from another navigation
    window.routingWithoutNavigation = false;
    app = await open('/?utm=x');
    app.take();
    app.win.history.replaceState(null, '', BASE + '/');
    await app.anchor('#a');
    await app.back();
    T.check('T-ROU-5: another script removes a parameter of the address, and then the user follows an anchor', app.take().length === 0, app.state());
    T.check('T-ROU-1: the router does not write in the entries of others', app.win.history.state === null, app.win.history.state);
    app.win.frameElement.remove();

    // The browser scrolls to the fragment that the router leaves to it
    app = await open('/');
    await app.anchor('#b');
    T.check('Control: the browser goes to the section of an excluded anchor', app.win.scrollY > 1000, app.win.scrollY);
    app.win.frameElement.remove();
    T.done();
  }
  catch (e) { T.done(e); }
})();
