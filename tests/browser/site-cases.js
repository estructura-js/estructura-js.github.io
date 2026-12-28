// The pages of the site, each one in a frame: no script or style of the page is blocked by its own policy, nothing goes
// to console.error, the live demos work and the "Copy" button only confirms what it has copied. SQLite Frontend, which
// needs an isolated page, is in sqlite-cases.js.
(async function () {
  'use strict';

  // Loads url in a new frame, with what the browser reports of it (violations of the policy) and its console errors
  function open(url) {
    var frame = document.createElement('iframe');
    frame.style.cssText = 'width:1200px;height:900px';
    var page = { frame: frame, blocked: [], errors: [] };
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error('timeout: ' + url)); }, 20000);
      frame.onload = function () {
        clearTimeout(timer);
        page.win = frame.contentWindow;
        page.doc = frame.contentDocument;
        new page.win.ReportingObserver(function (reports) {
          reports.forEach(function (report) { page.blocked.push(report.body.effectiveDirective + ' ' + (report.body.blockedURL || 'inline')); });
        }, { types: ['csp-violation'], buffered: true }).observe();
        // Firefox does not have those reports, only the event: what it blocks before the page has loaded is not known
        if (/Firefox/.test(navigator.userAgent)) {
          page.doc.addEventListener('securitypolicyviolation', function (event) { page.blocked.push(event.effectiveDirective + ' ' + event.blockedURI); });
        }
        page.win.console.error = function () { page.errors.push([].slice.call(arguments).map(String).join(' ')); };
        resolve(page);
      };
      frame.src = url;
      document.body.appendChild(frame);
    });
  }

  async function until(condition, limit) {
    var end = Date.now() + (limit || 5000), value;
    while (!(value = condition()) && Date.now() < end) { await T.wait(25); }
    return value;
  }

  var NAMES = ['http', 'dom', 'events', 'components', 'handlers', 'reactive', 'routing'];

  // What the demo of each page shows, given its document; true or the text that is there
  var DEMOS = {
    http: function (doc) { return /test\/req: \S/.test(doc.getElementById('test').textContent) || doc.getElementById('test').textContent; },
    // R-SIT-5: the demo runs once Docs.init() has added its links, so it reaches every link of the page, and it leaves
    // all of them with the style of the page
    dom: function (doc) {
      doc.querySelector('h1, h2').click();
      var untouched = doc.querySelectorAll('a:not([data-cookie])').length, changed = doc.querySelectorAll('a[style*="decoration"]').length;
      return (/click: H\d/.test(doc.getElementById('test_node').textContent) && untouched === 0 && changed === 0) || (doc.getElementById('test_node').textContent + ' / links without data-cookie: ' + untouched + ' / with a style of their own: ' + changed);
    },
    events: function (doc) { doc.querySelector('h1, h2').click(); return /^: H\d$/.test(doc.getElementById('test_output').textContent) || doc.getElementById('test_output').textContent; },
    components: function (doc) { return doc.getElementById('test').children.length > 0 || doc.getElementById('test').outerHTML; },
    handlers: function (doc) { doc.getElementById('test').dispatchEvent(new doc.defaultView.MouseEvent('dblclick', { bubbles: true })); return /(added|añadido): \d+/.test(doc.getElementById('test').textContent) || doc.getElementById('test').textContent; },
    reactive: function (doc) { return /\d:\d\d/.test(doc.querySelector('.docs-demo').textContent) || doc.querySelector('.docs-demo').textContent; },
    routing: function (doc) { return doc.getElementById('test_node').textContent.charAt(0) === '/' || doc.getElementById('test_node').textContent; }
  };

  try {
    // Control: the way to detect what the policy blocks does detect it
    var control = await open('/index.html');
    var script = control.doc.createElement('script');
    script.textContent = 'window.__inline = true;';
    control.doc.head.appendChild(script);
    await until(function () { return control.blocked.length; });
    T.check('Control: a script written in the page is blocked, and it is detected', !control.win.__inline && /^script-src/.test(control.blocked[0]), control.blocked);
    control.frame.remove();

    var urls = [];
    ['/', '/es/'].forEach(function (root) {
      urls.push(root, root + 'guide/', root + 'examples/auth-multiuser-interface/', root + 'examples/pos-services-and-products/');
      NAMES.forEach(function (name) { urls.push(root + 'extensions/' + name + '/'); });
      // R-SIT-4: its demo is run by sqlite-cases.js (it needs an isolated page); here, its policy and its metadata
      urls.push(root + 'extensions/sqlite.frontend/');
    });
    urls.push('/404.html');
    var problems = [], unlike = [];
    for (var i = 0; i < urls.length; i++) {
      var page = await open(urls[i]), name = (/extensions\/(\w+)\//.exec(urls[i]) || [])[1], shown;
      if (name) {
        shown = await until(function () { return DEMOS[name](page.doc) === true; }, 4000);
        T.check('Control: the demo of ' + urls[i] + ' works', shown, String(DEMOS[name](page.doc)));
      }
      await T.wait(100);
      if (page.blocked.length || page.errors.length) { problems.push([urls[i], page.blocked, page.errors]); }
      var doc = page.doc, meta = function (key) { var el = doc.querySelector('meta[property="' + key + '"], meta[name="' + key + '"]'); return el && el.content; };
      if (urls[i] !== '/404.html') {
        var scripts = Array.from(doc.querySelectorAll('head script[src*="/"], head script[src^="app"], head script[src^="estructura"]')).filter(function (el) { return el.src.indexOf(location.origin) === 0; });
        if (!doc.querySelector('meta[http-equiv="Content-Security-Policy"]') || !meta('og:title') || !meta('og:image') || meta('og:image') !== meta('twitter:image') || !scripts.length || !scripts.every(function (el) { return el.defer; })) {
          unlike.push([urls[i], meta('og:image'), meta('twitter:image'), scripts.length]);
        }
      }
      page.frame.remove();
    }
    T.check('REP-4: no page has scripts or styles blocked by its own policy, nor errors in the console', problems.length === 0, problems);
    T.check('REP-4: every page has a policy, the metadata of social networks with one image, and scripts with "defer"', unlike.length === 0, unlike);

    // The "Copy" button
    var http = await open('/es/extensions/http/'), pre = http.doc.querySelector('pre'), button = pre.querySelector('button.copy'), code = pre.querySelector('code');
    var written = [], accept = true;
    Object.defineProperty(http.win.navigator, 'clipboard', { configurable: true, value: { writeText: function (text) { written.push(text); return accept ? Promise.resolve() : Promise.reject(new Error('NotAllowedError')); } } });
    http.doc.execCommand = function () { return false; };
    code.click();
    T.check('SIT-2: a click on the code does not copy it', written.length === 0, written);
    http.win.getSelection().selectAllChildren(http.doc.querySelector('h1, h2'));
    button.click();
    await T.wait(20);
    T.check('SIT-2: the button copies the code, also with other text selected', written.length === 1 && written[0] === code.textContent && button.textContent === 'Copiado', { written: written, button: button.textContent });
    accept = false;
    button.click();
    await T.wait(20);
    T.check('SIT-1: when the browser does not allow it, the button says so and the code is selected',
      button.textContent === 'No se copió: el código queda seleccionado' && String(http.win.getSelection()).replace(/\r/g, '').trim() === code.textContent.trim(), { button: button.textContent, selected: String(http.win.getSelection()) });
    // R-SIT-2: the fallback selects a temporary textarea; the focus goes back to the button
    button.focus();
    button.click();
    await T.wait(20);
    T.check('R-SIT-2: after a copy that the browser does not allow, the focus is still on the button', http.doc.activeElement === button, http.doc.activeElement && http.doc.activeElement.nodeName);
    // T-SIT-1: a page without the Clipboard API (it is not in "http:" pages)
    var selected = [], areas = http.doc.querySelectorAll('textarea').length;
    Object.defineProperty(http.win.navigator, 'clipboard', { configurable: true, value: undefined });
    http.doc.execCommand = function (name) {
      var area = http.doc.activeElement;
      selected.push(name, area.nodeName === 'TEXTAREA' ? area.value.slice(area.selectionStart, area.selectionEnd) : area.nodeName);
      return true;
    };
    http.win.Docs.Copy.DURATION = 100;
    button.click();
    var labels = [button.textContent, button.classList.contains('is-copied')];
    await T.wait(300);
    labels.push(button.textContent, button.classList.contains('is-copied'));
    T.check('T-SIT-1: without the Clipboard API the button copies the code with a temporary field, says so, and offers to copy again',
      selected.join('|') === 'copy|' + code.textContent.replace(/\r\n/g, '\n') && http.doc.querySelectorAll('textarea').length === areas && labels.join() === 'Copiado,true,Copiar,false', { selected: selected, labels: labels });
    http.frame.remove();

    // R-SIT-1, R-SIT-4: the install line of the home page, which is not a <pre>
    var home = await open('/'), install = home.doc.querySelector('.site-install'), installButton = install.querySelector('button.copy'), copiedAtHome = [];
    Object.defineProperty(home.win.navigator, 'clipboard', { configurable: true, value: { writeText: function (text) { copiedAtHome.push(text); return Promise.resolve(); } } });
    install.querySelector('code').click();
    var afterCode = copiedAtHome.length;
    installButton.click();
    await T.wait(20);
    T.check('R-SIT-1: in the install line of the home page only the button copies, and the line does not show the copy cursor',
      afterCode === 0 && copiedAtHome.join() === 'npm install estructura-js' && installButton.textContent === 'Copied' && home.win.getComputedStyle(install).cursor !== 'copy',
      { afterCode: afterCode, copied: copiedAtHome, button: installButton.textContent, cursor: home.win.getComputedStyle(install).cursor });
    home.frame.remove();
    http = await open('/es/extensions/http/');
    T.check('SIT-3: the page does not add types to the core', http.win._e.type('print').join() === 'String', http.win._e.type('print').join());
    http.frame.remove();

    // Z-SIT-1: the demo of Routing changes the address of the page, which is the base of its relative links
    var moved = [], paths = [], checked = 0;
    for (var routingUrl of ['/extensions/routing/', '/es/extensions/routing/']) {
      var routing = await open(routingUrl), targets = function () {
        return [].slice.call(routing.doc.querySelectorAll('a[href]:not([href^="#"]):not(#test_link), link[rel~="icon"]')).map(function (el) { return el.href; });
      };
      await until(function () { return routing.doc.querySelector('.docs-pager'); });
      var before = targets();
      routing.doc.getElementById('test_link').click();
      await until(function () { return routing.win.location.pathname !== routingUrl; });
      paths.push(routing.win.location.pathname);
      targets().forEach(function (target, index) { checked++; if (target !== before[index]) { moved.push(before[index] + ' -> ' + target); } });
      routing.frame.remove();
    }
    T.check('Control: the demo of Routing changes the address of the page', paths.length === 2 && paths.every(function (path) { return /\/extensions\/routing\/test\/\d+$/.test(path); }), paths);
    T.check('Z-SIT-1: after using the demo of Routing, every link of the page and its icon lead to the same address', checked > 30 && moved.length === 0, { checked: checked, moved: moved });

    // The page is not scrolled sideways, so what does not fit in it cannot be reached
    var cut = [], narrow, links;
    for (var url of ['/index.html', '/es/index.html', '/extensions/http/index.html', '/es/extensions/http/index.html']) {
      narrow = await open(url);
      await narrow.doc.fonts.ready;
      // The widths of the phones that are used the most, the ones around each change of the bar, and with larger letters
      for (var setting of ['320 100', '340 100', '360 100', '375 100', '390 100', '399 100', '400 100', '479 100', '480 100', '767 100', '768 100', '1024 100', '360 150', '600 150', '800 150']) {
        var width = +setting.split(' ')[0];
        narrow.frame.style.width = width + 'px';
        narrow.doc.documentElement.style.fontSize = setting.split(' ')[1] + '%';
        // The scroll bar of a window with 400% zoom is only 4 pixels wide, and phones have none
        narrow.doc.documentElement.style.scrollbarWidth = width < 360 ? 'none' : '';
        await until(function () { return narrow.win.innerWidth === width; });
        // At least the logo, the guide, the extensions, the search, and the language. The others are in the menu and the footer
        var bar = narrow.doc.querySelector('.site-links').getBoundingClientRect();
        links = [].slice.call(narrow.doc.querySelectorAll('.site-bar :is(a, button)')).filter(function (link) { return narrow.win.getComputedStyle(link).display !== 'none'; });
        links.forEach(function (link) {
          var box = link.getBoundingClientRect();
          // With larger letters, a link that has no room is in a second line, out of sight until it takes the focus
          if (/ 150$/.test(setting) && link.closest('.site-links') && box.top >= bar.bottom) { return; }
          if (!box.width || box.left < 0 || box.right > width || box.top >= bar.bottom) { cut.push(url + ' ' + setting + ' ' + link.className + ' ' + Math.round(box.left) + '-' + Math.round(box.right)); }
        });
        if (links.length < 5) { cut.push(url + ' ' + setting + ': ' + links.length); }
      }
      narrow.frame.remove();
    }
    T.check('T-SIT-1: every link and button of the top bar fits in it, from 320 pixels (also an ordinary window with 400% zoom)', cut.length === 0, cut);

    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
