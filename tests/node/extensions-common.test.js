'use strict';
// What the eight extensions have in common. Each one is a single file that only needs the core, so some code is
// repeated in all of them: these tests check that the copies are the same, that loading an extension twice keeps the
// first load (EXT-1), and that no extension takes decisions with the default instance, whose subtypes belong to the
// application (EXT-2).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT, EXT_ROOT } = require('./_load.js');
const { createDom } = require('./_fake-dom.js');

const NAMES = ['http', 'dom', 'events', 'handlers', 'components', 'reactive', 'routing', 'sqlite.frontend'];
const CORE = fs.readFileSync(path.join(ROOT, 'estructura.umd.js'), 'utf8');
const SOURCES = {};
for (const name of NAMES) {
  SOURCES[name] = fs.readFileSync(path.join(EXT_ROOT, 'extensions', name, 'estructura.' + name + '.js'), 'utf8').replace(/\r\n/g, '\n');
}

// The text of a function of the file, from its name to the brace that closes it at the same indentation
function functionText(source, name) {
  const lines = source.split('\n');
  const first = lines.findIndex((line) => line.trim().startsWith('function ' + name + '('));
  assert.notEqual(first, -1, name + ' not found');
  const indent = /^\s*/.exec(lines[first])[0];
  const last = lines.findIndex((line, i) => i > first && line === indent + '}');
  return lines.slice(first, last + 1).map((line) => line.trim().replace(/\b(if|for) *\(/g, '$1(').replace(/\) *\{/g, ') {')).join('\n');
}

function page(without_console) {
  const warnings = [];
  let workers = 0;
  function Worker() { workers++; }
  Worker.prototype.postMessage = function () {};
  const sandbox = {
    console: { log() {}, info() {}, warn: (...args) => { warnings.push(args.join(' ')); }, error() {} },
    XMLHttpRequest: function () {}, Worker, URL, document: createDom().document, setTimeout, clearTimeout
  };
  vm.createContext(sandbox);
  // V8 has a console of its own in each context
  if (without_console) { assert.equal(vm.runInContext('delete globalThis.console; typeof console', sandbox), 'undefined'); }
  vm.runInContext(CORE, sandbox);
  return { sandbox, warnings, workers: () => workers, run: (code) => vm.runInContext(code, sandbox) };
}

test('EXT-3: the code that locks the options is the same in every extension', () => {
  const reference = functionText(SOURCES.http, '_lock_options');
  for (const name of NAMES) {
    assert.equal(functionText(SOURCES[name], '_lock_options'), reference, name);
  }
});

for (const name of NAMES) {
  test('EXT-1: a second load of ' + name + ' is ignored with a warning', () => {
    const { sandbox, warnings, workers, run } = page();
    if (name === 'handlers') { run(SOURCES.events); }
    if (name === 'components') { run(SOURCES.http); }
    const globalName = '_' + name.replace('.', '_');
    run(SOURCES[name]);
    const first = sandbox[globalName];
    const members = Object.keys(first).map((key) => first[key]);
    const created = workers();
    assert.deepEqual(warnings, []);
    run(SOURCES[name]);
    assert.equal(sandbox[globalName], first);
    assert.ok(Object.keys(first).every((key, i) => first[key] === members[i]), 'the functions are those of the first load');
    assert.equal(workers(), created);
    assert.deepEqual(warnings, [globalName + ': this extension was already loaded. The second load was ignored.']);
  });

  // As the README says: the core has to be loaded only once
  test('W-EXT-1: ' + name + ' starts again after another core, without what was registered in the first load', () => {
    const { sandbox, warnings, run } = page();
    const globalName = '_' + name.replace('.', '_');
    const load = () => {
      if (name === 'handlers') { run(SOURCES.events); }
      if (name === 'components') { run(SOURCES.http); }
      run(SOURCES[name]);
      return sandbox[globalName];
    };
    const first_core = sandbox._e, first = load();
    run(CORE);
    const second = load();
    assert.notEqual(second, first);
    assert.deepEqual(warnings, []);
    // The page keeps the first core: what is loaded next is the same extension
    sandbox._e = first_core;
    sandbox[globalName] = undefined;
    assert.equal(load(), first);
    assert.equal(sandbox[globalName], first);
    assert.ok(warnings.includes(globalName + ': this extension was already loaded. The second load was ignored.'));
  });

  test('EXT-1: and in silence in an engine without console: ' + name, () => {
    const { sandbox, run } = page(true);
    if (name === 'handlers') { run(SOURCES.events); }
    if (name === 'components') { run(SOURCES.http); }
    run(SOURCES[name]);
    const first = sandbox['_' + name.replace('.', '_')];
    assert.equal(typeof first, 'function');
    run(SOURCES[name]);
    assert.equal(sandbox['_' + name.replace('.', '_')], first);
  });

  test('EXT-2: ' + name + ' does not use the subtypes of the application', () => {
    assert.doesNotMatch(SOURCES[name], /\b_e\.(type|fn|subtype|config)\(/);
  });
}
