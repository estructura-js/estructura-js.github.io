#!/usr/bin/env node
'use strict';
// Browser regression tests. Serves the site and every tests/browser/*.html page, opens each page in a
// headless browser (Chrome or Edge) and collects the checks that the page posts back.
//   node tests/browser/run.js [filter]   filter: part of the page name ("examples": the example apps and demos)
// The browser comes from CHROME_PATH, which can also be the one of Firefox, or the usual install folders; without one
// the run fails.
// A second server on another port acts as a foreign origin (redirect and allowedOrigins tests).
// A folder answers with its index.html, as the static host does (without the final slash, after a redirect).
// EXT_ROOT=<folder> serves the extensions from another copy of the site (see tests/run.js).
// SITE_ROOT=<folder> serves everything but /test/ from another copy of the site, for example the previous version,
// to confirm that a new test of the examples or the pages fails there; with EXT_ROOT too, /extensions/ comes from
// EXT_ROOT.
// BROWSER_TEST_DEBUG=1 logs every request and the browser console.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '..', '..');
const SITE_ROOT = process.env.SITE_ROOT ? path.resolve(process.env.SITE_ROOT) : ROOT;
const EXT_ROOT = process.env.EXT_ROOT ? path.resolve(process.env.EXT_ROOT) : SITE_ROOT;
const PAGE_TIMEOUT = 180000;
// SQLite Frontend creates its Worker with an address relative to the page: its test page is served from this folder
const ISOLATED = '/extensions/sqlite.frontend/';
const DEBUG = !!process.env.BROWSER_TEST_DEBUG;
const TYPES = {
  '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf'
};

// Firefox reads its options from a file of the profile: without its welcome pages, its updates and its reports
const FIREFOX_OPTIONS = {
  'app.update.disabledForTesting': true, 'browser.aboutwelcome.enabled': false, 'browser.shell.checkDefaultBrowser': false,
  'datareporting.policy.dataSubmissionEnabled': false, 'extensions.update.enabled': false, 'toolkit.telemetry.enabled': false
};

// JS of the made-up components served under /c/<name>/; any other name records that it ran
const COMPONENT_JS = {
  syntax: 'var x = ;',
  syntaxNoFallback: 'var x = ;',
  frozen: "throw Object.freeze(new Error('frozen'));",
  domException: "document.querySelector('##');",
  throws: "throw new Error('boom');",
  throwsText: "throw 'text';",
  throwsNoText: 'throw Object.create(null);',
  throwsUnreadable: 'var made = Proxy.revocable({}, {}); made.revoke(); throw made.proxy;',
  throwsObject: 'throw { code: 42 };',
  scans: 'window.__scan();',
  slow200Throws: "throw new Error('boom');"
};

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  return candidates.find((candidate) => candidate && fs.existsSync(candidate));
}

// Each resource of a component named "slow..." answers late: "slow" followed by digits waits that many
// milliseconds (slow300A), and any other "slow" name 600 ms. Used to act while a component is loading.
function componentDelay(name) {
  const match = /^slow(\d*)/.exec(name);
  return match ? (Number(match[1]) || 600) : 0;
}

function componentResource(name, file) {
  if (file === '.js') {
    const key = JSON.stringify(name);
    return { type: TYPES['.js'], body: COMPONENT_JS[name] || 'window.__ran = window.__ran || {}; window.__ran[' + key + '] = (window.__ran[' + key + '] || 0) + 1;' };
  }
  // A "dual..." component holds a child component named "inner_" + name (for nodes that are also coordinators)
  if (file === '.html') { return { type: TYPES['.html'], body: /^dual/.test(name) ? '<div data-e-component="inner_' + name + '"></div>' : '<b>' + name + '</b>' }; }
  return { type: TYPES['.css'], body: '/* ' + name + ' */' };
}

