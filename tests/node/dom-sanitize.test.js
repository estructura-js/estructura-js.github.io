'use strict';
// DOM extension: URL sanitizer (_dom.sanitize) and the paths that reach it through .set()
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, quiet, element } = require('./_load.js');

const { dom: _dom } = load('dom');
const SVG = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>';
const sanitize = (value, name, el) => _dom.sanitize(value, { type: 'property', name: name, element: el });

test('H-03.1: no data: URL in elements that load a document', () => {
  quiet(() => {
    for (const tag of ['IFRAME', 'FRAME', 'EMBED', 'OBJECT', 'iframe']) {
      assert.equal(sanitize(SVG, 'src', element(tag)), '', tag);
      assert.equal(sanitize('data:image/png;base64,AAAA', 'src', element(tag)), '', tag);
    }
  });
});

test('H-03.1: media data: URLs keep working where they cannot run scripts', () => {
  quiet(() => {
    for (const tag of ['IMG', 'VIDEO', 'AUDIO', 'SOURCE', 'image']) {
      assert.equal(sanitize(SVG, 'src', element(tag)), SVG, tag);
    }
    assert.equal(sanitize('data:image/png;base64,AAAA', 'poster', element('VIDEO')), 'data:image/png;base64,AAAA');
    // Called without an element (a custom sanitizer delegating to the default one): unchanged behavior
    assert.equal(_dom.sanitize(SVG, { type: 'property', name: 'src' }), SVG);
  });
});

test('H-03.2: "data" is a URL in <object> only', () => {
  quiet(() => {
    assert.equal(sanitize('javascript:alert(1)', 'data', element('OBJECT')), '');
    assert.equal(sanitize('data:text/html,<script>alert(1)</script>', 'data', element('OBJECT')), '');
    assert.equal(sanitize('https://example.com/file.pdf', 'data', element('OBJECT')), 'https://example.com/file.pdf');
    assert.equal(sanitize('javascript: is a scheme', 'data', element('DIV')), 'javascript: is a scheme');
    const div = element('DIV', { firstChild: { nodeType: 3, data: '' } });
    _dom(div).set('firstChild.data', 'javascript: is a scheme');
    assert.equal(div.firstChild.data, 'javascript: is a scheme');
  });
});

test('H-03.3: nested paths are checked by the attribute they change', () => {
  quiet(() => {
    const svgLink = element('a', { href: { baseVal: '' } });
    _dom(svgLink).set('href.baseVal', 'javascript:alert(1)');
    assert.equal(svgLink.href.baseVal, '');
    _dom(svgLink).set('href.baseVal', '#top');
    assert.equal(svgLink.href.baseVal, '#top');

    const link = element('A');
    const attr = { nodeType: 2, name: 'href', value: '', ownerElement: link };
    link.attributes = { href: attr };
    _dom(link).set('attributes.href.value', 'javascript:alert(1)');
    assert.equal(attr.value, '');

    const object = element('OBJECT');
    const dataAttr = { nodeType: 2, name: 'data', value: '', ownerElement: object };
    object.attributes = { data: dataAttr };
    _dom(object).set('attributes.data.value', 'data:text/html,<script>alert(1)</script>');
    assert.equal(dataAttr.value, '');
  });
});

test('H-03.3 / N-12: a blocked URL is never written to a location', () => {
  quiet(() => {
    const frame = element('IFRAME', { contentWindow: { location: 'about:blank' } });
    _dom(frame).set('contentWindow.location', 'javascript:alert(1)');
    assert.equal(frame.contentWindow.location, 'about:blank');

    const location = { href: 'https://site.test/a', assign() {}, reload() {}, replace() {} };
    const div = element('DIV', { ownerDocument: { location: location } });
    _dom(div).set('ownerDocument.location.href', 'javascript:alert(1)');
    assert.equal(location.href, 'https://site.test/a');
    _dom(div).set('ownerDocument.location', 'javascript:alert(1)');
    assert.equal(div.ownerDocument.location, location);

    _dom(frame).set('contentWindow.location', 'https://example.com/');
    assert.equal(frame.contentWindow.location, 'https://example.com/');
  });
});

test('Control: direct URL properties are still neutralized to ""', () => {
  quiet(() => {
    const link = element('A', { href: '' });
    _dom(link).set('href', 'java\tscript:alert(1)');
    assert.equal(link.href, '');
    _dom(link).set('href', 'https://example.com/');
    assert.equal(link.href, 'https://example.com/');
  });
});
