// Live demo of the documentation page of Events, in both languages (see extensions/events/index.html).
// The page loads it with "defer", so its content is already there.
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
