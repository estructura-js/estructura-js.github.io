// Live demo of the page of Components, in both languages
(function () {
  'use strict';

  console.log('Estructura Components Ready.');

  _components({ origin: './components-origin/' });

  var reference = _components(document.getElementById('test')).ref();
  console.info('Component reference:', reference);
}());
