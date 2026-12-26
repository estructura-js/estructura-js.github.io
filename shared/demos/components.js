// Live demo of the documentation page of Components, in both languages (see extensions/components/index.html).
// The page loads it with "defer", so its content is already there.
(function () {
  'use strict';

  console.log('Estructura Components Ready.');

  _components({ origin: './components-origin/' });

  var reference = _components(document.getElementById('test')).ref();
  console.info('Component reference:', reference);
}());
