/* shared/docs.js — the scripts of every page of the documentation */
(function (global) {
  'use strict';

  var Docs = global.Docs = global.Docs || {};

  function domAll(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  /* An element with its class, its attributes, and its text */
  function make(tag, className, attributes, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    for (var name in attributes) {
      if (Object.prototype.hasOwnProperty.call(attributes, name)) el.setAttribute(name, attributes[name]);
    }
    if (text !== undefined) el.textContent = text;
    return el;
  }

  /* A link to a part of the page, which Routing leaves alone */
  function anchor(className, id, text) {
    return make('a', className, { href: '#' + id, 'data-e-routing-excluded': '' }, text);
  }

  /* Folder of the site, from the address of this file */
  var ROOT = document.currentScript ? document.currentScript.src.replace(/shared\/docs\.js.*$/, '') : '/';

  /* Texts by page language (<html lang>) */
  Docs.i18n = {
    en: {
      copy: 'Copy', copied: 'Copied', copyFailed: 'Not copied: the code is selected', backToTop: 'Back to top', sectionLink: 'Link to this section',
      skipToContent: 'Skip to content', onThisPage: 'On this page', previous: 'Previous', next: 'Next', pager: 'Previous and next page',
      close: 'Close', searchFailed: 'The search could not be loaded. Check the connection and open it again.'
    },
    es: {
      copy: 'Copiar', copied: 'Copiado', copyFailed: 'No se copió: el código queda seleccionado', backToTop: 'Volver arriba', sectionLink: 'Enlace a esta sección',
      skipToContent: 'Saltar al contenido', onThisPage: 'En esta página', previous: 'Anterior', next: 'Siguiente', pager: 'Página anterior y siguiente',
      close: 'Cerrar', searchFailed: 'No se pudo cargar el buscador. Revise la conexión y ábralo otra vez.'
    }
  };
  Docs.lang = function () {
    var lang = String(document.documentElement.getAttribute('lang') || '').toLowerCase().split('-')[0];
    return Docs.i18n[lang] ? lang : 'en';
  };
  Docs.t = function (key) {
    return Docs.i18n[Docs.lang()][key];
  };

  /* The copy button of the code. If the browser does not allow it, the button says so and the text is left selected */
  Docs.Copy = {
    SELECTOR: 'pre, .site-install',
    DURATION: 1600,
    init: function (root) {
      domAll(this.SELECTOR, root).forEach(function (pre) {
        var code = pre.querySelector('code');
        var btn = pre.querySelector('button.copy');
        if (!code || !btn || btn.__docsCopyBound) return;
        btn.__docsCopyBound = true;
        btn.addEventListener('click', function () {
          Docs.Copy.write(code.textContent, function (copied) {
            if (!copied) Docs.Copy.select(code);
            Docs.Copy.notify(btn, copied);
          });
        });
      });
    },
    /* Calls fn with true, or with false if it could not */
    write: function (text, fn) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { fn(true); }, function () { fn(Docs.Copy.command(text)); });
        return;
      }
      fn(this.command(text));
    },
    /* Without the Clipboard API, or without permission to use it */
    command: function (text) {
      var ta = document.createElement('textarea'), copied = false, focused = document.activeElement;
      ta.value = text;
      /* Fixed, so that selecting it does not scroll the page */
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      try { ta.select(); copied = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      /* Without this, the next Tab starts from the top of the page */
      if (focused && typeof focused.focus === 'function') {
        try { focused.focus({ preventScroll: true }); } catch (e) {}
      }
      return copied;
    },
    select: function (code) {
      try {
        var range = document.createRange(), selection = window.getSelection();
        range.selectNodeContents(code);
        selection.removeAllRanges();
        selection.addRange(range);
      } catch (e) {}
    },
    notify: function (btn, copied) {
      btn.textContent = Docs.t(copied ? 'copied' : 'copyFailed');
      btn.classList.toggle('is-copied', copied);
      if (btn.__docsCopyTimer) clearTimeout(btn.__docsCopyTimer);
      btn.__docsCopyTimer = setTimeout(function () {
        btn.textContent = Docs.t('copy');
        btn.classList.remove('is-copied');
      }, this.DURATION * (copied ? 1 : 2));
    }
  };

  /* Turns a list of alternatives (ul.docs-options: each one is a <p> with its name and what it contains) into tabs */
  Docs.Tabs = {
    SELECTOR: 'ul.docs-options',
    count: 0,
    init: function (root) {
      domAll(this.SELECTOR, root).forEach(function (ul) { Docs.Tabs.build(ul); });
    },
    build: function (ul) {
      var prefix = 'docs_tabs_' + (++this.count) + '_';
      var wrap = make('div', 'docs-tabs');
      var list = make('div', 'docs-tablist', { role: 'tablist', 'aria-label': ul.getAttribute('aria-label') || '' });
      wrap.appendChild(list);
      var tabs = domAll(':scope > li', ul).map(function (li, i) {
        var name = li.firstElementChild;
        var tab = make('button', 'docs-tab', { type: 'button', role: 'tab', id: prefix + i, 'aria-controls': prefix + i + '_panel' }, name.textContent);
        /* data-name: for paper, where the tabs are not printed (docs.base.css) */
        var panel = make('div', 'docs-tabpanel', { role: 'tabpanel', id: prefix + i + '_panel', 'aria-labelledby': prefix + i, 'data-name': name.textContent });
        li.removeChild(name);
        while (li.firstChild) panel.appendChild(li.firstChild);
        list.appendChild(tab);
        wrap.appendChild(panel);
        tab.addEventListener('click', function () { select(i, false); });
        return { tab: tab, panel: panel };
      });
      function select(index, focus) {
        tabs.forEach(function (t, i) {
          var on = i === index;
          t.tab.setAttribute('aria-selected', on ? 'true' : 'false');
          t.tab.tabIndex = on ? 0 : -1;
          t.panel.hidden = !on;
        });
        if (focus) tabs[index].tab.focus();
      }
      list.addEventListener('keydown', function (ev) {
        var current = tabs.map(function (t) { return t.tab; }).indexOf(document.activeElement);
        if (current === -1) return;
        var next = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: tabs.length - 1 }[ev.key];
        if (next === undefined) return;
        ev.preventDefault();
        select((next + tabs.length) % tabs.length, true);
      });
      select(0, false);
      ul.parentNode.replaceChild(wrap, ul);
    }
  };

  /* "Back to top" button of the long pages */
  Docs.Scroll = {
    init: function () {
      var top = anchor('docs-top', '', '');
      top.setAttribute('aria-label', Docs.t('backToTop'));
      top.title = Docs.t('backToTop');
      top.addEventListener('click', function (ev) {
        ev.preventDefault();
        window.scrollTo({ top: 0 });
        var brand = document.querySelector('.site-brand');
        if (brand) brand.focus({ preventScroll: true });
      });
      document.body.appendChild(top);
      var ticking = false;
      var update = function () {
        ticking = false;
        top.classList.toggle('is-visible', window.pageYOffset > window.innerHeight * 1.5);
      };
      var onScroll = function () {
        if (ticking) return;
        ticking = true;
        window.requestAnimationFrame(update);
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
      update();
    }
  };

  /* The colors of the code (docs.components.css) */
  Docs.Highlight = {
    JS: 'https://cdn.jsdelivr.net/gh/highlightjs/cdn-release@11.11.1/build/highlight.min.js',
    /* It changes with the version: curl -s URL | openssl dgst -sha384 -binary | openssl base64 -A */
    JS_SRI: 'sha384-RH2xi4eIQ/gjtbs9fUXM68sLSi99C7ZWBRX1vDrVv6GQXRibxXLbwO2NGZB74MbU',
    init: function () {
      var script = make('script', '', { src: this.JS, integrity: this.JS_SRI, crossorigin: 'anonymous' });
      script.onload = function () { if (global.hljs) global.hljs.highlightAll(); };
      document.body.appendChild(script);
    }
  };

  /* The bar of each code block: its language (class "language-*" of the <code>) and its copy button */
  Docs.CodeBars = {
    NAMES: { javascript: 'JavaScript', typescript: 'TypeScript', html: 'HTML', css: 'CSS', json: 'JSON', bash: 'Terminal' },
    init: function (root) {
      domAll('pre', root).forEach(function (pre) {
        var code = pre.querySelector('code'), btn = pre.querySelector('button.copy');
        if (!code || !btn || pre.querySelector('.code-bar')) return;
        var match = /\blanguage-(\w+)/.exec(code.className);
        var bar = make('div', 'code-bar');
        bar.appendChild(make('span', 'code-lang', {}, match && Docs.CodeBars.NAMES[match[1]] || ''));
        bar.appendChild(btn);
        pre.insertBefore(bar, pre.firstChild);
      });
    }
  };

  /* Within the text, a short piece of code stays whole at the end of a line. A long one breaks */
  Docs.InlineCode = {
    LONGEST: 30,
    init: function (root) {
      domAll('code', root).forEach(function (code) {
        if (!code.closest('pre, td, h2, h3, .docs-term') && code.textContent.length <= Docs.InlineCode.LONGEST) code.classList.add('is-whole');
      });
    }
  };

  /* What scrolls sideways takes the focus, to do it with the keyboard: not every browser gives it */
  Docs.Scrollers = {
    init: function (root) {
      if (!global.ResizeObserver) return;
      var observer = new ResizeObserver(function (entries) {
        entries.forEach(function (entry) {
          var el = entry.target;
          if (el.scrollWidth > el.clientWidth) el.setAttribute('tabindex', '0');
          else el.removeAttribute('tabindex');
        });
      });
      domAll('pre code, .docs-table', root).forEach(function (el) { observer.observe(el); });
    }
  };

  /* "#" link next to each heading and each API row with an id */
  Docs.Anchors = {
    init: function () {
      domAll('.docs-main :is(h2, h3)[id], .docs-api > li[id] > .docs-term').forEach(function (el) {
        var a = anchor('docs-anchor', el.id || el.parentNode.id, '#');
        a.setAttribute('aria-label', Docs.t('sectionLink'));
        el.appendChild(a);
      });
    }
  };

  /* "Previous" and "Next", in the order of the navigation */
  Docs.Pager = {
    init: function () {
      var main = document.querySelector('.docs-main');
      var links = domAll('.docs-nav ul:not(.is-outside) a');
      var index = links.map(function (a) { return a.getAttribute('aria-current'); }).indexOf('page');
      if (!main || index === -1) return;
      var nav = make('nav', 'docs-pager', { 'aria-label': Docs.t('pager') });
      [[links[index - 1], 'previous', 'docs-pager-prev'], [links[index + 1], 'next', 'docs-pager-next']].forEach(function (item) {
        if (!item[0]) return;
        var a = make('a', item[2], { href: item[0].getAttribute('href'), 'data-e-routing-excluded': '' });
        a.appendChild(make('span', 'docs-pager-label', {}, Docs.t(item[1])));
        a.appendChild(make('span', 'docs-pager-name', {}, item[0].textContent));
        nav.appendChild(a);
      });
      main.appendChild(nav);
    }
  };

  /* Makes the relative addresses absolute: the Routing demo changes the URL of the page */
  Docs.Links = {
    init: function () {
      domAll('a[href], link[rel~="icon"][href]').forEach(function (el) {
        if (el.getAttribute('href').charAt(0) !== '#') el.setAttribute('href', el.href);
      });
    }
  };

  /* The language switcher keeps the section: both languages have the same ids */
  Docs.Lang = {
    init: function () {
      domAll('a.site-lang').forEach(function (a) {
        a.addEventListener('click', function () {
          var hash = window.location.hash;
          var id = hash.length > 1 ? hash.slice(1) : '';
          try { id = decodeURIComponent(id); } catch (e) {}
          if (id && document.getElementById(id)) a.setAttribute('href', a.href.split('#')[0] + hash);
        });
      });
    }
  };

  /* "Skip to content" */
  Docs.Skip = {
    init: function () {
      var main = document.querySelector('main');
      if (!main) return;
      if (!main.id) main.id = 'main_content';
      document.body.insertBefore(anchor('docs-skip', main.id, Docs.t('skipToContent')), document.body.firstChild);
    }
  };

  /* The table of contents, from the headings with an id */
  Docs.TOC = {
    init: function () {
      var main = document.querySelector('.docs-main');
      if (!main || !main.parentNode.classList.contains('docs-page')) return;
      var toc = make('nav', 'docs-toc', { id: 'docs_toc', 'aria-label': Docs.t('onThisPage') });
      var panel = make('div', 'docs-panel');
      var list = make('ol'), inner = null;
      domAll('h2[id], h3[id]', main).forEach(function (h) {
        var li = make('li');
        li.appendChild(anchor('', h.id, h.textContent.replace(/\s+/g, ' ').trim()));
        if (h.tagName === 'H2' || !list.lastChild) {
          list.appendChild(li);
          inner = null;
          return;
        }
        if (!inner) inner = list.lastChild.appendChild(make('ol'));
        inner.appendChild(li);
      });
      panel.appendChild(make('p', 'docs-toc-title', {}, Docs.t('onThisPage')));
      panel.appendChild(list);
      toc.appendChild(panel);
      main.parentNode.insertBefore(toc, main);
    }
  };

  /* On small screens, the navigation and the table of contents open from the buttons of .docs-subbar */
  Docs.Panels = {
    init: function () {
      var buttons = domAll('.docs-subbar button');
      if (!buttons.length) return;
      function panelOf(button) { return document.getElementById(button.getAttribute('aria-controls')); }
      function set(button, open) {
        var panel = panelOf(button);
        button.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (panel) panel.classList.toggle('is-open', open);
      }
      function close() { buttons.forEach(function (button) { set(button, false); }); }
      function opened() { return buttons.filter(function (button) { return button.getAttribute('aria-expanded') === 'true'; })[0]; }
      buttons.forEach(function (button) {
        button.addEventListener('click', function () {
          var open = button.getAttribute('aria-expanded') !== 'true';
          close();
          set(button, open);
          /* If the navigation is in view, and has no button, its links are between this button and its panel */
          var link = open && buttons.some(function (other) { return !other.getClientRects().length; }) && panelOf(button).querySelector('a');
          if (link) link.focus();
        });
      });
      /* A click outside, or on one of its links */
      document.addEventListener('click', function (ev) {
        if (opened() && (!ev.target.closest('.docs-panel, .docs-subbar') || ev.target.closest('.docs-panel a'))) close();
      });
      /* The focus goes on to the content, which the panel would cover */
      document.addEventListener('focusin', function (ev) {
        if (opened() && !ev.target.closest('.docs-panel, .docs-subbar')) close();
      });
      document.addEventListener('keydown', function (ev) {
        var button = ev.key === 'Escape' && opened();
        if (!button) return;
        close();
        button.focus();
      });
    }
  };

  /* Marks the current section in the table of contents */
  Docs.Nav = {
    init: function () {
      this.links = domAll('.docs-toc a');
      if (!this.links.length) return;
      this.headings = this.links.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); });
      this.bind();
      this.update();
    },
    setCurrent: function (index) {
      this.current = index;
      this.links.forEach(function (a, i) {
        if (i === index) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      });
      var link = this.links[index];
      domAll('.docs-toc li').forEach(function (li) { li.classList.toggle('is-current', li.contains(link)); });
      this.reveal(link);
    },
    /* Keeps the current section in view in the column, which has its own scroll */
    reveal: function (a) {
      var box = a.closest('.docs-toc');
      if (box.scrollHeight <= box.clientHeight + 1) return;
      var br = box.getBoundingClientRect(), ar = a.getBoundingClientRect();
      var margin = br.height * 0.2;
      if (ar.top < br.top + margin) box.scrollTop += ar.top - br.top - margin;
      else if (ar.bottom > br.bottom - margin) box.scrollTop += ar.bottom - br.bottom + margin;
    },
    update: function () {
      var line = window.innerHeight * 0.25, doc = document.documentElement;
      var current = 0;
      this.headings.forEach(function (h, i) { if (h.getBoundingClientRect().top <= line) current = i; });
      /* At the end of the document, the last section is always the current one */
      if (window.innerHeight + window.pageYOffset >= doc.scrollHeight - 2) current = this.headings.length - 1;
      if (current !== this.current) this.setCurrent(current);
    },
    bind: function () {
      var self = this;
      var ticking = false;
      var settleTimer = null;
      var onScroll = function () {
        /* After a click, the chosen section stays current; the first real scroll resumes the tracking */
        if (self.locked === 'settled') self.locked = false;
        if (self.locked) {
          if (settleTimer) window.clearTimeout(settleTimer);
          settleTimer = window.setTimeout(function () {
            if (self.locked) self.locked = 'settled';
          }, 160);
          return;
        }
        if (ticking) return;
        ticking = true;
        window.requestAnimationFrame(function () { ticking = false; self.update(); });
      };
      var unlock = function () {
        if (!self.locked) return;
        self.locked = false;
        if (settleTimer) window.clearTimeout(settleTimer);
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
      window.addEventListener('wheel', unlock, { passive: true });
      window.addEventListener('touchstart', unlock, { passive: true });
      window.addEventListener('keydown', unlock);
      this.links.forEach(function (a, i) {
        a.addEventListener('click', function () {
          self.locked = true;
          self.setCurrent(i);
        });
      });
    }
  };

  /* The search (docs.search.js) is loaded the first time that it is opened, with its button or with Ctrl+K (Command+K) */
  Docs.SearchButton = {
    init: function () {
      var button = document.querySelector('.site-search');
      if (!button) return;
      if (!('HTMLDialogElement' in global)) { button.hidden = true; return; }
      var key = button.querySelector('kbd');
      if (key && /Mac|iPhone|iPad/.test(navigator.platform)) key.textContent = '⌘ K';
      button.addEventListener('click', this.open);
      document.addEventListener('keydown', function (ev) {
        if (!(ev.ctrlKey || ev.metaKey) || ev.shiftKey || ev.altKey || String(ev.key).toLowerCase() !== 'k') return;
        ev.preventDefault();
        Docs.SearchButton.open();
      });
    },
    open: function () {
      if (Docs.Search) return Docs.Search.open();
      if (Docs.SearchButton.loading) return;
      Docs.SearchButton.loading = true;
      var script = make('script', '', { src: ROOT + 'shared/docs.search.js' });
      script.onload = function () { Docs.Search.open(); };
      script.onerror = function () {
        Docs.SearchButton.loading = false;
        Docs.SearchButton.fail();
      };
      document.body.appendChild(script);
    },
    /* The file did not arrive: a dialog like its own says so */
    fail: function () {
      var dialog = make('dialog', 'docs-search', { 'aria-label': Docs.t('searchFailed') });
      var field = dialog.appendChild(make('div', 'docs-search-field'));
      field.appendChild(make('p', 'docs-search-status', {}, Docs.t('searchFailed')));
      var close = field.appendChild(make('button', 'docs-search-close', { type: 'button' }, Docs.t('close')));
      close.addEventListener('click', function () { dialog.close(); });
      dialog.addEventListener('close', function () { document.body.removeChild(dialog); });
      document.body.appendChild(dialog);
      dialog.showModal();
    }
  };

  /* For docs.search.js and docs.home.js */
  Docs.ROOT = ROOT;
  Docs.make = make;
  Docs.domAll = domAll;

  /* One that fails does not stop the rest */
  function start(name, root) {
    try { Docs[name].init(root); }
    catch (e) { if (global.console && global.console.warn) global.console.warn('Docs.' + name + ':', e); }
  }

  Docs.init = function (root) {
    ['Highlight', 'Tabs', 'Copy', 'CodeBars', 'InlineCode', 'Scrollers', 'Skip', 'TOC', 'Panels', 'Anchors', 'Pager', 'Links', 'Lang', 'Nav', 'Scroll', 'SearchButton']
      .forEach(function (name) { start(name, root); });
  };

  function ready(fn) {
    try {
      if (global._events) { global._events(document).ready(fn); return; }
    } catch (e) {}
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }

  ready(function () { Docs.init(document); });
})(typeof window !== 'undefined' ? window : this);
