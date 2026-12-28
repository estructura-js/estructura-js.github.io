// Live demo of the page of Events, in both languages
(function () {
  'use strict';

  console.log('Estructura Events ready.');

  _events(document.body).on('click', function (event) {
    var output = ': ' + (event.target ? event.target.nodeName : event);
    console.info('Click test' + output);
    document.getElementById('test_output').textContent = output;
  }, { capture: true });

  _events(document.body).on('click.customEvent', function (event) {
    console.log('Custom event.');
  });

  _events(document.body).on('.customEvent');
}());
