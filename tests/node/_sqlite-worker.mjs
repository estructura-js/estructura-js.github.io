// Runs the real SQLite Frontend Worker module inside the test process, with the Node build of the
// official SQLite package and an in-memory database (no OPFS). EXT_ROOT works as in tests/node/_load.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXT_ROOT = process.env.EXT_ROOT ? path.resolve(process.env.EXT_ROOT) : ROOT;
const IMPORT_LINE = "import sqlite3InitModule from './_dependencies/_sqlite/index.mjs';";

export async function loadWorker() {
  const source = fs.readFileSync(path.join(EXT_ROOT, 'extensions/sqlite.frontend/estructura.sqlite.frontend.wasm.worker.js'), 'utf8');
  if (!source.includes(IMPORT_LINE)) {
    throw new Error('The Worker no longer imports SQLite with: ' + IMPORT_LINE + ' (update tests/node/_sqlite-worker.mjs)');
  }
  const nodeBuild = pathToFileURL(path.join(ROOT, 'extensions/sqlite.frontend/_dependencies/_sqlite/node.mjs')).href;
  const code = source.replace(IMPORT_LINE, [
    "import sqlite3InitModule from '" + nodeBuild + "';",
    'const self = {};',
    'const __out = [];',
    'let __ready;',
    'const __readyPromise = new Promise(resolve => { __ready = resolve; });',
    'function postMessage(message) { if (message && message.sqlite) { __ready(); } else { __out.push(message); } }',
    'class Blob { constructor(parts) { this.size = parts[0].byteLength; } }'
  ].join('\n')) + '\nexport async function send(data) { await __readyPromise; const n = __out.length; await processMessage({ data }); return __out[n]; }\n';

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'estructura-worker-'));
  const file = path.join(dir, 'worker.mjs');
  fs.writeFileSync(file, code);
  try {
    return await import(pathToFileURL(file).href);
  }
  finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
