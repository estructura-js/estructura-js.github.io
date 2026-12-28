(function () {
  'use strict';

  function each(selector, fn) { Array.prototype.forEach.call(document.querySelectorAll(selector), fn); }

  _handlers('commons', {
    // The view of a section is its "data-pvsp-view": the settings have their own, and the others share the workspace
    selectSection: function (event) {
      var
        section = this.liveElement,
        name = section.textContent.trim(),
        view = section.getAttribute('data-pvsp-section') === 'settings' ? 'settings' : 'workspace';

      event.preventDefault();

      each('[data-pvsp-section]', function (link) {
        if (link === section) { link.setAttribute('aria-current', 'page'); }
        else { link.removeAttribute('aria-current'); }
      });
      each('[data-pvsp-view]', function (element) {
        element.setAttribute('data-hidden', element.getAttribute('data-pvsp-view') === view ? 'no' : '');
      });

      document.getElementById('app-content-title').textContent = name;
      document.getElementById('app-search').placeholder = (/^es\b/i.test(document.documentElement.lang) ? 'Buscar en ' : 'Search ') + name.toLowerCase();
    }
  }).start();

  // In a narrow window, the panels start closed
  if (window.innerWidth <= 760) {
    each('.app-accordion-content', function (panel) { panel.setAttribute('data-hidden', ''); });
    each('.app-accordion-toggle', function (button) { button.setAttribute('aria-expanded', 'false'); });
  }
}());
