// Live demo of the page of Routing, in both languages
(function () {
  'use strict';

  console.log('Estructura Routing ready.');

  var test_node = document.getElementById('test_node');

  _routing(function (ctx, next) {
    console.info('Routing test:', ctx.path);
    test_node.textContent = ctx.path;
  });

  _routing('/test/:id', function (ctx, next) {
    console.info('Routing test param:', ctx.params.id);
    test_node.textContent = '/test/id: ' + ctx.params.id;
  });

  _routing.base(window.location.pathname);
  _routing.start({
    click: true,
    popstate: true,
    dispatch: true
  });

  var test_link = document.getElementById('test_link');
  test_link.addEventListener('click', function (e) {
    test_link.href = './test/' + Math.round(Math.random() * 9999);
  });
}());
