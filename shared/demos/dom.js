// Live demo of the documentation page of DOM, in both languages (see extensions/dom/index.html).
// The page loads it with "defer", after shared/docs.js: it waits for the page to be ready, as Docs.init() does, so
// the links that Docs.init() adds (index, section anchors, pager) are already there when it iterates over the links.
_events(document).ready(function () {
  'use strict';

  console.log('Estructura DOM ready.');

  console.log('Iterate some DOM elements:');
  _dom('>a').each(function (a, b) {
    console.log(b, a.textContent, a);
  });

  var domElements = _dom('>a');
  console.log('Getting & setting some style properties:');

  domElements.set('style.textDecoration', 'none');
  domElements.style('text-decoration', 'underline');
  domElements.data('data-cookie', 'something');

  console.log(domElements.get('style.text-decoration'));
  console.log(domElements.data('cookie'));
  console.log(domElements.style('color'));

  // An empty value removes the property: the links have the style of the page again
  domElements.style('text-decoration', '');

  var test_events = 'click, dblclick, contextmenu';
  console.log('Estructura Events, DOM test events set:', test_events);
  _events(document.body).on(test_events, function (event) {
    if (event.target) {
      var output_1 = _dom(event.target).style('color');
      var output_2 = _dom(event.target).style('background-color');

      var output = _dom(document.getElementById('test'));
      var output_node = document.getElementById('test_node');

      console.info('DOM test event:');
      console.info(event.type, event.target.nodeName, 'color:', output_1[0]);
      console.info(event.type, event.target.nodeName, 'background-color:', output_2[0]);
      output.style('color', output_1[0]);
      output.style('background-color', output_2[0]);
      output_node.textContent = ' ' + event.type + ': ' + event.target.nodeName;
    }
  }, { capture: true });
});
