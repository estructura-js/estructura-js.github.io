'use strict';
// Options of the instances that the extensions use (H-01.3). _e.instance(name) gives any script the instance of an
// extension, so its options could be changed by mistake: with args: 'spread', for example, the methods receive
// other arguments and most extensions stop working without an error. Each extension sets again args, handlers and
// collision when it loads (an instance created earlier is corrected), and its .config() ignores them afterwards with
// a warning; HTTP also keeps errors: 'console', which Components relies on. Each test loads the real core and the
// extensions (from EXT_ROOT) in a new vm context, with the fakes they need: XMLHttpRequest, a DOM, a Worker.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT, EXT_ROOT } = require('./_load.js');
const { createDom } = require('./_fake-dom.js');

const NAMES = ['http', 'dom', 'events', 'handlers', 'components', 'reactive', 'routing', 'sqlite.frontend'];
// Loaded first: Handlers needs Events, and Components needs HTTP
const DEPENDENCY = { handlers: 'events', components: 'http' };
const CORE_SOURCE = fs.readFileSync(path.join(ROOT, 'estructura.umd.js'), 'utf8');
const SOURCES = {};
for (const name of NAMES) {
  SOURCES[name] = fs.readFileSync(path.join(EXT_ROOT, 'extensions', name, 'estructura.' + name + '.js'), 'utf8');
}
const instanceName = (name) => name.replace('.', '_');
const globalName = (name) => '_' + instanceName(name);

// The values that every extension needs; HTTP also fixes "errors"
const FIXED = { args: 'array', handlers: 'hidden', collision: 'general' };
const fixedFor = (name) => (name === 'http' ? Object.assign({ errors: 'console' }, FIXED) : FIXED);
const OTHER = { args: 'spread', handlers: 'exposed', collision: 'specific' };
const listed = (options) => Object.keys(options).map((key) => key + ': "' + options[key] + '"').join(', ');

// Answers every request at once with 200 and a JSON body
function FakeXHR() { this.readyState = 0; this.status = 0; this.responseText = ''; }
FakeXHR.prototype.open = function (method, url) { this.url = url; this.readyState = 1; };
FakeXHR.prototype.setRequestHeader = function () {};
FakeXHR.prototype.getResponseHeader = function (name) { return /^content-type$/i.test(name) ? 'application/json' : null; };
FakeXHR.prototype.getAllResponseHeaders = function () { return 'content-type: application/json'; };
FakeXHR.prototype.abort = function () {};
FakeXHR.prototype.send = function () {
  this.readyState = 4;
  this.status = 200;
  this.responseText = '{"ok":1}';
  if (this.onreadystatechange) { this.onreadystatechange(); }
};

// SQLite Frontend creates its Worker when it loads; the test plays the part of the Worker
function FakeWorker(url) { this.url = url; this.posted = []; FakeWorker.last = this; }
FakeWorker.prototype.postMessage = function (message) { this.posted.push(message); };

// A new context with the core loaded as a <script>. "before" runs before the extensions are loaded.
function setup(name, before) {
  const warnings = [], errors = [];
  const dom = createDom();
  const sandbox = {
    console: { log() {}, info() {}, warn: (...args) => { warnings.push(args.join(' ')); }, error: (...args) => { errors.push(args.join(' ')); } },
    XMLHttpRequest: FakeXHR, Worker: FakeWorker, URL, document: dom.document
  };
  vm.createContext(sandbox);
  vm.runInContext(CORE_SOURCE, sandbox);
  if (before) { before(sandbox._e); }
  for (const file of DEPENDENCY[name] ? [DEPENDENCY[name], name] : [name]) {
    vm.runInContext(SOURCES[file], sandbox, { filename: file });
  }
  return { sandbox, api: sandbox[globalName(name)], warnings, errors, dom };
}

// The options of an instance as a plain object of this realm
const options = (api) => { const all = api.config(); return { args: all.args, handlers: all.handlers, collision: all.collision, errors: all.errors }; };
const expected = (name, errors) => Object.assign({ errors: errors || 'console' }, fixedFor(name));