// The rules of "_headers", as Cloudflare applies them: "*" stands for any text, every rule that matches adds its
// headers, and one that is set twice has both values. The tests of the pages run with the headers of production.
function readHeaders(file) {
  const rules = [];
  fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((line) => {
    if (/^\s*(#|$)/.test(line)) { return; }
    if (/^\S/.test(line)) { rules.push({ path: new RegExp('^' + line.trim().split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$'), headers: [] }); return; }
    rules[rules.length - 1].headers.push(/^\s+([^:\s]+):\s*(.*?)\s*$/.exec(line).slice(1));
  });
  return (pathname) => {
    const headers = {};
    rules.filter((rule) => rule.path.test(pathname)).forEach((rule) => rule.headers.forEach(([name, value]) => { headers[name] = headers[name] ? headers[name] + ', ' + value : value; }));
    return headers;
  };
}
const headersOf = readHeaders(path.join(SITE_ROOT, '_headers'));

function createServer(onResult, getForeignOrigin) {
  // The JS of a component named "once..." fails the first time that it is requested
  const failedOnce = new Set();
  return http.createServer((req, res) => {
    let url, pathname;
    try {
      url = new URL(req.url, 'http://localhost');
      pathname = decodeURIComponent(url.pathname);
    }
    catch (e) {}
    // An address that cannot be read ("/%"), or that is of no file ("/%00"): an exception here would end the tests
    if (!pathname || pathname.includes('\0')) { res.writeHead(400); res.end(); return; }
    if (DEBUG) { console.log('# ' + req.method + ' ' + req.headers.host + pathname); }
    if (req.method === 'POST' && pathname === '/result') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => { res.end('ok'); onResult(body); });
      return;
    }
    // /c/<name>/, and /h/<name>/<HTML in base64url>/: a component whose HTML is given by the page (e.g., nested coordinators)
    let match = /^\/(?:c\/([\w-]+)|h\/([\w-]+)\/([\w-]+))\/(\.js|\.html|\.css)$/.exec(pathname);
    if (match) {
      const name = match[1] || match[2], file = match[4];
      if (/^once/.test(name) && file === '.js' && !failedOnce.has(name)) {
        failedOnce.add(name);
        res.writeHead(503, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      const resource = componentResource(name, file);
      if (match[3] && file === '.html') { resource.body = Buffer.from(match[3], 'base64url').toString('utf8'); }
      const send = () => {
        if (res.destroyed) { return; }
        res.writeHead(200, { 'Content-Type': resource.type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
        res.end(resource.body);
      };
      const delay = componentDelay(name);
      if (delay) { setTimeout(send, delay); } else { send(); }
      return;
    }
    match = /^\/redir\/([\w-]+)\/(\.js|\.html|\.css)$/.exec(pathname);
    if (match && getForeignOrigin) {
      res.writeHead(302, { Location: getForeignOrigin() + '/c/' + match[1] + '/' + match[2] });
      res.end();
      return;
    }
    if (pathname.includes('..')) { res.writeHead(400); res.end(); return; }
    let file = pathname.startsWith('/test/') ? path.join(HERE, pathname.slice(6))
      : pathname === ISOLATED + 'sqlite.html' ? path.join(HERE, 'sqlite.html')
      : pathname.startsWith('/extensions/') ? path.join(EXT_ROOT, pathname)
      : path.join(SITE_ROOT, pathname);
    fs.stat(file, (statError, stat) => {
      if (!statError && stat.isDirectory()) {
        if (!pathname.endsWith('/')) { res.writeHead(301, { Location: url.pathname + '/' + url.search }); res.end(); return; }
        file = path.join(file, 'index.html');
      }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        const headers = Object.assign({ 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }, headersOf(pathname));
        // Pages named *-csp.html run under a policy that blocks blob: scripts (the inline fallback path)
        if (/-csp\.html$/.test(file)) { headers['Content-Security-Policy'] = "script-src 'self' 'unsafe-inline'"; }
        res.writeHead(200, headers);
        res.end(data);
      });
    });
  });
}

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port)));
}

function stopBrowser(child) {
  try {
    if (process.platform === 'win32') { cp.execSync('taskkill /PID ' + child.pid + ' /T /F', { stdio: 'ignore' }); }
    else { process.kill(-child.pid, 'SIGKILL'); }
  } catch (e) {}
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// On Windows the profile stays locked for a moment after the browser is killed: retry for a few seconds
async function removeProfile(dir) {
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return true;
    }
    catch (e) {
      await wait(250);
    }
  }
  return false;
}

// The profiles that could not be removed after their page: they are tried again at the end
const leftProfiles = [];

async function runPage(browser, page) {
  let resolveBody;
  const body = new Promise((resolve) => { resolveBody = resolve; });
  let foreignOrigin = '';
  const main = createServer((text) => resolveBody(text), () => foreignOrigin);
  const foreign = createServer(() => {}, null);
  const mainOrigin = await listen(main);
  foreignOrigin = await listen(foreign);

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'estructura-browser-'));
  const url = mainOrigin + (page === 'sqlite.html' ? ISOLATED : '/test/') + page + '?other=' + encodeURIComponent(foreignOrigin);
  // Without its default extensions and components, which it would download for every new profile, leaving some of the
  // files in the temporary folder. gc(): for the tests that check that something is not kept in memory.
  let args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-default-apps', '--disable-component-update', '--js-flags=--expose-gc', '--user-data-dir=' + profile];
  if (DEBUG) { args.push('--enable-logging=stderr', '--v=0'); }
  if (/firefox(\.exe)?$/i.test(browser)) {
    args = ['-headless', '-no-remote', '-profile', profile];
    fs.writeFileSync(path.join(profile, 'user.js'), Object.keys(FIREFOX_OPTIONS).map((name) => 'user_pref("' + name + '", ' + FIREFOX_OPTIONS[name] + ');\n').join(''));
  }
  const child = cp.spawn(browser, args.concat(url), { stdio: DEBUG ? 'inherit' : 'ignore', detached: process.platform !== 'win32' });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const timer = setTimeout(() => resolveBody(JSON.stringify({ fatal: 'no result after ' + PAGE_TIMEOUT + ' ms' })), PAGE_TIMEOUT);

  const text = await body;
  clearTimeout(timer);
  stopBrowser(child);
  await Promise.race([exited, wait(5000)]);
  for (const server of [main, foreign]) {
    if (server.closeAllConnections) { server.closeAllConnections(); }
    server.close();
  }
  if (!(await removeProfile(profile))) { leftProfiles.push(profile); }

  try { return JSON.parse(text); }
  catch (e) { return { fatal: 'unreadable result: ' + text.slice(0, 200) }; }
}

(async () => {
  const filter = process.argv[2] || '';
  const pages = fs.readdirSync(HERE).filter((name) => name.endsWith('.html') && name.includes(filter)).sort();
  const browser = findBrowser();
  if (!browser) {
    // A failure: otherwise a deployment, or the automatic checks, would go on without these tests
    console.log('not ok - no Chrome or Edge found (set CHROME_PATH). The Node tests alone: npm run test:node');
    process.exitCode = 1;
    return;
  }
  let passed = 0;
  let failed = 0;
  for (const page of pages) {
    const result = await runPage(browser, page);
    if (result.fatal) {
      failed++;
      console.log('not ok - ' + page + ': ' + result.fatal);
      continue;
    }
    for (const check of result.cases) {
      if (check.ok) { passed++; console.log('ok - ' + page + ' > ' + check.name); }
      else { failed++; console.log('not ok - ' + page + ' > ' + check.name + (check.detail ? '\n  # ' + check.detail : '')); }
    }
  }
  for (const profile of leftProfiles) {
    if (!(await removeProfile(profile))) { console.log('# could not remove the temporary browser profile ' + profile); }
  }
  console.log('# browser: ' + passed + ' passed, ' + failed + ' failed');
  process.exitCode = failed ? 1 : 0;
})();
