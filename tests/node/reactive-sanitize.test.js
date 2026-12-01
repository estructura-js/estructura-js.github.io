'use strict';
// Reactive extension: URL sanitizer (_reactive.sanitize), which must apply the same rules as the DOM one
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, quiet, element } = require('./_load.js');

const { reactive: _reactive } = load('reactive');
const SVG = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>';
const sanitize = (value, name, el) => _reactive.sanitize(value, { type: 'attribute', name: name, element: el, variable: 'v' });

test('H-03.1: no data: URL in elements that load a document', () => {
  quiet(() => {
    for (const tag of ['IFRAME', 'FRAME', 'EMBED', 'OBJECT']) {
      assert.equal(sanitize(SVG, 'src', element(tag)), '', tag);
    }
    for (const tag of ['IMG', 'VIDEO', 'AUDIO', 'SOURCE']) {
      assert.equal(sanitize(SVG, 'src', element(tag)), SVG, tag);
    }
  });
});

test('H-03.2: "data" is a URL in <object> only', () => {
  quiet(() => {
    assert.equal(sanitize('javascript:alert(1)', 'data', element('OBJECT')), '');
    assert.equal(sanitize('data:text/html,<p>x</p>', 'data', element('OBJECT')), '');
    assert.equal(sanitize('https://example.com/file.pdf', 'data', element('OBJECT')), 'https://example.com/file.pdf');
    assert.equal(sanitize('javascript: text', 'data', element('MY-WIDGET')), 'javascript: text');
  });
});

test('Control: event handler attributes and javascript: URLs are still blocked', () => {
  quiet(() => {
    assert.equal(sanitize('alert(1)', 'onclick', element('BUTTON')), '');
    assert.equal(sanitize('javascript:alert(1)', 'href', element('A')), '');
    assert.equal(sanitize('https://example.com/', 'href', element('A')), 'https://example.com/');
  });
});
