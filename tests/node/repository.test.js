'use strict';
// The files of the repository agree with each other: one version everywhere, one format, the same pages in both
// languages, links that lead somewhere, and READMEs that name what exists.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./_load.js');

const SKIPPED = new Set(['.git', '.claude', '.wrangler', 'node_modules', 'tools']);

// Every file of the repository, with "/" and relative to its root
function list(folder) {
  return fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const name = folder ? folder + '/' + entry.name : entry.name;
    if (entry.isDirectory()) { return SKIPPED.has(entry.name) ? [] : list(name); }
    return [name];
  });
}
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
const exists = (file) => fs.existsSync(path.join(ROOT, file));
const FILES = list('');
const PAGES = FILES.filter((file) => /(^|\/)index\.html$/.test(file) && !/^tests\/|\/auth\/sign/.test(file));
const SCRIPTS = FILES.filter((file) => /\.m?js$/.test(file) && !file.includes('/_dependencies/') && !file.includes('/components-origin/'));

// "/*!": the tools that minify the files, such as jsDelivr, keep that comment, with the version and the license
test('DEP-3: the version is the same everywhere', () => {
  const version = JSON.parse(read('package.json')).version;
  const marks = [['estructura.umd.js', /Estructura v([\d.]+)/]];
  SCRIPTS.filter((file) => /^extensions\/.*\/estructura\.[\w.]+\.js$/.test(file)).forEach((file) => { marks.push([file, /^\/\*!\nEstructura \/ .* extension v([\d.]+)\n/]); });
  assert.equal(marks.length, 10);
  PAGES.filter((file) => !file.includes('examples/')).forEach((file) => { marks.push([file, /class="site-version"[^>]*>v([\d.]+)</]); });
  ['index.html', 'es/index.html'].forEach((file) => { marks.push([file, /"softwareVersion": "([\d.]+)"/], [file, /<strong>Versi[oó]n: ([\d.]+)</]); });
  ['index.html', 'es/index.html'].forEach((file) => { marks.push([file, /<strong>(?:What’s new in|Novedades) v([\d.]+):</]); });
  // The two versions of package-lock.json, and the ones of "A version that does not change"
  marks.push(['package-lock.json', /^\{\s*"name": "[^"]+",\s*"version": "([\d.]+)"/], ['package-lock.json', /"packages": \{\s*"": \{\s*"name": "[^"]+",\s*"version": "([\d.]+)"/]);
  const pinned = ['README.md', 'README.es.md', 'index.html', 'es/index.html'];
  pinned.forEach((file) => { marks.push([file, /(?:`|<code>)v([\d.]+)(?:`|<\/code>) (?:is the tag of that version|es la etiqueta de esa versión)/], [file, /(?:`|<code>)estructura-js@([\d.]+)(?:`|<\/code>)/]); });
  const different = marks.map(([file, pattern]) => [file, String(pattern), (pattern.exec(read(file)) || [])[1]]).filter((mark) => mark[2] !== version);
  assert.deepEqual(different, [], 'they should be ' + version);

  // The core and the extensions of the tag of this version, in every address
  const refs = pinned.map((file) => Array.from(read(file).matchAll(/estructura-js\.github\.io@([\w.-]+)\/(\w+)/g), (match) => match[1] + ' ' + match[2]));
  assert.deepEqual(refs, pinned.map(() => ['v' + version + ' estructura', 'v' + version + ' extensions']));
});

test('DEP-3: each extension has the same RC number on its page and on the home page, in both languages', () => {
  const numbers = {};
  for (const lang of ['', 'es/']) {
    for (const [, name, rc] of read(lang + 'index.html').matchAll(/href="extensions\/([\w.]+)\/">[^<]*<\/a><span class="docs-badge">(RC\d+)</g)) {
      const page = /<b>(?:Status|Estado):<\/b> (RC\d+)/.exec(read(lang + 'extensions/' + name + '/index.html'));
      numbers[name] = (numbers[name] || []).concat(rc, page && page[1]);
    }
  }
  assert.equal(Object.keys(numbers).length, 8);
  assert.deepEqual(Object.entries(numbers).filter(([, found]) => found.length !== 4 || new Set(found).size !== 1), []);
});

test('EXT-4: the scripts have one format', () => {
  const problems = [];
  for (const file of SCRIPTS) {
    const text = read(file), core = file === 'estructura.umd.js';
    if (text.charCodeAt(0) === 0xFEFF) { problems.push(file + ': starts with a BOM'); }
    if (/^es\/extensions|^tests\//.test(file) === false && !/['"]use strict['"]/.test(text) && !/^import /m.test(text)) { problems.push(file + ': is not strict'); }
    let comment = false;
    text.split('\n').forEach((line, i) => {
      const inside = comment;
      if (/^\s*\/\*/.test(line)) { comment = true; }
      if (line.includes('*/')) { comment = false; }
      if (inside) { return; }
      const indent = /^\s*/.exec(line)[0];
      if (core ? / /.test(indent) : (/\t/.test(indent) || indent.length % 2)) { problems.push(file + ':' + (i + 1) + ': indentation'); }
    });
  }
  assert.deepEqual(problems, []);
});

test('Every page has the same structure in both languages', () => {
  const tags = (file) => Array.from(read(file).replace(/<!--[\s\S]*?-->/g, '').matchAll(/<\/?([a-zA-Z][\w-]*)/g), (match) => match[0]);
  const english = PAGES.filter((file) => !file.startsWith('es/'));
  assert.equal(english.length, 11);
  for (const file of english) {
    assert.equal(read(file).split('\n').length, read('es/' + file).split('\n').length, file + ': lines');
    assert.deepEqual(tags(file), tags('es/' + file), file);
  }
});

test('R-EXA-3: every element has the same attributes in both languages', () => {
  // The names of all of them, and the value of those that are not text: without aria-expanded, hidden, a class or
  // a data-* attribute in one language, the page looks the same in the source and behaves in another way
  // (data-read-more and data-read-less hold the text of a button)
  const SAME_VALUE = /^(class|id|for|type|role|rel|tabindex|hidden|defer|integrity|crossorigin|aria-(controls|expanded|hidden|live|current|selected)|data-(?!read-(more|less)$)[\w-]+)$/;
  const ATTRIBUTE = /([^\s"'<>\/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'<>]+))?/g;
  const elements = (file) => Array.from(read(file).replace(/<!--[\s\S]*?-->/g, '').matchAll(/<([a-zA-Z][\w-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*)\s*\/?>/g),
    (match) => match[1] + Array.from(match[2].matchAll(ATTRIBUTE), (attribute) => ' ' + attribute[1] + (SAME_VALUE.test(attribute[1]) && attribute[2] ? '=' + attribute[2] : '')).join(''));
  const different = [];
  for (const file of PAGES.filter((name) => !name.startsWith('es/'))) {
    const english = elements(file), spanish = elements('es/' + file);
    for (let i = 0; i < Math.max(english.length, spanish.length); i++) {
      if (english[i] !== spanish[i]) { different.push(file + ': <' + english[i] + '> / <' + spanish[i] + '>'); }
    }
  }
  assert.deepEqual(different, []);
});

test('The links and the files of every page exist', () => {
  const missing = [];
  for (const file of PAGES.concat('404.html')) {
    const text = read(file).replace(/<pre[\s\S]*?<\/pre>/g, '');
    const ids = (name) => new Set(Array.from(read(name).matchAll(/\sid="([^"]+)"/g), (match) => match[1]));
    for (const [, url] of text.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
      if (/^[a-z]+:|^\/\//i.test(url)) { continue; }
      const [address, hash] = url.split('#');
      let target = address.startsWith('/') ? address.slice(1) : path.posix.join(path.posix.dirname(file), address);
      if (!address) { target = file; }
      else if (target === '' || target.endsWith('/') || target === '.' || (exists(target) && fs.statSync(path.join(ROOT, target)).isDirectory())) { target = path.posix.join(target, 'index.html'); }
      // The demo of Routing links to addresses that only exist for the router
      if (/routing\/index\.html$/.test(file) && /^\.\/(test|excluded)/.test(address)) { continue; }
      if (!exists(target)) { missing.push(file + ' -> ' + url); }
      else if (hash && target.endsWith('.html') && !ids(target).has(hash)) { missing.push(file + ' -> ' + url + ' (no such id)'); }
    }
  }
  assert.deepEqual(missing, []);
});

test('REP-1: the paths that the READMEs name exist, and both name the same ones', () => {
  const named = (file) => Array.from(read(file).matchAll(/`([\w.-]+(?:\/[\w.-]*)*)`/g), (match) => match[1]).filter((name) => /\/|\.(js|jsonc|json|html|md|xml|txt|ttf|yml)$/.test(name) || /^[._]/.test(name));
  const paths = (file) => Array.from(new Set(named(file).filter((name) => FILES.some((existing) => existing === name || existing.startsWith(name.replace(/\/?$/, '/'))) || /\/$/.test(name)))).sort();
  assert.deepEqual(paths('README.md'), paths('README.es.md'));
  for (const file of ['README.md', 'README.es.md']) {
    const table = read(file).split('\n').filter((line) => /^\| `/.test(line)).flatMap((line) => Array.from(line.split('|')[1].matchAll(/`([^`]+)`/g), (match) => match[1])).filter((name) => /[./]/.test(name) && !name.includes('<'));
    assert.ok(table.length > 5);
    assert.deepEqual(table.filter((name) => !exists(name)), [], file);
    const folders = fs.readdirSync(ROOT, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !SKIPPED.has(entry.name) && entry.name !== '.github').map((entry) => entry.name + '/');
    assert.deepEqual(folders.filter((folder) => !table.some((name) => name.startsWith(folder)) && !read(file).includes('| `' + folder)), [], file + ': folders that the table does not name');
  }
});
