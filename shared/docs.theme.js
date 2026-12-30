/* shared/docs.theme.js — the theme: light, dark, or the one of the system ("auto"). It is loaded in the <head> and without
   "defer", so that the first paint already has it. Where there is a search, it adds its selector on the left */
(function () {
  'use strict';

  var KEY = 'estructura-theme';
  var root = document.documentElement;
  var T = /^es/.test(root.lang) ?
    { theme: 'Tema', light: 'Claro', dark: 'Oscuro', auto: 'Automático (el del sistema)' } :
    { theme: 'Theme', light: 'Light', dark: 'Dark', auto: 'Automatic (the one of the system)' };
  /* Lines, in a square of 16 */
  var ICONS = {
    light: 'M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1.1 1.1M11.9 11.9 13 13M13 3l-1.1 1.1M4.1 11.9 3 13',
    dark: 'M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1z',
    auto: 'M2.5 3h11a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM5.5 14h5M8 11.5V14'
  };
  var NAMES = Object.keys(ICONS);
  var system = window.matchMedia('(prefers-color-scheme: dark)');
  /* The color of the bars of a phone: the page has one for each theme of the system, in this order */
  var metas = [].slice.call(document.querySelectorAll('meta[name="theme-color"]'));
  var colors = metas.map(function (meta) { return meta.content; });
  var choice = 'auto', inputs = [];

  /* If the browser blocks the storage, the choice lasts until the page is closed */
  function read() {
    try {
      var stored = localStorage.getItem(KEY);
      choice = NAMES.indexOf(stored) === -1 ? 'auto' : stored;
    } catch (e) {}
  }

  function apply() {
    var isDark = choice === 'auto' ? system.matches : choice === 'dark';
    root.setAttribute('data-theme', isDark ? 'dark' : 'light');
    metas.forEach(function (meta) { meta.content = colors[isDark ? 1 : 0]; });
    inputs.forEach(function (input) { input.checked = input.value === choice; });
  }

  /* Every color at once: the ones with a transition would arrive later than the rest */
  function change() {
    root.classList.add('is-switching');
    apply();
    root.getBoundingClientRect(); /* The browser takes the new colors now, without transitions */
    root.classList.remove('is-switching');
  }

  function build(search) {
    var box = document.createElement('fieldset');
    box.className = 'site-theme';
    box.innerHTML = '<legend class="docs-hidden">' + T.theme + '</legend>' + NAMES.map(function (name) {
      return '<label><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="' + ICONS[name] + '"/></svg>' +
        '<input type="radio" name="site_theme" value="' + name + '" title="' + T[name] + '" aria-label="' + T[name] + '"></label>';
    }).join('');
    inputs = [].slice.call(box.querySelectorAll('input'));
    box.addEventListener('change', function (ev) {
      choice = ev.target.value;
      change();
      try { localStorage.setItem(KEY, choice); } catch (e) {}
    });
    search.parentNode.insertBefore(box, search);
    apply();
  }

  read();
  apply();

  /* As soon as the search is in the page, and before it is painted */
  var observer = new MutationObserver(function () {
    var search = document.querySelector('.site-search');
    if (search) build(search);
    if (search || document.readyState !== 'loading') observer.disconnect();
  });
  observer.observe(root, { childList: true, subtree: true });

  /* The theme can also change in another tab, in a later page before coming back to this one, and in the system */
  function update() { read(); change(); }
  window.addEventListener('storage', update);
  window.addEventListener('pageshow', function (ev) { if (ev.persisted) update(); });
  system.addEventListener('change', change);
})();
