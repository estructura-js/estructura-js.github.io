'use strict';
// The examples of the documentation of the core: each one runs as it is written, and gives what its "//>" says.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { ROOT } = require('./_load.js');

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
const CORE = read('estructura.umd.js');

const decode = (html) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const blocks = (file) => Array.from(read(file).matchAll(/<pre><code class="language-javascript">([\s\S]*?)<\/code>/g), (match) => decode(match[1]));

function show(value) {
  if (typeof value === 'string') { return JSON.stringify(value); }
  if (Array.isArray(value)) { return '[' + Array.from(value, show).join(', ') + ']'; }
  if (value && typeof value === 'object') { return '{ ' + Object.keys(value).map((key) => key + ': ' + show(value[key])).join(', ') + ' }'; }
  return String(value);
}

/* Runs an example with a core of its own. Each line "expression; //> result" leaves its value, or what it wrote in the
   console if that is what it says */
function run(code) {
  const wrong = [], written = [];
  let checked = 0;
  const context = vm.createContext({
    console: { log: (text) => { written.push(show(text)); }, warn: () => {}, error: () => {} },
    check(line, expected, fn) {
      checked++;
      const before = written.length, value = fn();
      const found = written.length > before ? written.slice(before).join(' ') : show(value);
      if (found !== expected) { wrong.push(line + ' gives ' + found); }
    }
  });
  vm.runInContext(CORE, context);
  // The arrays of the context are of another realm: Array.isArray recognizes them all the same
  vm.runInContext(code.replace(/^( *)(\S.*?);? *\/\/> (.*)$/gm, (line, indent, expression, expected) =>
    indent + 'check(' + JSON.stringify(line.trim()) + ', ' + JSON.stringify(expected) + ', () => (' + expression + '));'), context);
  return { wrong, checked };
}

test('Every example of the guide gives what it says', () => {
  for (const file of ['guide/index.html', 'es/guide/index.html']) {
    const examples = blocks(file);
    assert.ok(examples.length >= 12, file + ': ' + examples.length + ' examples');
    let checked = 0;
    examples.forEach((code) => {
      const result = run(code);
      assert.deepEqual(result.wrong, [], file);
      assert.ok(result.checked, file + ': nothing is checked in\n' + code);
      checked += result.checked;
    });
    assert.ok(checked >= 30, file + ': ' + checked);
  }
});

test('The three steps of the home page work together', () => {
  for (const file of ['index.html', 'es/index.html']) {
    const steps = blocks(file).filter((code) => /^_e\.fn|\/\/>/.test(code));
    assert.equal(steps.length, 2, file);
    const result = run(steps.join('\n'));
    assert.deepEqual(result.wrong, [], file);
    assert.equal(result.checked, 3, file);
  }
});

test('The console messages that the guide explains are those of the core', () => {
  for (const file of ['guide/index.html', 'es/guide/index.html']) {
    const terms = Array.from(read(file).matchAll(/<li id="message_\w+">\s*<p class="docs-term"><code>([\s\S]*?)<\/code>/g), (match) => decode(match[1]));
    assert.equal(terms.length, 13, file);
    // Each part between the names of the example is in the code of the core
    const parts = terms.join(' / ').split(/ \/ |…|"[\w.]*[xX]"|"Object"|"fn" expects|"subtype" expects| error: /).map((part) => part.replace(/^[".]+|[".]$/g, '').trim()).filter((part) => /\w{4}/.test(part));
    assert.ok(parts.length >= 16, parts.join(' | '));
    assert.deepEqual(parts.filter((part) => !CORE.replace(/' \+ '|\\'/g, '').includes(part)), [], file);
  }
});

test('Every message that the core writes in the console is explained in the guide', () => {
  const written = [];
  const context = vm.createContext({ console: { warn: (text) => { written.push(text); }, error: (text) => { written.push(text); } } });
  vm.runInContext(CORE, context);
  vm.runInContext(`
    let i = _e.instance('a');
    i.fn({ Object: { show: () => 1, twice: () => 1 }, Array: { show: () => 2 }, Boolean: () => { throw new TypeError('no'); }, String: { fails: () => { throw new Error('boom'); } } });
    i([1]).show(); i('x').fails(); i(true);
    i.fn({ Object: { twice: () => 2 } }); i.fn({ Number: { length: () => 1 } }); i.fn({ Number: 5 }); i.fn(5);
    i.subtype({ Object: { User: (it) => it.tags.length > 0 } }); i({});
    i.subtype(5); i.subtype({ Number: 5 }); i.subtype({ Number: ['Amount', 5] }); i.subtype('none');
    i.config(5); i.config({ none: 1 }); i.config({ errors: 'none' });
    _e.instance('a', { errors: 'throw' }); _e.instance(5); _e.instance('constructor');
    i = _e.instance('b', { collision: 'specific' }); i.fn({ Object: { show: () => 1 }, Array: { show: () => 2 } }); i([1]).show();
    i.subtype({ Object: () => 'map', Date: { Day: () => 5 } }); i({}); i(new Date());
  `, context);
  // The names of the example, and those of the program, are all the same one
  const plain = (text) => text.replace(/^Estructura \([^)]*\): /, '').replace(/"[^"]*"/g, '"x"');
  const kinds = new Set(written.map(plain));
  assert.ok(kinds.size >= 21, kinds.size + ' messages:\n' + Array.from(kinds).join('\n'));
  for (const file of ['guide/index.html', 'es/guide/index.html']) {
    const starts = Array.from(read(file).matchAll(/<li id="message_\w+">\s*<p class="docs-term"><code>([\s\S]*?)<\/code>/g), (match) => decode(match[1])).join(' / ').split(' / ').map((term) => plain(term).replace(/ is overwriting(?=…)/, '').split('…')[0].trim());
    assert.deepEqual(Array.from(kinds).filter((text) => !starts.some((start) => text.startsWith(start))), [], file);
  }
});
