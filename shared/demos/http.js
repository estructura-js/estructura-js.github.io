// Live demo of the documentation page of HTTP, in both languages (see extensions/http/index.html).
// The page loads it with "defer", so its content is already there.
(function () {
  'use strict';

  var es = /^es\b/i.test(document.documentElement.lang);

  // The same file is used by both pages: only the path to it changes
  var url = es ? '../../../extensions/http/test/req' : './test/req';
  var output = document.getElementById('test');

  console.log('Estructura HTTP Ready.');

  var req = _http({
    url: url,
    onSuccess: function (r) {
      console.info('Request test response:', r);
      output.textContent = (es ? 'Respuesta de ' : 'Response from ') + url + ': ' + r.slice(0, 24);
    },
    onError: function (err) {
      console.warn('Request test error:', err);
      output.textContent = (es ? 'No se pudo completar la petición (' : 'The request could not be completed (') + err.type + ').';
    }
  });

  console.log('Test:', req);
}());
