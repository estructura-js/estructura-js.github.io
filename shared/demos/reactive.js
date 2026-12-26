// Live demo of the documentation page of Reactive, in both languages (see extensions/reactive/index.html).
// The page loads it with "defer", so its content is already there.
(function () {
  'use strict';

  console.log('Estructura Reactive ready.');
  // Root scoped to the demo so the template does not capture other text on the page
  var _reactiveDocument = _reactive(document.querySelector('.docs-demo'), {
    variables_prefix: '__',
    variables_postfix: '__'
  });
  var _reactiveDocumentState = _reactiveDocument.state();

  function updateTime() {
    var localTime = (new Date).toLocaleTimeString();
    console.info('Reactive test update:', localTime);
    _reactiveDocumentState.date = localTime;
  }

  setInterval(updateTime, 1000);
  updateTime();
}());
