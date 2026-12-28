/* shared/docs.search.js — the search of the documentation. docs.js loads it the first time it is opened.
   There is no index to maintain: it is built in the browser from the pages of the language that is being read. Each
   section and each row of the reference (an option, a method, a message) is a result with its own address. */
(function (global) {
  'use strict';

  var Docs = global.Docs, make = Docs.make;
  var LANG = Docs.lang();
  var ROOT = Docs.ROOT + (LANG === 'es' ? 'es/' : '');
  var PAGES = ['guide/', 'extensions/dom/', 'extensions/events/', 'extensions/reactive/', 'extensions/components/', 'extensions/handlers/',
    'extensions/routing/', 'extensions/http/', 'extensions/sqlite.frontend/', ''];
  var LIMIT = 30;
  var T = {
    en: {
      label: 'Search the documentation', placeholder: 'A method, an option, or a console message', close: 'Close', loading: 'Loading…', home: 'Home',
      none: 'Nothing found. Try with one word.', failed: 'The documentation could not be loaded. Check the connection and open the search again.',
      partial: 'Some pages could not be loaded, so results may be missing. Check the connection and open the search again.',
      count: function (n, total) { return total > n ? 'The first ' + n + ' of ' + total + ' results' : n === 1 ? '1 result' : n + ' results'; }
    },
    es: {
      label: 'Buscar en la documentación', placeholder: 'Un método, una opción o un mensaje de la consola', close: 'Cerrar', loading: 'Cargando…', home: 'Inicio',
      none: 'No se encontró nada. Pruebe con una sola palabra.', failed: 'No se pudo cargar la documentación. Revise la conexión y abra otra vez el buscador.',
      partial: 'No se pudieron cargar algunas páginas, así que pueden faltar resultados. Revise la conexión y abra otra vez el buscador.',
      count: function (n, total) { return total > n ? 'Los ' + n + ' primeros de ' + total + ' resultados' : n === 1 ? '1 resultado' : n + ' resultados'; }
    }
  }[LANG];

  /* Without uppercase or accents, and with the same length, so a position is the same in both texts */
  function fold(text) {
    return text.replace(/[\u00C0-\u024F]/g, function (c) { return c.normalize('NFD').charAt(0); }).toLowerCase();
  }
  function clean(text) { return text.replace(/\s+/g, ' ').trim(); }

  /* ---------- Index ---------- */
  function entry(page, url, title, where, text, isCode) {
    return { url: url, title: title, where: where, text: text, isCode: isCode, isPage: title === page, foldTitle: fold(title), foldWhere: fold(where), foldText: fold(text) };
  }

  /* Text of an element without the rows that have an entry of their own, nor the buttons */
  function textOf(el) {
    var copy = el.cloneNode(true);
    Docs.domAll('li[id], button', copy).forEach(function (inner) { inner.parentNode.removeChild(inner); });
    return clean(copy.textContent);
  }

  function read(html, path) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var main = doc.querySelector('main'), url = ROOT + path;
    var page = path ? clean(main.querySelector('h1').textContent) : T.home;
    var lead = main.querySelector('.docs-lead, .home-lead');
    var list = [entry(page, url, page, '', lead ? clean(lead.textContent) : '', false)];
    var section = '';
    Docs.domAll('h2[id], h3[id], .docs-api > li[id]', main).forEach(function (el) {
      var text = [];
      if (el.tagName === 'LI') {
        var term = el.querySelector('.docs-term');
        for (var part = term.nextElementSibling; part; part = part.nextElementSibling) text.push(textOf(part));
        list.push(entry(page, url + '#' + el.id, clean(Array.prototype.filter.call(term.childNodes, function (node) {
          return !node.classList || !/docs-(type|need)/.test(node.className);
        }).map(function (node) { return node.textContent; }).join('')), page + (section ? ' › ' + section : ''), text.join(' '), !term.querySelector('b')));
        return;
      }
      var title = clean(el.textContent).replace(/^\d+\. /, '');
      for (var next = el.nextElementSibling; next && !/^H[23]$/.test(next.tagName); next = next.nextElementSibling) text.push(textOf(next));
      var code = el.querySelector('code');
      list.push(entry(page, url + '#' + el.id, title, page + (el.tagName === 'H3' && section ? ' › ' + section : ''), text.join(' '), !!code && clean(code.textContent) === title));
      if (el.tagName === 'H2') section = title;
    });
    return list;
  }

  /* The entries of every page. Those of a page that could not be loaded are missing: it is tried again the next time that
     the search is opened */
  var pages = {};
  function load() {
    return Promise.all(PAGES.map(function (path) {
      if (!pages[path]) {
        pages[path] = fetch(ROOT + path).then(function (response) {
          if (!response.ok) throw new Error(path + ': ' + response.status);
          return response.text();
        }).then(function (html) { return read(html, path); }).catch(function () { delete pages[path]; });
      }
      return pages[path];
    })).then(function (lists) {
      var loaded = lists.filter(Boolean);
      return { entries: Array.prototype.concat.apply([], loaded), isPartial: loaded.length < lists.length };
    });
  }

  /* ---------- Ranking ---------- */
  /* Points of a word in a text: the whole text, the start of one of its words, or anywhere */
  function points(text, word, whole, start, anywhere) {
    if (text === word) return whole;
    for (var at = text.indexOf(word), found = 0; at !== -1; at = text.indexOf(word, at + 1)) {
      if (!at || !/[a-z0-9]/.test(text.charAt(at - 1))) return start;
      found = anywhere;
    }
    return found;
  }

  /* A console message has names of the program, which are in no page: they are all the same one, as in the titles of the
     messages. The browser writes the type of its own errors before them */
  function plain(message) {
    return message.replace(/^(uncaught )?(\w*error: )?/, '').replace(/"[^"]*"/g, '"x"').replace(/^[\w$.]+\(.*?\)\.[\w$]+(?= is not a function)/, '_e(…).x');
  }

  /* Characters that a console message and the title of its row have in common from the start (a row may have several
     messages, with " / " between them) */
  function sameStart(it, message) {
    return Math.max.apply(null, it.foldTitle.split(' / ').map(function (title) {
      var i = 0;
      title = plain(title);
      while (i < title.length && title.charAt(i) === message.charAt(i)) i++;
      return i;
    }));
  }

  function find(entries, query) {
    /* A message copied from the console starts with the name of the instance */
    var phrase = fold(clean(query)).replace(/^estructura \([^)]*\): */, '');
    var words = phrase.split(' ').map(function (word) { return word.replace(/^["“«¿¡]+|["”»,;:?!…]+$/g, ''); }).filter(Boolean);
    var found = rank(entries, phrase, words);
    if (!found.length && words.length > 2) {
      var message = plain(phrase);
      found = entries.map(function (it) { return { it: it, score: sameStart(it, message) }; })
        .filter(function (s) { return s.score >= 8; }).sort(function (a, b) { return b.score - a.score; });
      if (found.length) words = [];
    }
    found = found.map(function (s) { return s.it; });
    /* Few results: also those with other endings of the same words ("instalar" finds "Instalación") */
    if (found.length < 3 && words.some(function (word) { return word.length > 5; })) {
      words = words.map(function (word) { return word.length > 5 ? word.slice(0, -2) : word; });
      rank(entries, words.join(' '), words).forEach(function (s) { if (found.indexOf(s.it) === -1) found.push(s.it); });
    }
    return { words: words, list: found.slice(0, LIMIT), total: found.length };
  }

  /* The entries that have all the words, the best first */
  function rank(entries, phrase, words) {
    return entries.map(function (it, order) {
      var score = 0, all = words.every(function (word) {
        var best = points(it.foldTitle, word, 100, 60, 35) + points(it.foldWhere, word, 20, 15, 5) + points(it.foldText, word, 8, 8, 3);
        score += best;
        return best;
      });
      if (!all) return { score: 0 };
      if (words.length > 1 && it.foldTitle.indexOf(phrase) !== -1) score += 80;
      else if (words.length > 1 && it.foldText.indexOf(phrase) !== -1) score += 25;
      if (it.isPage && it.foldTitle.indexOf(words[0]) !== -1) score += 15;
      return { it: it, score: score, order: order };
    }).filter(function (s) { return s.score; }).sort(function (a, b) { return b.score - a.score || a.order - b.order; });
  }

  /* ---------- Results ---------- */
  /* Text with the words of the query marked */
  function marked(el, text, folded, words) {
    var ranges = [];
    words.forEach(function (word) {
      for (var at = folded.indexOf(word); at !== -1; at = folded.indexOf(word, at + word.length)) ranges.push([at, at + word.length]);
    });
    ranges.sort(function (a, b) { return a[0] - b[0]; });
    var last = 0;
    ranges.forEach(function (range) {
      if (range[0] < last) return;
      el.appendChild(document.createTextNode(text.slice(last, range[0])));
      el.appendChild(make('mark', '', {}, text.slice(range[0], range[1])));
      last = range[1];
    });
    el.appendChild(document.createTextNode(text.slice(last)));
    return el;
  }

  /* The part of the text where the first word found is */
  function excerpt(it, words) {
    var at = words.map(function (word) { return it.foldText.indexOf(word); }).filter(function (i) { return i !== -1; }).sort(function (a, b) { return a - b; })[0] || 0;
    var from = at > 60 ? it.text.indexOf(' ', at - 40) + 1 : 0;
    var text = it.text.slice(from, from + 160);
    return marked(make('span', 'docs-search-text'), (from ? '… ' : '') + text, fold((from ? '… ' : '') + text), words);
  }

  Docs.Search = {
    open: function () {
      var self = this;
      if (!this.dialog) this.build();
      if (!this.dialog.open) this.dialog.showModal();
      this.input.focus();
      this.input.select();
      if (!this.entries) this.say(T.loading);
      load().then(function (loaded) {
        if (!loaded.entries.length) { self.say(T.failed); return; }
        self.entries = loaded.entries;
        self.isPartial = loaded.isPartial;
        self.update();
      });
    },
    build: function () {
      var self = this;
      var dialog = this.dialog = make('dialog', 'docs-search', { 'aria-label': T.label });
      var field = make('div', 'docs-search-field');
      var icon = document.querySelector('.site-search svg');
      if (icon) field.appendChild(icon.cloneNode(true));
      this.input = make('input', '', {
        type: 'search', role: 'combobox', 'aria-label': T.label, placeholder: T.placeholder, 'aria-expanded': 'false', 'aria-controls': 'docs_search_list',
        'aria-autocomplete': 'list', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'go'
      });
      field.appendChild(this.input);
      var close = field.appendChild(make('button', 'docs-search-close', { type: 'button', 'aria-label': 'Esc, ' + T.close }, 'Esc'));
      this.status = make('p', 'docs-search-status', { role: 'status' });
      /* The focus stays in the field: without tabindex, a list that scrolls takes it */
      this.list = make('ul', '', { id: 'docs_search_list', role: 'listbox', 'aria-label': T.label, tabindex: '-1' });
      dialog.appendChild(field);
      dialog.appendChild(this.status);
      dialog.appendChild(this.list);
      document.body.appendChild(dialog);

      close.addEventListener('click', function () { dialog.close(); });
      this.input.addEventListener('input', function () { self.update(); });
      /* Outside the box (the backdrop belongs to the dialog), but not at the end of a selection that began in the field */
      var outside = false;
      dialog.addEventListener('mousedown', function (ev) { outside = ev.target === dialog; });
      dialog.addEventListener('click', function (ev) {
        /* A result may be in this same page */
        if ((ev.target === dialog && outside) || (ev.target.closest('a') && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey)) dialog.close();
      });
      dialog.addEventListener('keydown', function (ev) {
        var step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
        /* A search field uses the first Escape to clear its text */
        if (ev.key === 'Escape') {
          ev.preventDefault();
          dialog.close();
        }
        else if (step && self.links.length) {
          ev.preventDefault();
          self.choose((self.chosen + step + self.links.length) % self.links.length, true);
        }
        else if (ev.key === 'Enter' && ev.target === self.input && self.links[self.chosen]) {
          ev.preventDefault();
          self.links[self.chosen].click();
        }
      });
      this.links = [];
    },
    /* With results on screen, their number is only for screen readers */
    say: function (text) {
      this.status.textContent = this.isPartial ? text.replace(/\.?$/, '. ') + T.partial : text;
      this.status.classList.toggle('docs-hidden', !!this.links.length && !this.isPartial);
    },
    choose: function (i, reveal) {
      this.chosen = i;
      this.links.forEach(function (a, n) { a.setAttribute('aria-selected', n === i ? 'true' : 'false'); });
      if (!this.links[i]) { this.input.removeAttribute('aria-activedescendant'); return; }
      this.input.setAttribute('aria-activedescendant', this.links[i].id);
      if (reveal) this.links[i].scrollIntoView({ block: 'nearest' });
    },
    update: function () {
      if (!this.entries) return;
      var self = this, query = clean(this.input.value);
      /* Before writing anything, the pages: it is also the quickest way to go from one to another */
      var found = query ? find(this.entries, query) : { words: [], list: this.entries.filter(function (it) { return it.isPage; }), total: 0 };
      this.list.textContent = '';
      this.links = found.list.map(function (it, i) {
        var a = make('a', '', { id: 'docs_search_' + i, role: 'option', href: it.url, tabindex: '-1', 'data-e-routing-excluded': '' });
        if (it.where) a.appendChild(make('span', 'docs-search-where', {}, it.where));
        a.appendChild(marked(make('span', 'docs-search-what' + (it.isCode ? ' is-code' : '')), it.title, it.foldTitle, found.words));
        if (it.text) a.appendChild(excerpt(it, found.words));
        a.addEventListener('mousemove', function () { if (self.chosen !== i) self.choose(i); });
        self.list.appendChild(make('li', '', { role: 'presentation' })).appendChild(a);
        return a;
      });
      this.list.scrollTop = 0;
      this.input.setAttribute('aria-expanded', this.links.length ? 'true' : 'false');
      this.choose(0);
      this.say(this.links.length ? T.count(this.links.length, found.total) : T.none);
    }
  };
})(window);
