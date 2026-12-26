'use strict';
// A small DOM for the Handlers tests: elements with attributes and children, "[attr]" and "#id" selectors,
// listeners with their capture flag, and events dispatched through the capture, target and bubbling phases.
// stats counts the native listeners added and removed, and the reads of parentNode (the DOM itself walks the
// tree through _parent, so every read comes from the library). Errors thrown by listeners are collected in
// dom.errors, as a browser reports them without stopping the dispatch. stats.copied counts the elements copied.
// setup() builds a DOM and loads a fresh copy of the core, Events and Handlers on it (from EXT_ROOT, see
// _load.js), so each test starts without the caches, groups and listeners left by the others.
// Options: noIsConnected (nodes without isConnected, as in IE and Edge Legacy), and for setup() also hide, a list
// of globals (such as 'WeakMap' or 'Map') that are undefined while Events and Handlers load, as in IE9 and IE10.
const path = require('node:path');
const { ROOT, EXT_ROOT, load } = require('./_load.js');

function createDom(options) {
  options = options || {};
  const stats = { added: 0, removed: 0, parentReads: 0, copied: 0 };
  const errors = [];

  class FakeNode {
    constructor(tagName, nodeType) {
      this.nodeType = nodeType;
      this.tagName = this.nodeName = tagName;
      this.childNodes = [];
      this._parent = null;
      this._attrs = new Map();
      this._listeners = [];
    }

    get parentNode() { stats.parentReads++; return this._parent; }

    getAttribute(name) { return this._attrs.has(name) ? this._attrs.get(name) : null; }
    setAttribute(name, value) { this._attrs.set(name, String(value)); }
    hasAttribute(name) { return this._attrs.has(name); }
    removeAttribute(name) { this._attrs.delete(name); }

    contains(node) {
      for (let n = node; n instanceof FakeNode; n = n._parent) { if (n === this) { return true; } }
      return false;
    }

    appendChild(child) {
      if (child.nodeType === 11) {
        for (const node of child.childNodes.slice()) { this.appendChild(node); }
        return child;
      }
      if (child._parent) { child._parent.removeChild(child); }
      child._parent = this;
      this.childNodes.push(child);
      return child;
    }

    removeChild(child) {
      const index = this.childNodes.indexOf(child);
      if (index === -1) { throw new Error('NotFoundError'); }
      this.childNodes.splice(index, 1);
      child._parent = null;
      return child;
    }

    replaceChild(node, old) {
      if (this.childNodes.indexOf(old) === -1) { throw new Error('NotFoundError'); }
      const list = node.nodeType === 11 ? node.childNodes.slice() : [node];
      for (const item of list) {
        if (item._parent) { item._parent.removeChild(item); }
        item._parent = this;
      }
      this.childNodes.splice(this.childNodes.indexOf(old), 1, ...list);
      old._parent = null;
      return old;
    }

    cloneNode(deep) {
      const copy = new FakeNode(this.tagName, this.nodeType);
      for (const [name, value] of this._attrs) { copy._attrs.set(name, value); }
      if (this.value !== undefined) { copy.value = this.value; }   // As a form field does
      if (deep) { for (const child of this.childNodes) { copy.appendChild(child.cloneNode(true)); } }
      return copy;
    }

    isEqualNode(node) {
      return node.tagName === this.tagName && node.nodeType === this.nodeType && node._attrs.size === this._attrs.size &&
        [...this._attrs].every(([name, value]) => node._attrs.get(name) === value) &&
        node.childNodes.length === this.childNodes.length && this.childNodes.every((child, i) => child.isEqualNode(node.childNodes[i]));
    }

    querySelectorAll(selector) {
      const found = [];
      const walk = (node) => {
        for (const child of node.childNodes) {
          if (matches(child, selector)) { found.push(child); }
          walk(child);
        }
      };
      walk(this);
      return found;
    }

    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }

    addEventListener(type, fn, options) {
      const capture = captureFlag(options);
      if (this._listeners.some((l) => l.type === type && l.fn === fn && l.capture === capture)) { return; }
      this._listeners.push({ type, fn, capture });
      stats.added++;
    }

    removeEventListener(type, fn, options) {
      const capture = captureFlag(options);
      const index = this._listeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
      if (index === -1) { return; }
      this._listeners.splice(index, 1);
      stats.removed++;
    }

    listenerCount(type) {
      return this._listeners.filter((l) => !type || l.type === type).length;
    }
  }

  if (!options.noIsConnected) {
    Object.defineProperty(FakeNode.prototype, 'isConnected', { get() { return this === html || html.contains(this); } });
  }

  function captureFlag(options) {
    return typeof options === 'object' ? !!(options && options.capture) : !!options;
  }

  function matches(node, selector) {
    if (node.nodeType !== 1) { return false; }
    if (selector === '*') { return true; }
    let match = /^\[([\w-]+)\]$/.exec(selector);
    if (match) { return node.hasAttribute(match[1]); }
    match = /^#([\w-]+)$/.exec(selector);
    if (match) { return node.getAttribute('id') === match[1]; }
    throw new Error('SyntaxError: unsupported selector ' + selector);
  }

  const html = new FakeNode('HTML', 1);
  const body = new FakeNode('BODY', 1);
  html.appendChild(body);

  const document = {
    nodeType: 9,
    documentElement: html,
    body,
    baseURI: 'https://example.test/',
    // The document without a window where Handlers copies the elements (this.initialElement)
    implementation: {
      createHTMLDocument: () => ({
        head: new FakeNode('HEAD', 1),
        createElementNS: (namespace, tagName) => new FakeNode(tagName.toUpperCase(), 1),
        importNode: (node, deep) => { stats.copied += deep ? 1 + node.querySelectorAll('*').length : 1; return node.cloneNode(deep); }
      })
    },
    querySelectorAll: (selector) => html.querySelectorAll(selector),
    querySelector: (selector) => html.querySelector(selector),
    createDocumentFragment: () => new FakeNode('#document-fragment', 11),
    createComment: (text) => { const comment = new FakeNode('#comment', 8); comment.data = text; return comment; }
  };
  // The walks of the library end at the document, whose parentNode is undefined
  html._parent = document;

  // An element outside the document
  function create(tagName, attrs) {
    const node = new FakeNode(tagName.toUpperCase(), 1);
    for (const name of Object.keys(attrs || {})) { node.setAttribute(name, attrs[name]); }
    return node;
  }

  // An element appended to parent (by default, <body>)
  function el(tagName, attrs, parent) {
    const node = create(tagName, attrs);
    (parent || body).appendChild(node);
    return node;
  }

  // Capture phase from the root, then the target, then (if it bubbles) the bubbling phase. A listener removed
  // during the dispatch does not run, and one added during it waits for the next event, as in the DOM.
  function dispatch(target, type, init) {
    const event = { type, target, bubbles: !!(init && init.bubbles), defaultPrevented: false };
    event.preventDefault = () => { event.defaultPrevented = true; };
    event.stopPropagation = () => {};
    const chain = [];
    for (let n = target; n instanceof FakeNode; n = n._parent) { chain.push(n); }

    const invoke = (node, phase) => {
      event.currentTarget = node;
      for (const listener of node._listeners.slice()) {
        if (listener.type !== type || node._listeners.indexOf(listener) === -1) { continue; }
        if ((phase === 'capture' && !listener.capture) || (phase === 'bubble' && listener.capture)) { continue; }
        try { listener.fn.call(node, event); }
        catch (e) { errors.push(e); }
      }
    };

    for (let i = chain.length - 1; i > 0; i--) { invoke(chain[i], 'capture'); }
    invoke(chain[0], 'target');
    if (event.bubbles) { for (let i = 1; i < chain.length; i++) { invoke(chain[i], 'bubble'); } }
    return event;
  }

  // Number of nodes from node up to <html>: the parentNode reads of one walk of the delegated listener
  function depth(node) {
    let count = 0;
    for (let n = node; n instanceof FakeNode; n = n._parent) { count++; }
    return count;
  }

  return { document, html, body, create, el, dispatch, depth, stats, errors };
}

const LIBRARY_FILES = [
  path.join(ROOT, 'estructura.umd.js'),
  path.join(EXT_ROOT, 'extensions', 'events', 'estructura.events.js'),
  path.join(EXT_ROOT, 'extensions', 'handlers', 'estructura.handlers.js')
];

function setup(options) {
  options = options || {};
  const dom = createDom(options);
  globalThis.document = dom.document;
  for (const file of LIBRARY_FILES) { delete require.cache[require.resolve(file)]; }
  delete globalThis._e;
  load();
  const hidden = {};
  for (const name of options.hide || []) {
    hidden[name] = globalThis[name];
    globalThis[name] = undefined;
  }
  let loaded;
  try { loaded = load('events', 'handlers'); }
  finally { Object.assign(globalThis, hidden); }
  dom._events = loaded.events;
  dom._handlers = loaded.handlers;
  dom._handlers.console(false);
  // Errors of .start(), .end() and .public() reach the test instead of the deferred console of the core
  dom._handlers.config({ errors: 'throw' });
  return dom;
}

module.exports = { createDom, setup };
