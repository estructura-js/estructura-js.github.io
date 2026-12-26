/* shared/docs.js — JS shared exclusively by the documentation (abstract, reusable, extensible). */
(function (global) {
  'use strict';

  var Docs = global.Docs = global.Docs || {};

  function domAll(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  /* Abstract: interface strings by page language (<html lang>); unknown languages fall back to English */
  Docs.i18n = {
    en: {
      copy: 'Copy', copied: 'Copied', copyFailed: 'Not copied: the code is selected', backToTop: 'Back to top', sectionLink: 'Link to this section',
      skipToContent: 'Skip to content', onThisPage: 'On this page', previous: 'Previous', next: 'Next',
      otherExtensions: 'Other extensions'
    },
    es: {
      copy: 'Copiar', copied: 'Copiado', copyFailed: 'No se copió: el código queda seleccionado', backToTop: 'Volver arriba', sectionLink: 'Enlace a esta sección',
      skipToContent: 'Saltar al contenido', onThisPage: 'En esta página', previous: 'Anterior', next: 'Siguiente',
      otherExtensions: 'Otras extensiones'
    }
  };
  Docs.lang = function () {
    var lang = String(document.documentElement.getAttribute('lang') || '').toLowerCase().split('-')[0];
    return Docs.i18n[lang] ? lang : 'en';
  };
  Docs.t = function (key) {
    return Docs.i18n[Docs.lang()][key];
  };

  /* Abstract: collapsible toggle (preserves API: .collapsed-links, aria-controls, data-read-more/less, .collapsed/.entirely) */
  Docs.Toggle = {
    SELECTOR: '.collapsed-links',
    COLLAPSED_CLASS: 'collapsed',
    init: function (root) {
      domAll(this.SELECTOR, root).forEach(function (el) {
        if (el.__docsToggleBound) return;
        el.__docsToggleBound = true;
        el.addEventListener('click', function (ev) {
          ev.preventDefault();
          Docs.Toggle.toggle(el);
        });
      });
    },
    toggle: function (el) {
      var id = el.getAttribute('aria-controls');
      if (!id) return;
      var target = document.getElementById(id);
      if (!target) return;
      var isCollapsed = target.classList.contains(this.COLLAPSED_CLASS);
      if (isCollapsed) {
        target.classList.remove(this.COLLAPSED_CLASS);
        el.setAttribute('aria-expanded', 'true');
        el.textContent = el.dataset.readLess || el.textContent;
      } else {
        target.classList.add(this.COLLAPSED_CLASS);
        el.setAttribute('aria-expanded', 'false');
        el.textContent = el.dataset.readMore || el.textContent;
      }
    }
  };

  /* Abstract: copy snippet (preserves API: pre > code + button.copy; button text from Docs.i18n). Only the button
     copies. If the browser does not allow it, the button says so and the text is left selected, ready to be copied
     by hand (the message names no key: it is not the same one in every system, and a touch screen has none). */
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
    /* Copies the text and calls fn with true, or with false if it could not */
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
      /* Selecting the textarea took the focus from the button: without this, the next Tab starts from the top */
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

  /* Abstract: lists of alternatives (ul.separated with one .collapsed-links button + <pre> per option)
     turned into accessible tabs. Without JS, the original list keeps working. */
  Docs.Tabs = {
    SELECTOR: 'ul.separated',
    init: function (root) {
      domAll(this.SELECTOR, root).forEach(function (ul) {
        var items = domAll(':scope > li', ul);
        if (items.length < 2) return;
        var options = [];
        var valid = items.every(function (li) {
          var btn = li.querySelector(':scope > .collapsed-links');
          var pre = li.querySelector(':scope > pre');
          if (!btn || !pre || !pre.id) return false;
          options.push({ btn: btn, pre: pre });
          return true;
        });
        if (!valid) return;
        Docs.Tabs.build(ul, options);
      });
    },
    label: function (btn) {
      return String(btn.getAttribute('data-read-more') || btn.textContent).replace(/^\s*[+—–-]\s*/, '');
    },
    build: function (ul, options) {
      var wrap = document.createElement('div');
      wrap.className = 'docs-tabs';
      var list = document.createElement('div');
      list.className = 'docs-tablist';
      list.setAttribute('role', 'tablist');
      var prev = ul.previousElementSibling;
      if (prev && /^(B|STRONG)$/.test(prev.tagName)) list.setAttribute('aria-label', prev.textContent.replace(/[:\s]+$/, ''));
      wrap.appendChild(list);
      var selected = 0;
      options.forEach(function (o, i) { if (o.btn.getAttribute('aria-expanded') === 'true') selected = i; });
      var tabs = options.map(function (o, i) {
        var tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'docs-tab';
        tab.id = o.pre.id + '-tab';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-controls', o.pre.id + '-panel');
        tab.textContent = Docs.Tabs.label(o.btn);
        list.appendChild(tab);
        var panel = document.createElement('div');
        panel.className = 'docs-tabpanel';
        panel.id = o.pre.id + '-panel';
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', tab.id);
        o.pre.classList.remove('collapsed');
        panel.appendChild(o.pre);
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
      /* Keyboard: arrow keys, Home and End move through the tabs (ARIA automatic-activation pattern) */
      list.addEventListener('keydown', function (ev) {
        var current = tabs.map(function (t) { return t.tab; }).indexOf(document.activeElement);
        if (current === -1) return;
        var next = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: tabs.length - 1 }[ev.key];
        if (next === undefined) return;
        ev.preventDefault();
        select((next + tabs.length) % tabs.length, true);
      });
      select(selected, false);
      ul.parentNode.replaceChild(wrap, ul);
    }
  };

  /* Abstract: shared scroll state — top bar shadow, reading progress, "back to top" button,
     and the bar logo hidden while the large home-page logo is visible (a single listener, batched per frame) */
  Docs.Scroll = {
    init: function () {
      var bar = document.querySelector('header.site-bar');
      var doc = document.documentElement;
      var heroLogo = document.querySelector('.site-hero #logo');
      var progress = null, top = null;
      if (bar && !bar.querySelector('.docs-progress')) {
        progress = document.createElement('span');
        progress.className = 'docs-progress';
        progress.setAttribute('aria-hidden', 'true');
        bar.appendChild(progress);
      }
      if (!document.querySelector('.docs-top')) {
        top = document.createElement('a');
        top.className = 'docs-top';
        top.href = '#';
        top.setAttribute('data-e-routing-excluded', '');
        top.setAttribute('aria-label', Docs.t('backToTop'));
        top.title = Docs.t('backToTop');
        top.addEventListener('click', function (ev) {
          ev.preventDefault();
          /* Smooth or instant: decided by the CSS scroll-behavior of <html> (instant with reduced motion) */
          window.scrollTo({ top: 0 });
          var skip = document.querySelector('.site-brand');
          if (skip && skip.focus) skip.focus({ preventScroll: true });
        });
        document.body.appendChild(top);
      }
      var ticking = false;
      var update = function () {
        ticking = false;
        var y = window.pageYOffset || doc.scrollTop;
        var h = window.innerHeight || doc.clientHeight;
        var max = Math.max(1, doc.scrollHeight - h);
        if (bar) bar.classList.toggle('is-scrolled', y > 4);
        /* On the home page the large logo already identifies the site: the bar logo appears once the large one is under the bar */
        if (bar && heroLogo) bar.classList.toggle('is-hero', heroLogo.getBoundingClientRect().bottom > bar.offsetHeight);
        if (progress) progress.style.setProperty('--docs-progress', Math.min(1, Math.max(0, y / max)).toFixed(4));
        if (top) top.classList.toggle('is-visible', y > h * 1.2);
      };
      var onScroll = function () {
        if (ticking) return;
        ticking = true;
        (window.requestAnimationFrame || function (f) { window.setTimeout(f, 16); })(update);
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
      update();
    }
  };

  /* Abstract: on extension pages, the top bar marks "Extensions" as the current section */
  Docs.SiteCurrent = {
    init: function () {
      if (!document.querySelector('.docs-sidebar')) return;
      domAll('.site-links a[href$="#extensions"]').forEach(function (a) { a.setAttribute('aria-current', 'true'); });
    }
  };

  /* Abstract: deferred highlighting (loaded once, extensible) */
  Docs.Highlight = {
    CSS: 'https://cdn.jsdelivr.net/gh/highlightjs/cdn-release@11.11.1/build/styles/stackoverflow-dark.min.css',
    JS: 'https://cdn.jsdelivr.net/gh/highlightjs/cdn-release@11.11.1/build/highlight.min.js',
    /* Subresource Integrity of those exact files: update both hashes when the version changes
       (curl -s URL | openssl dgst -sha384 -binary | openssl base64 -A) */
    CSS_SRI: 'sha384-iL+x+BroCyHm/p2c6sMA9umXhdCWp2cKe4QUjPeMzHgwXAk+ZxHyIGP3NZTZensU',
    JS_SRI: 'sha384-RH2xi4eIQ/gjtbs9fUXM68sLSi99C7ZWBRX1vDrVv6GQXRibxXLbwO2NGZB74MbU',
    loaded: false,
    init: function () {
      if (this.loaded) return;
      this.loaded = true;
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = this.CSS;
      link.integrity = this.CSS_SRI;
      link.crossOrigin = 'anonymous';
      document.body.appendChild(link);
      var script = document.createElement('script');
      script.src = this.JS;
      script.integrity = this.JS_SRI;
      script.crossOrigin = 'anonymous';
      script.onload = function () {
        try { if (global.hljs) global.hljs.highlightAll(); } catch (e) {}
        /* Once the language has been detected, refine the code block labels */
        Docs.CodeBars.label();
      };
      document.body.appendChild(script);
    }
  };

  /* Abstract: top bar for each code block (language + the existing copy button) */
  Docs.CodeBars = {
    NAMES: { javascript: 'JavaScript', js: 'JavaScript', xml: 'HTML', html: 'HTML', css: 'CSS', json: 'JSON', bash: 'Shell', shell: 'Shell', sql: 'SQL', typescript: 'TypeScript' },
    init: function (root) {
      domAll('pre', root).forEach(function (pre) {
        if (pre.__docsBar) return;
        var code = pre.querySelector('code');
        if (!code) return;
        pre.__docsBar = true;
        var bar = document.createElement('div');
        bar.className = 'code-bar';
        var lang = document.createElement('span');
        lang.className = 'code-lang';
        bar.appendChild(lang);
        var btn = pre.querySelector('button.copy');
        if (btn) bar.appendChild(btn);
        pre.insertBefore(bar, pre.firstChild);
      });
      this.label();
    },
    /* Language detected by highlight.js (language-* class) or, if not available yet, a guess based on the content */
    label: function () {
      var names = this.NAMES;
      domAll('pre .code-lang').forEach(function (lang) {
        var code = lang.parentNode.parentNode.querySelector('code');
        if (!code) return;
        var match = /\blanguage-([\w-]+)/.exec(code.className);
        var key = match ? match[1].toLowerCase() : '';
        /* Auto-detection sometimes picks variants (php-template, arduino…): only known languages are shown */
        if (!names[key]) key = /^\s*</.test(code.textContent) ? 'html' : 'javascript';
        lang.textContent = names[key];
      });
    }
  };

  /* Abstract: "#" anchor next to each heading with an id (shown on hover or focus) */
  Docs.Anchors = {
    init: function () {
      domAll('main h2[id], main h3[id], main h4[id]').forEach(function (h) {
        if (h.querySelector('.docs-anchor')) return;
        var a = document.createElement('a');
        a.className = 'docs-anchor';
        a.href = '#' + h.id;
        /* Internal anchor: must not be intercepted by routing extensions */
        a.setAttribute('data-e-routing-excluded', '');
        a.setAttribute('aria-label', Docs.t('sectionLink'));
        a.textContent = '#';
        h.appendChild(a);
      });
    }
  };

  /* Abstract: "previous / next" links at the end, following the sidebar order */
  Docs.Pager = {
    init: function () {
      var main = document.querySelector('main');
      var links = domAll('.docs-sidebar a');
      if (!main || links.length < 2 || document.querySelector('.docs-pager')) return;
      var index = -1;
      links.forEach(function (a, i) { if (a.getAttribute('aria-current') === 'page') index = i; });
      if (index === -1) return;
      var nav = document.createElement('nav');
      nav.className = 'docs-pager';
      nav.setAttribute('aria-label', Docs.t('otherExtensions'));
      function item(link, label, cls) {
        var a = document.createElement('a');
        a.className = 'docs-pager-link ' + cls;
        a.href = link.getAttribute('href');
        a.setAttribute('data-e-routing-excluded', '');
        var small = document.createElement('span');
        small.className = 'docs-pager-label';
        small.textContent = label;
        var name = document.createElement('span');
        name.className = 'docs-pager-name';
        name.textContent = link.textContent;
        a.appendChild(small);
        a.appendChild(name);
        return a;
      }
      if (index > 0) nav.appendChild(item(links[index - 1], Docs.t('previous'), 'docs-pager-prev'));
      if (index < links.length - 1) nav.appendChild(item(links[index + 1], Docs.t('next'), 'docs-pager-next'));
      main.appendChild(nav);
    }
  };

  /* Abstract: makes the site navigation's relative paths absolute, so they keep working
     if the page changes its URL through the History API (e.g., the Routing demo) */
  Docs.Links = {
    init: function () {
      domAll('.site-bar a[href], .docs-sidebar a[href], .docs-pager a[href], .docs-footer a[href]').forEach(function (a) {
        if (a.getAttribute('href').charAt(0) !== '#') a.setAttribute('href', a.href);
      });
    }
  };

  /* Abstract: the language switcher keeps the current in-page anchor (both versions share the same ids) */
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

  function slugify(text) {
    var s = String(text || '').toLowerCase();
    if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'section';
  }

  /* Abstract: skip link (a11y, without changing any text) */
  Docs.Skip = {
    init: function () {
      if (document.querySelector('.docs-skip')) return;
      var main = document.querySelector('main');
      if (!main) return;
      if (!main.id) main.id = 'main_content';
      var a = document.createElement('a');
      a.className = 'docs-skip';
      a.href = '#' + main.id;
      /* Internal anchor: must not be intercepted by routing extensions */
      a.setAttribute('data-e-routing-excluded', '');
      a.textContent = Docs.t('skipToContent');
      document.body.insertBefore(a, document.body.firstChild);
    }
  };

  /* Abstract: hierarchical TOC generated from h2/h3/h4 (does not add or remove documentation text) */
  Docs.TOC = {
    SELECTOR: 'main.docs-main, main',
    LEVELS: { H2: 2, H3: 3, H4: 4 },
    init: function () {
      var main = document.querySelector(this.SELECTOR);
      if (!main || document.querySelector('.docs-toc')) return;

      var used = {};
      var items = [];
      Array.prototype.forEach.call(main.querySelectorAll('h2[id], h3, h4'), function (h) {
        var level = Docs.TOC.LEVELS[h.tagName];
        if (!level) return;
        var text = (h.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text) return;
        if (!h.id) {
          var base = slugify(text), id = base, n = 2;
          while (document.getElementById(id) || used[id]) { id = base + '-' + (n++); }
          h.id = id;
        }
        used[h.id] = true;
        items.push({ id: h.id, text: text, level: level });
      });
      if (items.length < 2) return;

      var tree = { level: 1, children: [] };
      var stack = [tree];
      items.forEach(function (it) {
        while (stack.length > 1 && stack[stack.length - 1].level >= it.level) stack.pop();
        var node = { id: it.id, text: it.text, level: it.level, children: [] };
        stack[stack.length - 1].children.push(node);
        stack.push(node);
      });

      var toc = document.createElement('details');
      toc.className = 'docs-toc';
      var summary = document.createElement('summary');
      summary.className = 'docs-toc-title';
      summary.textContent = Docs.t('onThisPage');
      toc.appendChild(summary);
      toc.appendChild(this.render(tree.children));

      /* Desktop: open sidebar. Mobile/tablet: collapsible block */
      var mq = window.matchMedia ? window.matchMedia('(min-width: 1280px)') : null;
      var sync = function () { toc.open = mq ? mq.matches : true; };
      sync();
      if (mq) {
        if (mq.addEventListener) mq.addEventListener('change', sync);
        else if (mq.addListener) mq.addListener(sync);
      }
      /* Mobile/tablet: when a section is chosen, the TOC collapses without animation before the jump,
         so the scroll lands on the right heading */
      toc.addEventListener('click', function (ev) {
        if (!mq || mq.matches) return;
        var node = ev.target;
        if (!node || !node.closest || !node.closest('a[href^="#"]')) return;
        toc.classList.add('is-instant');
        toc.open = false;
        window.setTimeout(function () { toc.classList.remove('is-instant'); }, 50);
      });

      var body = document.createElement('div');
      body.className = 'docs-body';
      main.parentNode.insertBefore(body, main);
      /* Three columns: extensions navigation (if present), content, and the page TOC */
      var sidebar = document.querySelector('.docs-sidebar');
      if (sidebar) { body.appendChild(sidebar); body.className += ' has-sidebar'; }
      body.appendChild(main);
      body.appendChild(toc);
    },
    render: function (nodes) {
      var ol = document.createElement('ol');
      nodes.forEach(function (node) {
        var li = document.createElement('li');
        li.setAttribute('data-level', node.level);
        var a = document.createElement('a');
        a.href = '#' + node.id;
        /* Internal anchor: must not be intercepted by routing extensions */
        a.setAttribute('data-e-routing-excluded', '');
        a.textContent = node.text;
        li.appendChild(a);
        if (node.children.length) li.appendChild(Docs.TOC.render(node.children));
        ol.appendChild(li);
      });
      return ol;
    }
  };

  /* Abstract: single scrollspy for the existing nav + TOC (aria-current only, without changing text) */
  Docs.Nav = {
    init: function () {
      var links = document.querySelectorAll('nav a[href^="#"], .docs-toc a[href^="#"]');
      if (!links.length) return;
      this.links = Array.prototype.slice.call(links);
      var seen = {};
      var ids = [];
      this.links.forEach(function (a) {
        var id = a.getAttribute('href').slice(1);
        if (!id || seen[id] || !document.getElementById(id)) return;
        seen[id] = true;
        ids.push(id);
      });
      if (!ids.length) return;
      /* Document order: lets us pick "the last heading that crossed the line" */
      ids.sort(function (a, b) {
        var ea = document.getElementById(a), eb = document.getElementById(b);
        return (ea.compareDocumentPosition(eb) & 4) ? -1 : 1;
      });
      this.ids = ids;
      this.bind();
      this.update();
    },
    setCurrent: function (id) {
      if (!id) return;
      this.current = id;
      var inToc = null;
      this.links.forEach(function (a) {
        if (a.getAttribute('href').slice(1) === id) {
          a.setAttribute('aria-current', 'true');
          if (!inToc && a.closest && a.closest('.docs-toc')) inToc = a;
        }
        else a.removeAttribute('aria-current');
      });
      if (inToc) this.reveal(inToc);
    },
    /* Wide desktop: the TOC column scrolls on its own, so the current section is kept in view inside it.
       Only the column moves, never the page */
    reveal: function (a) {
      var box = a.closest('.docs-toc');
      if (!box || box.scrollHeight <= box.clientHeight + 1) return;
      var br = box.getBoundingClientRect(), ar = a.getBoundingClientRect();
      var margin = br.height * 0.2;
      if (ar.top < br.top + margin) box.scrollTop += ar.top - br.top - margin;
      else if (ar.bottom > br.bottom - margin) box.scrollTop += ar.bottom - br.bottom + margin;
    },
    update: function () {
      var ids = this.ids;
      if (!ids || !ids.length) return;
      var line = (window.innerHeight || document.documentElement.clientHeight) * 0.25;
      var current = ids[0];
      for (var i = 0; i < ids.length; i++) {
        var el = document.getElementById(ids[i]);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= line) current = ids[i];
        else break;
      }
      /* At the end of the document, the last anchor always stays active */
      var doc = document.documentElement;
      if ((window.innerHeight + (window.pageYOffset || doc.scrollTop)) >= (doc.scrollHeight - 2)) {
        current = ids[ids.length - 1];
      }
      if (current !== this.current) this.setCurrent(current);
    },
    bind: function () {
      var self = this;
      var ticking = false;
      var settleTimer = null;
      var onScroll = function () {
        /* After a click, the anchor stays active; the first real scroll resumes the spy */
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
        var run = function () { ticking = false; self.update(); };
        if (window.requestAnimationFrame) window.requestAnimationFrame(run);
        else window.setTimeout(run, 66);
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
      /* Click on an anchor: immediate state that persists until the next scroll */
      document.addEventListener('click', function (ev) {
        var node = ev.target;
        while (node && node.nodeType === 1 && node.tagName !== 'A') node = node.parentNode;
        if (!node || node.tagName !== 'A') return;
        var href = node.getAttribute('href') || '';
        if (href.charAt(0) !== '#' || href.length < 2) return;
        var id = href.slice(1);
        if (!self.ids || self.ids.indexOf(id) === -1) return;
        self.locked = true;
        self.setCurrent(id);
      });
    }
  };

  /* Abstract: in the scrollable navigation bar (mobile), scrolls the current page into view */
  Docs.NavCurrent = {
    init: function () {
      var current = document.querySelector('.docs-nav a[aria-current="page"]');
      if (!current) return;
      var list = current.closest ? current.closest('ul') : null;
      if (!list || list.scrollWidth <= list.clientWidth) return;
      var cr = current.getBoundingClientRect(), lr = list.getBoundingClientRect();
      list.scrollLeft += (cr.left + cr.width / 2) - (lr.left + list.clientLeft + list.clientWidth / 2);
    }
  };

  /* Each part starts on its own: one that fails (an old browser, a missing element) does not stop the rest */
  function start(name, fn) {
    try { fn(); }
    catch (e) { if (global.console && global.console.warn) global.console.warn('Docs.' + name + ':', e); }
  }

  Docs.init = function (root) {
    start('Highlight', function () { Docs.Highlight.init(); });
    start('Tabs', function () { Docs.Tabs.init(root); });
    start('Toggle', function () { Docs.Toggle.init(root); });
    start('Copy', function () { Docs.Copy.init(root); });
    start('CodeBars', function () { Docs.CodeBars.init(root); });
    start('Skip', function () { Docs.Skip.init(); });
    start('TOC', function () { Docs.TOC.init(); });
    start('Anchors', function () { Docs.Anchors.init(); });
    start('Pager', function () { Docs.Pager.init(); });
    start('Links', function () { Docs.Links.init(); });
    start('Lang', function () { Docs.Lang.init(); });
    start('SiteCurrent', function () { Docs.SiteCurrent.init(); });
    start('Nav', function () { Docs.Nav.init(); });
    start('NavCurrent', function () { Docs.NavCurrent.init(); });
    start('Scroll', function () { Docs.Scroll.init(); });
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
