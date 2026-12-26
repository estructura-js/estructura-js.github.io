'use strict';
// DOM extension: property names given to .style() and .data()
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, quiet, element } = require('./_load.js');

const { dom: _dom } = load('dom');
const styled = () => element('DIV', { style: {}, dataset: {} });

test('H-04.1: vendor-prefixed CSS properties keep their capitalized prefix', () => {
  quiet(() => {
    const el = styled();
    _dom(el).style('-moz-orient', 'vertical');
    _dom(el).style('-webkit-line-clamp', '3');
    assert.deepEqual(el.style, { MozOrient: 'vertical', WebkitLineClamp: '3' });
  });
});

test('H-04.3: kebab-case CSS names are case-insensitive', () => {
  quiet(() => {
    const el = styled();
    _dom(el).style('Background-Color', 'red');
    assert.deepEqual(el.style, { backgroundColor: 'red' });
  });
});

test('H-04.4: reading a style when getComputedStyle returns null (old Gecko, hidden iframe)', () => {
  const previous = global.window;
  global.window = { getComputedStyle: () => null };
  try {
    quiet(() => {
      const el = element('DIV', { style: { color: '' }, dataset: {} });
      assert.deepEqual(_dom(el).style('color'), ['']);
    });
  }
  finally {
    global.window = previous;
  }
});

test('Control: a style is read from getComputedStyle only when the inline one is empty', () => {
  const previous = global.window;
  global.window = { getComputedStyle: () => ({ color: 'rgb(1, 2, 3)' }) };
  try {
    quiet(() => {
      const el = element('DIV', { style: { color: '' }, dataset: {} });
      assert.deepEqual(_dom(el).style('color'), ['rgb(1, 2, 3)']);
      el.style.color = 'red';
      assert.deepEqual(_dom(el).style('color'), ['red']);
    });
  }
  finally {
    global.window = previous;
  }
});

test('Control: other style names', () => {
  quiet(() => {
    const el = styled();
    _dom(el).style('background-color', 'red');
    _dom(el).style('borderTopWidth', '1px');
    _dom(el).style('-ms-transform', 'none');
    assert.deepEqual(el.style, { backgroundColor: 'red', borderTopWidth: '1px', msTransform: 'none' });
  });
});

test('H-04.2: data names follow the dataset rules (repeated dashes are kept)', () => {
  quiet(() => {
    const el = styled();
    _dom(el).data('a--b', '1');
    _dom(el).data('data-c--d', '2');
    assert.deepEqual(el.dataset, { 'a-B': '1', 'c-D': '2' });
  });
});

test('Control: other data names', () => {
  quiet(() => {
    const el = styled();
    _dom(el).data('user-id', '1');
    _dom(el).data('data-first-name', '2');
    _dom(el).data('lastName', '3');
    assert.deepEqual(el.dataset, { userId: '1', firstName: '2', lastName: '3' });
  });
});
