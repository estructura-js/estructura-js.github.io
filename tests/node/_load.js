'use strict';
// Loads the core and the extensions as a page does (as globals), inside the test process.
// EXT_ROOT=<folder> takes the extensions from another copy of the site (see tests/run.js).
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const EXT_ROOT = process.env.EXT_ROOT ? path.resolve(process.env.EXT_ROOT) : ROOT;
const GLOBAL_NAMES = { 'sqlite.frontend': '_sqlite_frontend' };

function load(...names) {
  if (typeof globalThis._e !== 'function') {
    globalThis._e = require(path.join(ROOT, 'estructura.umd.js'));
  }
  const loaded = {};
  for (const name of names) {
    const api = require(path.join(EXT_ROOT, 'extensions', name, 'estructura.' + name + '.js'));
    globalThis[GLOBAL_NAMES[name] || '_' + name] = api;
    loaded[name] = api;
  }
  return loaded;
}

// Runs fn with console.warn and console.error captured: the sanitizers warn on every blocked URL.
function quiet(fn) {
  const saved = { warn: console.warn, error: console.error };
  const messages = [];
  console.warn = console.error = (...args) => { messages.push(args.map(String).join(' ')); };
  try { fn(); }
  finally { console.warn = saved.warn; console.error = saved.error; }
  return messages;
}

// A plain object that the DOM extensions take for an element
function element(tagName, props) {
  return Object.assign({ nodeType: 1, tagName: tagName }, props);
}

module.exports = { ROOT, EXT_ROOT, load, quiet, element };
