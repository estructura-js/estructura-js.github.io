// What the documentation does for its reader, in both languages: the panel and the choice of the scripts of the home
// page, the search, the menus of a small screen, the table of contents, the tabs, and the quick starts of the extensions.
(async function () {
  'use strict';

  function open(url, width) {
    var frame = document.createElement('iframe');
    frame.style.cssText = 'height:800px;width:' + (width || 1300) + 'px';
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error('timeout: ' + url)); }, 20000);
      frame.onload = function () {
        clearTimeout(timer);
        var doc = frame.contentDocument;
        resolve({
          frame: frame, win: frame.contentWindow, doc: doc,
          $: function (selector) { return doc.querySelector(selector); },
          all: function (selector) { return [].slice.call(doc.querySelectorAll(selector)); }
        });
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
  function visible(el) { return !!el && el.getClientRects().length > 0; }
  function key(target, name, more) {
    var view = target.ownerDocument.defaultView;
    target.dispatchEvent(new view.KeyboardEvent('keydown', Object.assign({ key: name, bubbles: true, cancelable: true }, more)));
  }
  // Each block of code that is seen: whether it is wider than its room, and whether it takes the focus
  function blocks(page) {
    return page.all('pre code').filter(visible).map(function (el) { return [el.scrollWidth > el.clientWidth, el.getAttribute('tabindex') === '0']; });
  }
  // The code of a block, without the bar that docs.js adds
  function code(el) { return el.querySelector('code').textContent; }

  try {
    var ROOTS = ['/', '/es/'];

    for (var root of ROOTS) {
      // ---------- Home page ----------
      var home = await open(root);
      await until(function () { return home.$('[data-rule].is-match'); });
      var answers = [];
      home.all('[data-call]').forEach(function (button) {
        button.click();
        answers.push([button.getAttribute('data-call'), home.all('.is-match').map(function (line) { return line.getAttribute('data-rule'); }).join(), home.all('[data-call][aria-pressed="true"]').length, button.querySelector('.home-result').textContent]);
      });
      T.check(root + ': each call of the panel lights only the rule that answers it', answers.length === 5 && answers.every(function (a) { return a[0] === a[1] && a[2] === 1; }), answers);
      var next = new Date(); next.setDate(next.getDate() + 7);
      T.check(root + ': the results of the panel are those of the calls', answers[0][3] === '5' && /^"\w+ Ana"$/.test(answers[1][3]) && answers[2][3] === '[1, 2, 3]' &&
        answers[3][3].indexOf(String(next.getDate())) !== -1 && answers[3][3].indexOf(String(next.getFullYear())) !== -1 && answers[4][3] === '{ eur: 6.5 }', answers);
      T.check(root + ': the panel leaves nothing in the core of the page', Object.keys(home.win._e(2, 3)).length === 0 && home.win._e.type({ eur: 1 }).join() === 'Object', Object.keys(home.win._e(2, 3)));

      var box = home.$('.home-import'), input = function (value) { return box.querySelector('input[value="' + value + '"]'); };
      var sources = function () { return (code(box).match(/src="[^"]+"/g) || []).map(function (src) { return src.slice(5, -1); }); };
      var before = await (await fetch(root)).text();
      T.check(root + ': the scripts written in the page are the ones that the choice gives at first',
        new home.win.DOMParser().parseFromString(before, 'text/html').querySelector('.home-import code').textContent.replace(/\r\n/g, '\n') === code(box), code(box));
      T.check(root + ': Handlers brings Events, before it', sources().map(function (src) { return src.split('/').pop(); }).join() === 'estructura.umd.js,estructura.events.js,estructura.handlers.js' && input('events').parentNode.classList.contains('is-needed'), sources());
      ['components', 'sqlite.frontend'].forEach(function (name) { input(name).click(); });
      input('handlers').click();
      input('fixed').click();
      var version = home.$('.site-version').textContent;
      var cdn = 'https://cdn.jsdelivr.net/gh/estructura-js/estructura-js.github.io@' + version + '/';
      T.check(root + ': a fixed version, with a dependency and an extension that is not in the CDN',
        sources().join() === [cdn + 'estructura.umd.min.js', cdn + 'extensions/http/estructura.http.min.js', cdn + 'extensions/components/estructura.components.min.js', 'estructura.sqlite.frontend.js'].join() &&
        !input('events').parentNode.classList.contains('is-needed') && visible(box.querySelector('.docs-note')), sources());
      input('fixed').form.elements.version[0].click();
      home.all('.home-import input[name="extension"]').forEach(function (el) { if (!el.checked) { el.click(); } });
      var files = sources().slice(0, -1).map(function (src) { return src.replace('https://estructura.okzgn.com', ''); }), missing = [];
      for (var file of files) { if (!(await fetch(file)).ok) { missing.push(file); } }
      T.check(root + ': with every extension, each address exists and nothing is repeated', files.length === 8 && missing.length === 0 && new Set(sources()).size === 9, { files: files, missing: missing });
      // They run in the order in which they are given
      var blank = document.createElement('iframe');
      document.body.appendChild(blank);
      var failed = [];
      blank.contentWindow.onerror = function (message) { failed.push(message); };
      for (file of files) {
        await new Promise(function (resolve) {
          var script = blank.contentDocument.createElement('script');
          script.onload = script.onerror = resolve;
          script.src = file;
          blank.contentDocument.body.appendChild(script);
        });
      }
      T.check(root + ': those scripts load in that order without an error', failed.length === 0 && ['_http', '_dom', '_events', '_reactive', '_components', '_handlers', '_routing'].every(function (name) { return typeof blank.contentWindow[name] === 'function'; }), failed);
      blank.remove();

      // Tabs of the first step
      var tabs = home.all('.docs-tab');
      tabs[0].focus();
      key(tabs[0], 'ArrowRight');
      T.check(root + ': the arrows move through the tabs, and one panel is shown', tabs.length === 3 && home.doc.activeElement === tabs[1] && home.all('.docs-tabpanel').map(visible).join() === 'false,true,false', home.all('.docs-tabpanel').map(visible));
      // On paper every panel is shown, without the tabs: each one has its name
      T.check(root + ': each panel has the name of its tab, for paper', home.all('.docs-tabpanel').map(function (panel) { return panel.getAttribute('data-name'); }).join() === tabs.map(function (tab) { return tab.textContent; }).join(), home.all('.docs-tabpanel').map(function (panel) { return panel.getAttribute('data-name'); }));
      home.frame.remove();

      // ---------- Search ----------
      var http = await open(root + 'extensions/http/');
      await until(function () { return http.$('.docs-pager'); });
      http.$('.docs-main').click();
      key(http.doc.body, 'k', { ctrlKey: true });
      await until(function () { return http.$('.docs-search a'); });
      var field = http.$('.docs-search input'), found = function () { return http.all('.docs-search a'); };
      T.check(root + ': Ctrl+K opens the search, with the pages, and the focus in its field', http.$('.docs-search').open && http.doc.activeElement === field && found().length === 10, found().length);
      var search = function (text) {
        field.value = text;
        field.dispatchEvent(new http.win.Event('input', { bubbles: true }));
        return found()[0] ? new URL(found()[0].href).pathname + new URL(found()[0].href).hash : '';
      };
      var EXPECTED = [
        ['timeout', root + 'extensions/http/#options_timeout'],
        ['COLLISION', root + 'guide/#config_collision'],
        ['Routing', root + 'extensions/routing/'],
        ['Estructura (Default): Conflict for "save". A definition from type "Object" is overwriting another same name method or handler.', root + 'guide/#message_conflict'],
        ['Estructura (api): The instance already exists, so the options passed to "instance" were ignored. Use "config" to change them.', root + 'guide/#message_instance'],
        // With the names of the program, which are in no page
        ['Estructura (Default): Name "length" is a reserved word and cannot be used.', root + 'guide/#message_reserved'],
        ['Estructura (app): Subtype definition "Tags" contains an invalid value which has been ignored.', root + 'guide/#message_alias'],
        ['Uncaught TypeError: _e(...).size is not a function', root + 'guide/#problem_not_a_function'],
        ['TypeError: api(value(1), "a").size is not a function', root + 'guide/#problem_not_a_function'],
        ['.type(', root + 'guide/#type'],
        ['zzzz', '']
      ];
      var wrong = EXPECTED.filter(function (pair) { return search(pair[0]) !== pair[1]; }).map(function (pair) { return [pair[0], search(pair[0])]; });
      T.check(root + ': the search finds options, functions, pages, and messages copied from the console', wrong.length === 0, wrong);
      var said = http.$('.docs-search-status');
      T.check(root + ': with nothing found, it says so', said.getBoundingClientRect().height > 20 && !said.classList.contains('docs-hidden') && /\S/.test(said.textContent) && field.getAttribute('aria-expanded') === 'false', [said.textContent, said.className]);
      T.check(root + ': an accent makes no difference', search('option') !== '' && search('option') === search('optión'), [search('option'), search('optión')]);
      // Every result leads to something that exists
      search('e');
      var lost = [], pages = {};
      for (var link of found()) {
        var address = new URL(link.href);
        if (!pages[address.pathname]) { pages[address.pathname] = new DOMParser().parseFromString(await (await fetch(address.pathname)).text(), 'text/html'); }
        if (address.hash && !pages[address.pathname].getElementById(address.hash.slice(1))) { lost.push(link.href); }
      }
      T.check(root + ': the results lead to a part of a page that exists', found().length === 30 && lost.length === 0, lost);
      T.check(root + ': a screen reader is told how many there are, also when they are not all shown', /30 \D+ \d{3} /.test(said.textContent) && said.classList.contains('docs-hidden') && field.getAttribute('aria-expanded') === 'true', said.textContent);
      search('abort');
      key(field, 'ArrowDown');
      key(field, 'ArrowUp');
      key(field, 'ArrowUp');
      var last = found().length - 1;
      T.check(root + ': the arrows choose a result, also from the first one to the last one', found()[last].getAttribute('aria-selected') === 'true' && field.getAttribute('aria-activedescendant') === found()[last].id && http.all('.docs-search [aria-selected="true"]').length === 1, last);
      search('timeout');
      key(field, 'Enter');
      await until(function () { return http.win.location.hash; });
      T.check(root + ': Enter goes to the result, in this same page, and closes the search', http.win.location.hash === '#options_timeout' && !http.$('.docs-search').open, http.win.location.href);
      ['/', 'k', 's'].forEach(function (name) { key(http.doc.body, name); });
      var alone = http.$('.docs-search').open;
      key(http.doc.body, 'K', { metaKey: true });
      T.check(root + ': no key opens it on its own (it would get in the way of who dictates), and the shortcut opens it again', !alone && http.$('.docs-search').open, alone);
      var close_button = http.$('.docs-search-close'), close_name = close_button.getAttribute('aria-label');
      close_button.click();
      // The name starts with the text that is seen: it is what someone who uses the voice says
      T.check(root + ': its button closes it, and its name starts with its text', !http.$('.docs-search').open && close_name.indexOf(close_button.textContent) === 0 && close_name !== close_button.textContent, close_name);
      // One Escape closes it, also with text written, and so does a click outside, but not the end of a selection
      key(http.doc.body, 'k', { ctrlKey: true });
      search('timeout');
      key(field, 'Escape');
      var closings = [http.$('.docs-search').open];
      key(http.doc.body, 'k', { ctrlKey: true });
      field.dispatchEvent(new http.win.MouseEvent('mousedown', { bubbles: true }));
      http.$('.docs-search').dispatchEvent(new http.win.MouseEvent('click', { bubbles: true }));
      closings.push(http.$('.docs-search').open);
      http.$('.docs-search').dispatchEvent(new http.win.MouseEvent('mousedown', { bubbles: true }));
      http.$('.docs-search').dispatchEvent(new http.win.MouseEvent('click', { bubbles: true }));
      closings.push(http.$('.docs-search').open);
      T.check(root + ': one Escape or a click outside closes it, and the end of a selection does not', closings.join() === 'false,true,false', closings);

      // ---------- Table of contents, and links of each row ----------
      var headings = http.all('.docs-main :is(h2, h3)[id]').map(function (h) { return '#' + h.id; });
      T.check(root + ': the table of contents has every section, in order', headings.length > 10 && http.all('.docs-toc a').map(function (a) { return a.getAttribute('href'); }).join() === headings.join(), headings.length);
      var marked = [];
      for (var part of ['#progress_and_cancellation', '#install', '#outcome_and_errors']) {
        http.$(part).scrollIntoView({ behavior: 'instant' });
        await until(function () { return http.$('.docs-toc a[aria-current]').getAttribute('href') === part; }, 2000);
        marked.push(http.$('.docs-toc a[aria-current]').getAttribute('href'));
      }
      T.check(root + ': it marks the section that is being read', marked.join() === '#progress_and_cancellation,#install,#outcome_and_errors', marked);
      var rows = http.all('.docs-api > li');
      var wide = blocks(http);
      T.check(root + ': every option and method has its own address', rows.length > 20 && rows.every(function (row) { return row.id && row.querySelector('.docs-term > .docs-anchor').getAttribute('href') === '#' + row.id; }), rows.length);

      // ---------- Focus with the keyboard, under a bar that stays on top ----------
      http.doc.documentElement.style.scrollBehavior = 'auto';
      var hidden = [], focused = 0, moved = [];
      for (var size of [1300, 1100, 390]) {
        http.frame.style.width = size + 'px';
        await until(function () { return http.win.innerWidth === size; });
        var stops = http.all('main :is(a, button), .site-footer a').filter(visible), tops = http.all('.site-bar, .docs-subbar').filter(function (el) { return visible(el) && http.win.getComputedStyle(el).position === 'sticky'; });
        http.win.scrollTo(0, http.doc.documentElement.scrollHeight);
        stops.reverse().forEach(function (el) {
          el.focus();
          focused++;
          var bottom = Math.max.apply(null, tops.map(function (bar) { return bar.getBoundingClientRect().bottom; }));
          if (el.getBoundingClientRect().top < bottom) { hidden.push(size + ' ' + (el.getAttribute('href') || el.className)); }
        });
        http.win.scrollTo(0, 2000);
        tops.forEach(function (bar) { bar.querySelectorAll('a, button').forEach(function (el) { if (visible(el)) { el.focus(); if (http.win.pageYOffset !== 2000) { moved.push(size + ' ' + el.className + ' ' + http.win.pageYOffset); } } }); });
      }
      T.check(root + ': going back with the keyboard, the bar does not cover what has the focus', focused > 200 && hidden.length === 0, { focused: focused, hidden: hidden.slice(0, 10) });
      T.check(root + ': and the focus on the bar does not move the page', moved.length === 0, moved);
      http.frame.remove();

      // ---------- Search: when something does not arrive ----------
      var partial = await open(root + 'extensions/events/'), arrives = false, request = partial.win.fetch, append = partial.doc.body.appendChild;
      await until(function () { return partial.$('.docs-pager'); });
      partial.doc.body.appendChild = function (el) {
        if (!arrives && /docs\.search\.js$/.test(el.src || '')) { el.src = '/not_there.js'; }
        return append.call(partial.doc.body, el);
      };
      partial.$('.site-search').click();
      var notice = await until(function () { return partial.$('dialog[open]'); }), notice_text = notice && notice.textContent;
      if (notice) { notice.querySelector('button').click(); }
      T.check(root + ': when its file cannot be loaded, a dialog says so, and it can be closed', /\S{4}/.test(notice_text || '') && await until(function () { return !partial.$('dialog'); }), notice_text);
      arrives = true;
      partial.win.fetch = function (url) { return /guide\/$/.test(url) ? Promise.reject(new TypeError('Failed to fetch')) : request.apply(partial.win, arguments); };
      partial.$('.site-search').click();
      await until(function () { return partial.$('.docs-search a'); });
      var partly = [partial.all('.docs-search a').length, partial.$('.docs-search-status').textContent, visible(partial.$('.docs-search-status')) && !partial.$('.docs-search-status').classList.contains('docs-hidden')];
      T.check(root + ': with a page that cannot be loaded, it searches in the others, and says that there may be more', partly[0] === 9 && partly[1].length > 40 && partly[2], partly);
      partial.win.fetch = request;
      partial.$('.docs-search-close').click();
      partial.$('.site-search').click();
      await until(function () { return partial.all('.docs-search a').length === 10; });
      T.check(root + ': the next time that it is opened, it tries again', partial.all('.docs-search a').length === 10 && partial.$('.docs-search-status').classList.contains('docs-hidden'), partial.$('.docs-search-status').textContent);
      partial.frame.remove();

      // ---------- Medium screen: the navigation, in view, is between "On this page" and its panel ----------
      var medium = await open(root + 'extensions/dom/', 1100);
      await until(function () { return medium.$('.docs-toc'); });
      var opener = medium.$('.docs-subbar button[aria-controls="docs_toc"]');
      opener.focus();
      opener.click();
      var first = medium.doc.activeElement;
      key(first, 'Escape');
      T.check(root + ': on a medium screen, the focus goes to the contents when they open, and back to the button with Escape', first === medium.$('.docs-toc a') && medium.doc.activeElement === opener && !visible(medium.$('.docs-toc .docs-panel')), first.outerHTML);
      medium.frame.remove();

      // ---------- Theme ----------
      localStorage.removeItem('estructura-theme');
      var themed = await open(root + 'guide/'), other = await open(root + 'examples/pos-services-and-products/'), dark = themed.win.matchMedia('(prefers-color-scheme: dark)').matches;
      var option = function (page, value) { return page.$('.site-theme input[value="' + value + '"]'); };
      var look = function (page) { var style = page.win.getComputedStyle(page.doc.body); return [page.doc.documentElement.getAttribute('data-theme'), style.backgroundColor, page.$('meta[name="theme-color"]').content].join(); };
      var LIGHT = 'light,rgb(251, 248, 239),#fbf8ef', DARK = 'dark,rgb(21, 19, 13),#15130d', looks = [look(themed), option(themed, 'auto').checked];
      T.check(root + ': the choice of the theme is on the left of the search, and starts with the one of the system', themed.$('.site-theme').nextElementSibling === themed.$('.site-search') && looks.join() === [dark ? DARK : LIGHT, true].join(), looks);
      looks = [];
      for (var value of ['dark', 'light']) {
        option(themed, value).click();
        await until(function () { return look(other) === look(themed); });
        var later = await open(root);
        looks.push(look(themed), look(other), look(later), option(later, value).checked);
        later.frame.remove();
      }
      T.check(root + ': the chosen theme is that of every page: the ones that are open, and the next ones', looks.join() === [DARK, DARK, DARK, true, LIGHT, LIGHT, LIGHT, true].join(), looks);
      // Each tap goes on to the next one, where only the chosen one is seen
      themed.frame.style.width = '390px';
      await until(function () { return themed.win.innerWidth === 390; });
      var place = themed.$('.site-theme').getBoundingClientRect(), taps = [];
      for (var tap = 0; tap < 3; tap++) {
        themed.doc.elementFromPoint(place.left + place.width / 2, place.top + place.height / 2).click();
        taps.push(themed.$('.site-theme input:checked').value, themed.all('.site-theme label').filter(function (el) { return themed.win.getComputedStyle(el).opacity === '1'; }).length);
      }
      T.check(root + ': on a small screen, only the chosen theme is seen, and each tap goes on to the next one', taps.join() === 'dark,1,auto,1,light,1', taps);
      localStorage.removeItem('estructura-theme');
      themed.frame.remove();
      other.frame.remove();

      // ---------- Small screen ----------
      var small = await open(root + 'extensions/dom/', 390);
      await until(function () { return small.$('.docs-toc'); });
      var buttons = small.all('.docs-subbar button'), panels = [small.$('.docs-sidebar .docs-panel'), small.$('.docs-toc .docs-panel')];
      var state = function () { return panels.map(visible).join() + ' ' + buttons.map(function (b) { return b.getAttribute('aria-expanded'); }).join(); };
      var states = [state()];
      buttons[0].click(); states.push(state());
      buttons[1].click(); states.push(state());
      key(small.doc.activeElement, 'Escape'); states.push(state());
      buttons[0].click(); small.$('.docs-main').click(); states.push(state());
      buttons[1].click(); small.$('.docs-toc a[href="#demo"]').click(); states.push(state());
      buttons[0].click(); small.$('.docs-sidebar a').focus(); states.push(state());
      small.$('.docs-main a').focus();
      // A window without a screen never has the focus in Firefox, which then sends no event
      if (!small.doc.hasFocus()) { small.$('.docs-main a').dispatchEvent(new small.win.FocusEvent('focusin', { bubbles: true })); }
      states.push(state());
      T.check(root + ': on a small screen, the menu and the contents open one at a time, and close with Escape, outside, on a link, or when the focus leaves',
        states.join(' | ') === ['false,false false,false', 'true,false true,false', 'false,true false,true', 'false,false false,false', 'false,false false,false', 'false,false false,false', 'true,false true,false', 'false,false false,false'].join(' | '), states);
      // Each part of a piece of code that is cut looks like another one
      var pieces = small.all('.docs-main :is(p, li):not(.docs-term) > code').filter(visible), cut = pieces.filter(function (el) { return el.getClientRects().length > 1; });
      T.check(root + ': on a small screen, a short piece of code is not cut at the end of a line, and a long one is', pieces.length > 50 && cut.length > 0 && cut.every(function (el) { return el.textContent.length > 30; }),
        cut.map(function (el) { return el.textContent; }));
      small.frame.style.width = '340px';
      await until(function () { return small.win.innerWidth === 340; });
      T.check(root + ': where a short one may not fit, it can be cut too', pieces.every(function (el) { return small.win.getComputedStyle(el).whiteSpace === 'normal'; }));
      small.frame.style.width = '390px';
      await until(function () { return small.win.innerWidth === 390; });
      // What is wider than its block can be scrolled with the keyboard, so it takes the focus; what fits does not
      await until(function () { return small.$('pre code[tabindex]'); });
      var narrow = blocks(small);
      T.check(root + ': only the code that is wider than its block takes the focus', narrow.filter(function (b) { return b[0]; }).length > 5 && narrow.every(function (b) { return b[0] === b[1]; }) &&
        wide.some(function (b) { return !b[0]; }) && wide.every(function (b) { return b[0] === b[1]; }), { narrow: narrow, wide: wide });
      T.check(root + ': the search and the language keep their names where there is no room to show them', visible(small.$('.site-search span')) && visible(small.$('.site-lang span')) && small.$('.site-lang').offsetWidth < 60, small.$('.site-lang').offsetWidth);
      // Without <dialog> there is no search, and its button does not stay
      small.$('.site-search').hidden = true;
      T.check(root + ': a hidden button of the search is not seen', !visible(small.$('.site-search')), null);
      T.check(root + ': the title is in the first screen', small.$('h1').getBoundingClientRect().top + small.win.pageYOffset < 200, small.$('h1').getBoundingClientRect().top);
      small.frame.remove();

      // ---------- Quick starts: they run as they are written, after the scripts of "Import" ----------
      var START = {
        dom: ['<p class="card">1</p><p class="card">2</p>', function (win) { return win.states.join() === 'ready,ready' && win.document.querySelectorAll('.card[title]').length === 2 && win.document.querySelector('.card').style.color === 'darkgoldenrod'; }],
        // The example ends without a listener; without its last line, the listener answers
        events: ['<button id="save"></button>', function (win, run, text) {
          var target = win.document.querySelector('#save');
          target.click();
          var silent = win.logs.length === 0;
          run(text.slice(0, text.lastIndexOf('_events(')));
          target.click();
          return silent && win.logs.length === 1 && / click$/.test(win.logs[0]);
        }],
        reactive: ['', function (win) {
          var field = win.document.querySelector('#app input'), text = win.document.querySelector('#app p');
          if (field.value !== 'Ana' || !/Ana$/.test(text.textContent)) { return false; }
          field.value = 'Eva';
          field.dispatchEvent(new win.Event('input', { bubbles: true }));
          return new Promise(function (resolve) { setTimeout(function () { resolve(/Eva$/.test(text.textContent) && win.state.name === 'Eva'); }, 50); });
        }],
        handlers: ['', function (win) {
          var target = win.document.querySelector('[data-e-handler]'), before = target.textContent;
          target.click();
          return before !== target.textContent && /^(Hello|Hola)$/.test(target.textContent);
        }]
      };
      for (var name of Object.keys(START)) {
        var page = await open(root + 'extensions/' + name + '/');
        var install = (code(page.$('#install ~ pre')).match(/src="[^"]+"/g) || []).map(function (src) { return src.slice(5, -1).replace('https://estructura.okzgn.com', ''); });
        var example = code(page.$('#quick_start ~ pre'));
        page.frame.remove();
        var place = document.createElement('iframe'), thrown = [];
        document.body.appendChild(place);
        var win = place.contentWindow, put = function (attributes, text) {
          return new Promise(function (resolve) {
            var script = place.contentDocument.createElement('script');
            if (attributes) { script.onload = script.onerror = resolve; script.src = attributes; }
            else { script.textContent = text; }
            place.contentDocument.body.appendChild(script);
            if (!attributes) { resolve(); }
          });
        };
        win.logs = [];
        win.onerror = function (message) { thrown.push(message); };
        ['log', 'error', 'warn'].forEach(function (method) { win.console[method] = function () { (method === 'log' ? win.logs : thrown).push([].slice.call(arguments).join(' ')); }; });
        for (var src of install) { await put(src); }
        var markup = /<script>/.test(example) ? example.split('<script>') : [START[name][0], example];
        place.contentDocument.body.insertAdjacentHTML('beforeend', /^\s*</.test(example) ? markup[0] : START[name][0]);
        if (/^\s*</.test(example) ? markup.length > 1 : true) { await put('', markup[1].replace('</' + 'script>', '')); }
        await T.wait(20);
        T.check(root + ': the install and the quick start of ' + name + ' work as they are written', install.length >= 2 && await START[name][1](win, function (text) { put('', text); }, example) && thrown.length === 0, { install: install, thrown: thrown, logs: win.logs });
        place.remove();
      }
    }
    T.done();
  }
  catch (e) {
    T.done(e);
  }
})();