// A check that each extension still works. Most break with args: 'spread' (Components, Reactive and Routing do
// not, because their methods ignore their arguments). Reactive needs a real DOM, so only its options are checked.
const WORKS = {
  async http(context) {
    let seen = null;
    await context.api({ url: '/x' }).then((response) => { seen = response.data.ok; });
    assert.equal(seen, 1, '.then() calls its callback');
  },
  dom(context) {
    const element = { nodeType: 1, tagName: 'DIV' };
    context.api(element).set('title', 'x');
    assert.equal(element.title, 'x');
    assert.deepEqual(Array.from(context.api(element).get('title')), ['x']);
  },
  events(context) {
    const target = new EventTarget();
    let runs = 0;
    context.api(target).on('click', () => { runs++; });
    target.dispatchEvent(new Event('click'));
    assert.equal(runs, 1);
  },
  handlers(context) {
    const button = context.dom.el('button', { 'data-e-handler': 'a', 'data-e-handler-id': 'x', 'data-e-handler-event': 'click' });
    let runs = 0;
    context.api({ a() { runs++; } }).start();
    context.dom.dispatch(button, 'click', { bubbles: true });
    assert.equal(runs, 1);
  },
  components(context) {
    assert.equal(context.api({ timeout: 1234 }).config().timeout, 1234);
  },
  reactive() {},
  routing(context) {
    let runs = 0;
    context.api('/a', () => { runs++; });
    context.api.show('/a');
    assert.equal(runs, 1);
  },
  async 'sqlite.frontend'(context) {
    const pending = context.api('SELECT 1').sql();
    const worker = FakeWorker.last;
    worker.onmessage({ data: { sqlite: true } });
    assert.equal(worker.posted.length, 1);
    assert.equal(worker.posted[0].sql, 'SELECT 1');
    worker.onmessage({ data: { id: worker.posted[0].id, rows: [] } });
    assert.equal((await pending).id, worker.posted[0].id);
  }
};

test('H-01.3: .config() cannot change args, handlers or collision; the extension keeps working', async (t) => {
  for (const name of NAMES) {
    await t.test(name, async () => {
      const context = setup(name);
      assert.equal(context.api.config(OTHER), context.api, 'it returns the instance, as in the core');
      assert.deepEqual(options(context.api), expected(name));
      assert.ok(context.warnings.includes(globalName(name) + ': .config() cannot change what the extension needs (' + listed(FIXED) + '); those options were ignored.'), context.warnings.join('\n'));
      await WORKS[name](context);
      assert.deepEqual(context.errors, []);
    });
  }
});

test('H-01.3: an instance created earlier with other options is corrected when the extension loads', async (t) => {
  for (const name of NAMES) {
    await t.test(name, async () => {
      const context = setup(name, (_e) => { _e.instance(instanceName(name), Object.assign({ errors: 'throw' }, OTHER)); });
      // "errors" is kept, except in HTTP
      assert.deepEqual(options(context.api), expected(name, name === 'http' ? 'console' : 'throw'));
      const restored = listed(name === 'http' ? Object.assign({}, FIXED, { errors: 'console' }) : FIXED);
      assert.ok(context.warnings.includes(globalName(name) + ': the instance "' + instanceName(name) + '" already existed with other options; restored what the extension needs (' + restored + ').'), context.warnings.join('\n'));
      await WORKS[name](context);
      assert.deepEqual(context.errors, []);
    });
  }
});

test('H-01.3: HTTP keeps errors: "console", which Components relies on: an invalid call is reported, not thrown', () => {
  const context = setup('http');
  context.api.config({ errors: 'throw' });
  assert.equal(context.api.config().errors, 'console');
  assert.ok(context.warnings.includes('_http: .config() cannot change what the extension needs (errors: "console"); those options were ignored.'), context.warnings.join('\n'));

  // As documented: the core shows the error and the call returns an object without methods
  let result;
  assert.doesNotThrow(() => { result = context.api({ url: '' }); });
  assert.equal(result.then, undefined);
  assert.match(context.errors.join('\n'), /Options\.url is an empty String/);
});

test('Control: the other extensions still accept errors: "throw", and their methods then throw', async (t) => {
  for (const name of NAMES.filter((n) => n !== 'http')) {
    await t.test(name, () => {
      const context = setup(name);
      context.api.config({ errors: 'throw' });
      assert.deepEqual(options(context.api), expected(name, 'throw'));
      context.api.config({ errors: 'console', args: 'array' });
      assert.equal(context.api.config().errors, 'console');
      assert.deepEqual(context.warnings, [], 'setting a fixed option to its own value is not a change');
      // The core still validates the value
      context.api.config({ errors: 'loud' });
      assert.deepEqual(context.warnings, ['Estructura (' + instanceName(name) + '): Invalid value for option "errors". Accepted values: "console", "throw". The current value "console" was kept.']);
    });
  }
  const context = setup('dom');
  context.api.config({ errors: 'throw' });
  assert.throws(() => context.api({ nodeType: 1, tagName: 'DIV' }).set(' ', 'x'), /resulting an empty string/);
});

test('Control: without arguments .config() returns a copy; other values are reported by the core as before', async (t) => {
  for (const name of NAMES) {
    await t.test(name, () => {
      const context = setup(name);
      const copy = context.api.config();
      copy.args = 'spread';
      assert.equal(context.api.config().args, 'array');
      context.api.config('fast');
      context.api.config({ fast: true });
      const prefix = 'Estructura (' + instanceName(name) + '): ';
      assert.deepEqual(context.warnings, [prefix + 'Options must be an object. The given value was ignored.', prefix + 'Unknown option "fast" ignored.']);
    });
  }
});
