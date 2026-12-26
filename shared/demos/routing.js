// Live demo of the documentation page of Routing, in both languages (see extensions/routing/index.html).
// The page loads it with "defer", so its content is already there.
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
