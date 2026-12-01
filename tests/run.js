#!/usr/bin/env node
'use strict';
// Regression tests of the extensions.
//   node tests/run.js            Node tests, then browser tests
//   node tests/run.js node       only the Node tests (node --test tests/node/*.test.*)
//   node tests/run.js browser    only the browser tests (tests/browser/run.js)
// EXT_ROOT=<folder> runs them against the extensions of another copy of the site, for example the
// previous version extracted with "git archive", to confirm that a new test fails there.
const cp = require('node:child_process');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const mode = process.argv[2] || 'all';
let failed = false;

if (mode === 'all' || mode === 'node') {
  const r = cp.spawnSync(process.execPath, ['--test', 'tests/node/*.test.*'], { cwd: ROOT, stdio: 'inherit' });
  failed = failed || r.status !== 0;
}
if (mode === 'all' || mode === 'browser') {
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'browser', 'run.js')].concat(process.argv.slice(3)), { cwd: ROOT, stdio: 'inherit' });
  failed = failed || r.status !== 0;
}
process.exitCode = failed ? 1 : 0;
