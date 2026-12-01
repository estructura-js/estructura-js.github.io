'use strict';
// UMD wrapper of the extensions (H-01.1, H-01.2). Each extension reads the core from the global object (Handlers
// also Events, and Components also HTTP) and always creates its own global, whether it is loaded with <script>,
// require(), AMD or as an ES module. require() and import() run in a new Node process, so no global is left over
// from another test; AMD and the evaluation as an ES module run in a vm context. The extensions come from EXT_ROOT.
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT, EXT_ROOT } = require('./_load.js');

// In load order: Components needs HTTP, and Handlers needs Events
const NAMES = ['http', 'components', 'events', 'handlers', 'dom', 'reactive', 'routing', 'sqlite.frontend'];
const CORE_FILE = path.join(ROOT, 'estructura.umd.js');
const CORE_SOURCE = fs.readFileSync(CORE_FILE, 'utf8');
const FILES = {};
const SOURCES = {};
for (const name of NAMES) {
  FILES[name] = path.join(EXT_ROOT, 'extensions', name, 'estructura.' + name + '.js');
  SOURCES[name] = fs.readFileSync(FILES[name], 'utf8');
}
// "sqlite.frontend" is the global _sqlite_frontend and the instance "sqlite_frontend"
const instanceName = (name) => name.replace('.', '_');
const globalName = (name) => '_' + instanceName(name);

// SQLite Frontend creates its Worker when it loads
const WORKER_STUB = 'globalThis.Worker = function Worker(url) { this.url = url; }; globalThis.Worker.prototype.postMessage = function () {};\n';
function FakeWorker(url) { this.url = url; }
FakeWorker.prototype.postMessage = function () {};

const silentConsole = () => ({ log() {}, info() {}, warn() {}, error() {} });

