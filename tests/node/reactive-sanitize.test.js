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

test('REA-2: SVG animations of a URL attribute', () => {
  const animation = (tag, attributeName) => element(tag, { getAttribute: (name) => (name === 'attributeName' ? attributeName : null) });
  quiet(() => {
    for (const name of ['to', 'from', 'by', 'values']) {
      assert.equal(sanitize('JavaScript:alert(1)', name, animation('set', 'href')), '', name);
      assert.equal(sanitize('data:image/png,x', name, animation('animate', 'xlink:href')), '', name);
      assert.equal(sanitize('javascript:alert(1)', name, animation('animate', 'x')), 'javascript:alert(1)', name);
    }
    assert.equal(sanitize('#a; java\tscript:alert(1) ;#b', 'values', animation('animate', ' href ')), '');
    assert.equal(sanitize('#a;#b', 'values', animation('animate', 'href')), '#a;#b');
    // Every animation element, although not all of them can write a URL today
    for (const tag of ['animateTransform', 'animateMotion']) { assert.equal(sanitize('javascript:alert(1)', 'to', animation(tag, 'href')), '', tag); }
    assert.equal(sanitize('href', 'attributeName', animation('set', null)), '');
    assert.equal(sanitize(' xlink:href ', 'attributeName', animation('animate', null)), '');
    assert.equal(sanitize('fill', 'attributeName', animation('set', null)), 'fill');
    assert.equal(sanitize('javascript:alert(1)', 'to', animation('div', 'href')), 'javascript:alert(1)');
  });
});

test('R-REA-2: names with a prefix, as in a DOM built with namespaces', () => {
  const href = (name) => (name === 'attributeName' ? 'href' : null);
  quiet(() => {
    assert.equal(sanitize('javascript:alert(1)', 'x:href', element('a')), '');
    assert.equal(sanitize('data:text/html,<p>x</p>', 'x:href', element('a')), '');
    assert.equal(sanitize('#local', 'x:href', element('a')), '#local');
    // localName has no prefix; without it, the prefix of tagName is dropped
    assert.equal(sanitize('javascript:alert(1)', 'to', element('svg:set', { localName: 'set', getAttribute: href })), '');
    assert.equal(sanitize('#a;javascript:alert(1)', 'values', element('svg:animate', { getAttribute: href })), '');
    assert.equal(sanitize(SVG, 'data', element('x:object', { localName: 'object' })), '');
    assert.equal(sanitize(SVG, 'src', element('x:iframe', { localName: 'iframe' })), '');
  });
});

test('R-REA-7: an element without getAttribute() does not make the sanitizer throw', () => {
  quiet(() => {
    assert.equal(sanitize('javascript:alert(1)', 'to', element('SET')), 'javascript:alert(1)');
    assert.equal(sanitize('href', 'attributeName', element('SET')), '');
    assert.equal(sanitize('javascript:alert(1)', 'href', element('SET')), '');
  });
});

test('Control: event handler attributes and javascript: URLs are still blocked', () => {
  quiet(() => {
    assert.equal(sanitize('alert(1)', 'onclick', element('BUTTON')), '');
    assert.equal(sanitize('javascript:alert(1)', 'href', element('A')), '');
    assert.equal(sanitize('https://example.com/', 'href', element('A')), 'https://example.com/');
  });
});
