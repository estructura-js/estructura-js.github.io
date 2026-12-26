// Runs the real SQLite Frontend Worker module inside the test process, with the Node build of the
// official SQLite package and an in-memory database (no OPFS). EXT_ROOT works as in tests/node/_load.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXT_ROOT = process.env.EXT_ROOT ? path.resolve(process.env.EXT_ROOT) : ROOT;
const IMPORT_LINE = "import sqlite3InitModule from './_dependencies/_sqlite/index.mjs';";

// Returns { send, started }: "started" is the message that says whether SQLite could start. "init" is the code of a
// function that takes the place of the one that starts SQLite.
export async function loadWorker(init) {
  const source = fs.readFileSync(path.join(EXT_ROOT, 'extensions/sqlite.frontend/estructura.sqlite.frontend.wasm.worker.js'), 'utf8');
  if (!source.includes(IMPORT_LINE)) {
    throw new Error('The Worker no longer imports SQLite with: ' + IMPORT_LINE + ' (update tests/node/_sqlite-worker.mjs)');
  }
  const nodeBuild = pathToFileURL(path.join(ROOT, 'extensions/sqlite.frontend/_dependencies/_sqlite/node.mjs')).href;
  const code = source.replace(IMPORT_LINE, [
    init ? 'const sqlite3InitModule = ' + init + ';' : "import sqlite3InitModule from '" + nodeBuild + "';",
    'const self = {};',
    'const __out = [];',
    'let __ready;',
    'export const started = new Promise(resolve => { __ready = resolve; });',
    "function postMessage(message) { if (message && !('id' in message)) { __ready(message); } else { __out.push(message); } }",
    'class Blob { constructor(parts) { this.size = parts[0].byteLength; } }'
  ].join('\n')) + '\nexport async function send(data) { await started; const n = __out.length; await processMessage({ data }); return __out[n]; }\n';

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