// Runs a script in a new Node process and returns the JSON that it prints
function runClean(code, nodeArgs) {
  const result = cp.spawnSync(process.execPath, (nodeArgs || []).concat(['-e', code]), { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('H-01.1: require() without the core as a global throws an error that says how to load it', async (t) => {
  for (const name of NAMES) {
    await t.test(name, () => {
      const result = runClean(WORKER_STUB +
        'let result = { loaded: true };\n' +
        'try { require(' + JSON.stringify(FILES[name]) + '); }\n' +
        'catch (e) { result = { reference: e instanceof ReferenceError, message: String(e.message) }; }\n' +
        'result.global = typeof globalThis[' + JSON.stringify(globalName(name)) + '];\n' +
        'console.log(JSON.stringify(result));');
      assert.equal(result.loaded, undefined, 'it must not load without the core');
      assert.equal(result.reference, false, result.message);
      assert.ok(result.message.startsWith(globalName(name) + ': load the Estructura core first as a global ("_e")'), result.message);
      assert.match(result.message, /globalThis\._e = _e/);
      assert.equal(result.global, 'undefined', 'nothing is left half created');
    });
  }
});

test('H-01.1: with globalThis._e, require() creates the global and exports it; Handlers and Components find Events and HTTP', async (t) => {
  const results = runClean(WORKER_STUB +
    'globalThis._e = require(' + JSON.stringify(CORE_FILE) + ');\n' +
    'const files = ' + JSON.stringify(FILES) + ', results = {};\n' +
    'for (const name of ' + JSON.stringify(NAMES) + ') {\n' +
    '  const instance = name.replace(".", "_");\n' +
    '  try {\n' +
    '    const api = require(files[name]);\n' +
    '    results[name] = { exported: typeof api, global: globalThis["_" + instance] === api, instance: api === _e.instance(instance) };\n' +
    '  }\n' +
    '  catch (e) { results[name] = { error: e.name + ": " + e.message }; }\n' +
    '}\n' +
    // The dependencies at work: Components with the HTTP it found, Handlers with Events
    'try { results.components.works = _components({ timeout: 1234 }).config().timeout === 1234; } catch (e) { results.components.works = String(e); }\n' +
    'try { results.handlers.works = typeof _handlers({ a: function () {} }).start === "function"; } catch (e) { results.handlers.works = String(e); }\n' +
    'console.log(JSON.stringify(results));');
  for (const name of NAMES) {
    await t.test(name, () => {
      const result = results[name];
      assert.equal(result.error, undefined, result.error);
      assert.equal(result.exported, 'function');
      assert.equal(result.global, true, 'module.exports is the global ' + globalName(name));
      assert.equal(result.instance, true, 'and the instance _e.instance("' + instanceName(name) + '")');
      if (name === 'components' || name === 'handlers') { assert.equal(result.works, true); }
    });
  }
});

test('H-01.1: with AMD, each extension registers its module and also creates the global', async (t) => {
  const modules = [];
  const sandbox = { console: silentConsole(), Worker: FakeWorker };
  sandbox.define = function (dependencies, factory) { modules.push((typeof dependencies === 'function' ? dependencies : factory)()); };
  sandbox.define.amd = {};
  vm.createContext(sandbox);
  vm.runInContext(CORE_SOURCE, sandbox, { filename: CORE_FILE });
  // A core loaded through AMD does not create the global: the page assigns it (see README.md)
  assert.equal(typeof sandbox._e, 'undefined');
  assert.equal(typeof modules[0], 'function');
  sandbox._e = modules[0];

  for (const name of NAMES) {
    await t.test(name, () => {
      const before = modules.length;
      vm.runInContext(SOURCES[name], sandbox, { filename: FILES[name] });
      assert.equal(modules.length, before + 1, 'one module is registered');
      assert.equal(typeof modules[before], 'function');
      assert.equal(sandbox[globalName(name)], modules[before], 'the module is also the global ' + globalName(name));
    });
  }
});

test('H-01.2: evaluated as an ES module (strict code, "this" undefined, no exports nor define), each extension creates its global', async (t) => {
  const sandbox = { console: silentConsole(), Worker: FakeWorker };
  vm.createContext(sandbox);
  vm.runInContext(CORE_SOURCE, sandbox, { filename: CORE_FILE });

  for (const name of NAMES) {
    await t.test(name, () => {
      // The body of a strict function called without "this", as the top level of a module
      const asModule = '(function () {\n"use strict";\n' + SOURCES[name] + '\n}).call(undefined);';
      vm.runInContext(asModule, sandbox, { filename: FILES[name] });
      assert.equal(typeof sandbox[globalName(name)], 'function');
      assert.equal(sandbox[globalName(name)], sandbox._e.instance(instanceName(name)));
    });
  }
});

test('H-01.2: imported as ES modules after globalThis._e = _e, the extensions load in order and create their globals', () => {
  // Each extension is imported from a data: URL, which Node always evaluates as an ES module
  const results = runClean(
    'import fs from "node:fs";\n' +
    'import { pathToFileURL } from "node:url";\n' +
    WORKER_STUB +
    'globalThis._e = (await import(pathToFileURL(' + JSON.stringify(CORE_FILE) + ').href)).default;\n' +
    'const files = ' + JSON.stringify(FILES) + ', results = {};\n' +
    'for (const name of ' + JSON.stringify(NAMES) + ') {\n' +
    '  const source = fs.readFileSync(files[name], "utf8");\n' +
    '  try {\n' +
    '    await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));\n' +
    '    results[name] = typeof globalThis["_" + name.replace(".", "_")];\n' +
    '  }\n' +
    '  catch (e) { results[name] = e.name + ": " + e.message; }\n' +
    '}\n' +
    'console.log(JSON.stringify(results));', ['--input-type=module']);
  for (const name of NAMES) {
    assert.equal(results[name], 'function', name + ': ' + results[name]);
  }
});

test('Control: as a <script>, the extensions create their globals as before', () => {
  const sandbox = { console: silentConsole(), Worker: FakeWorker };
  vm.createContext(sandbox);
  vm.runInContext(CORE_SOURCE, sandbox, { filename: CORE_FILE });
  for (const name of NAMES) {
    vm.runInContext(SOURCES[name], sandbox, { filename: FILES[name] });
    assert.equal(typeof sandbox[globalName(name)], 'function', name);
  }
});
