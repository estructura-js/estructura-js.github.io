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
  ['index.html', 'es/index.html'].forEach((file) => { marks.push([file, /"softwareVersion": "([\d.]+)"/], [file, /value="fixed"> (?:Pinned|Fijada): v([\d.]+)</]); });
  ['index.html', 'es/index.html'].forEach((file) => { marks.push([file, /<h2 id="news">(?:What’s new in|Novedades de) v([\d.]+)</]); });
  // The two versions of package-lock.json, and the ones of "Version pinning"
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
      const page = /<\/h1><span class="docs-badge"[^>]*>(RC\d+)</.exec(read(lang + 'extensions/' + name + '/index.html'));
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
  assert.ok(english.length >= 12, String(english.length));
  for (const file of english) {
    assert.equal(read(file).split('\n').length, read('es/' + file).split('\n').length, file + ': lines');
    assert.deepEqual(tags(file), tags('es/' + file), file);
  }
});

test('Every page can be found: in the sitemap, in the search, and from the other pages', () => {
  const sitemap = Array.from(read('sitemap.xml').matchAll(/<loc>https:\/\/estructura\.okzgn\.com\/([^<]*)<\/loc>/g), (match) => match[1] + 'index.html').sort();
  const documentation = PAGES.filter((file) => read(file).includes('id="docs_nav"'));
  assert.deepEqual(sitemap, documentation.concat('index.html', 'es/index.html').sort());
  assert.ok(documentation.length >= 18, String(documentation.length));
  const searched = /var PAGES = \[([^\]]+)\]/.exec(read('shared/docs.search.js'))[1];
  for (const file of documentation.filter((name) => !name.startsWith('es/'))) {
    assert.ok(searched.includes("'" + file.replace('index.html', '') + "'"), file + ' is not in the search');
    for (const lang of ['', 'es/']) {
      for (const from of documentation.concat('index.html', 'es/index.html').filter((name) => name.startsWith('es/') === !!lang && name !== lang + file)) {
        const links = Array.from(read(from).matchAll(/ href="([^"#:]*)"/g), (match) => path.posix.join(path.posix.dirname(from), match[1], 'index.html'));
        assert.ok(links.includes(lang + file), from + ' does not link to ' + lang + file);
      }
    }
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

test('The HTML of every page is well formed: what opens closes, and no id or attribute is repeated', () => {
  // A browser repairs all of it in silence, and each one in its own way: the page looks right in the one that was tried
  const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
  const TAG = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*)\s*(\/?)>/g;
  const wrong = [];
  for (const file of PAGES.concat('404.html')) {
    const blank = (text) => text.replace(/[^\n]/g, ' ');
    const html = read(file).replace(/<!--[\s\S]*?-->/g, blank).replace(/(<script[^>]*>)([\s\S]*?)(<\/script>)/g, (match, open, code, close) => open + blank(code) + close);
    const opened = [], ids = new Set();
    for (const match of html.matchAll(TAG)) {
      const [tag, closes, name, attributes, closed] = match;
      const place = file + ':' + html.slice(0, match.index).split('\n').length + ' ' + tag.slice(0, 60);
      if (closes) {
        if (opened.pop() !== name) { wrong.push(place + ' (closes another element)'); break; }
        continue;
      }
      const names = Array.from(attributes.matchAll(/\s([^\s"'<>\/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?/g), (attribute) => attribute[1]);
      if (new Set(names).size !== names.length) { wrong.push(place + ' (repeated attribute)'); }
      const id = /\sid="([^"]*)"/.exec(attributes);
      if (id && ids.has(id[1])) { wrong.push(place + ' (repeated id)'); }
      if (id) { ids.add(id[1]); }
      if (!VOID.test(name) && !closed) { opened.push(name); }
    }
    if (opened.length) { wrong.push(file + ': not closed: ' + opened.join(' ')); }
  }
  assert.deepEqual(wrong, []);
});

test('Every page asks for the style sheets that docs.css imports, without waiting for it', () => {
  // Without these preloads the browser only finds them once it has docs.css: one more trip before the first paint
  const imported = Array.from(read('shared/docs.css').matchAll(/@import url\('\.\/([\w.]+)'\)/g), (match) => match[1]);
  assert.ok(imported.length > 3);
  for (const file of PAGES.filter((name) => /shared\/docs\.css"/.test(read(name)))) {
    const preloaded = Array.from(read(file).matchAll(/<link rel="preload" href="[^"]*shared\/([\w.]+)" as="style">/g), (match) => match[1]);
    assert.deepEqual(preloaded, imported, file);
  }
});

test('Every page has a strict policy, and the server adds what a <meta> cannot', () => {
  for (const file of PAGES.concat('404.html')) {
    const policy = Object.fromEntries(/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(read(file))[1].split('; ').map((rule) => [rule.split(' ')[0], rule.split(' ').slice(1)]));
    ['default-src', 'base-uri', 'form-action'].forEach((name) => { assert.deepEqual(policy[name], ["'none'"], file + ': ' + name); });
    // Only files of the site, and two exact addresses of other hosts. The demo of Components needs more
    const components = file.includes('extensions/components/');
    const allowed = /^('self'|https:\/\/cdn\.jsdelivr\.net\/gh\/highlightjs\/cdn-release@[\d.]+\/build\/highlight\.min\.js|https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js\/)$/;
    assert.deepEqual(policy['script-src'].filter((source) => !allowed.test(source)), components ? ['blob:'] : [], file + ': script-src');
    assert.deepEqual(policy['style-src'], components ? ["'self'", "'unsafe-inline'"] : ["'self'"], file + ': style-src');
    assert.deepEqual(policy['connect-src'], ["'self'"], file + ': connect-src');
    // The policy comes before anything that loads a file
    const loads = read(file).search(/<script|<link rel="(?:stylesheet|preload)"|<link href/);
    assert.ok(loads === -1 || read(file).indexOf('http-equiv="Content-Security-Policy"') < loads, file + ': its place');
  }
  const everywhere = /^\/\*\n((?: {2}.+\n)+)/m.exec(read('_headers'))[1];
  ['X-Content-Type-Options: nosniff', 'Access-Control-Allow-Origin: *', "Content-Security-Policy: frame-ancestors 'self'", 'Strict-Transport-Security: max-age='].forEach((header) => {
    assert.ok(everywhere.includes('  ' + header), header);
  });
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
