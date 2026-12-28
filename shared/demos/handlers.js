// Live demo of the page of Handlers, in both languages
(function () {
  'use strict';

  var es = /^es\b/i.test(document.documentElement.lang);

  console.log('Estructura Handlers ready.');

  _handlers({
    middleware: function (event, data, next) {
      console.log('Middleware context:', this);
      console.log('Middleware data:', data);

      if (!data.counter || data.counter < 0) {
        data.counter = 0;
        data.text = this.liveElement.textContent;
      }

      var counter = data.counter++;
      data[counter] = (new Date).getTime();
      this.liveElement.textContent = data.text + (es ? ', añadido: ' : ', added: ') + data[counter];

      return next(data);
    }
  },
  {
    'middlewares-test': ['middleware', 'middleware', 'middleware']
  }).start();
}());
