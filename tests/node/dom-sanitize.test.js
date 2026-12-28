'use strict';
// DOM extension: URL sanitizer (_dom.sanitize) and the paths that reach it through .set()
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, quiet, element } = require('./_load.js');

const { dom: _dom } = load('dom');
const SVG = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>';
const sanitize = (value, name, el) => _dom.sanitize(value, { type: 'property', name: name, element: el });

test('Control: every URL property is checked', () => {
  quiet(() => {
    for (const name of ['href', 'src', 'action', 'formaction', 'formAction', 'xlink:href', 'poster', 'cite', 'background', 'location']) {
      for (const url of ['javascript:alert(1)', ' VB\tScript:x', 'data:text/html,x']) { assert.equal(sanitize(url, name, element('DIV')), '', name + ' ' + url); }
      assert.equal(sanitize('/page?a=javascript:', name, element('DIV')), '/page?a=javascript:', name);
    }
    for (const name of ['title', 'textContent', 'value', 'id']) { assert.equal(sanitize('javascript:x', name, element('DIV')), 'javascript:x', name); }
  });
});

test('Control: every writing goes through _dom.sanitize, except the ones of style and dataset', () => {
  const saved = _dom.sanitize, paths = [];
  _dom.sanitize = (value, ctx) => { paths.push(ctx.path.join('.')); return value + '!'; };
  try {
    const el = element('B', { style: {}, dataset: {}, firstChild: { data: '' } });
    _dom(el).set('title', 'a').set('firstChild.data', 'b').set('style.color', 'red').style('width', '1px').set('dataset.id', '1').data('name', 'n');
    assert.deepEqual([el.title, el.firstChild.data, el.style, el.dataset], ['a!', 'b!', { color: 'red', width: '1px' }, { id: '1', name: 'n' }]);
  }
  finally { _dom.sanitize = saved; }
  assert.deepEqual(paths, ['title', 'firstChild.data']);
});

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

test('X-DOM-1: an attribute given as the target is checked by its name', () => {
  quiet(() => {
    for (const property of ['value', 'nodeValue', 'textContent']) {
      const attr = { nodeType: 2, name: 'href', nodeName: 'href', ownerElement: element('A') };
      assert.equal(_dom.sanitize('java\tscript:alert(1)', { type: 'property', name: property, element: attr, target: attr, path: [property] }), '', property);
      assert.equal(_dom.sanitize('#top', { type: 'property', name: property, element: attr, target: attr, path: [property] }), '#top', property);
      const title = { nodeType: 2, name: 'title', ownerElement: element('A') };
      assert.equal(_dom.sanitize('javascript: is a scheme', { type: 'property', name: property, element: title, target: title, path: [property] }), 'javascript: is a scheme', property);
    }
    // One that has no element yet, and an image in the "src" of another one
    assert.equal(_dom.sanitize('javascript:x', { type: 'property', name: 'value', element: { nodeType: 2, name: 'src', ownerElement: null } }), '');
    assert.equal(_dom.sanitize(SVG, { type: 'property', name: 'value', element: { nodeType: 2, name: 'src', ownerElement: element('IFRAME') } }), '');
    assert.equal(_dom.sanitize(SVG, { type: 'property', name: 'value', element: { nodeType: 2, name: 'src', ownerElement: element('IMG') } }), SVG);
  });
});

test('T-DOM-1: the prefix of an attribute or an element does not hide it, as in Reactive', () => {
  quiet(() => {
    for (const name of ['xlink:href', 'x:href', 'X:HREF']) {
      const link = element('svg:a');
      const attr = { nodeType: 2, name: name, value: '', ownerElement: link };
      link.attributes = { [name]: attr };
      _dom(link).set('attributes.' + name + '.value', 'javascript:alert(1)');
      assert.equal(attr.value, '', name);
      _dom(link).set('attributes.' + name + '.value', '#top');
      assert.equal(attr.value, '#top', name);
    }
    assert.equal(sanitize(SVG, 'src', element('h:iframe')), '');
    assert.equal(sanitize(SVG, 'data', element('h:object')), '');
    assert.equal(sanitize(SVG, 'src', element('h:img')), SVG);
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
