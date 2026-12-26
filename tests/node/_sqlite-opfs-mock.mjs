// Runs the real SQLite Frontend Worker module inside the test process, like _sqlite-worker.mjs, and also exposes
// writeToOpfs(), which copies a database to the origin private file system (OPFS). OPFS is simulated in memory:
// navigator.storage is a mock that records every call, locks a file while it has an open access handle (as browsers
// do) and fails at the steps listed in opfs.fail. EXT_ROOT works as in tests/node/_load.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXT_ROOT = process.env.EXT_ROOT ? path.resolve(process.env.EXT_ROOT) : ROOT;
const IMPORT_LINE = "import sqlite3InitModule from './_dependencies/_sqlite/index.mjs';";

// Steps that can fail (add them to opfs.fail):
//   'write'        write() throws QuotaExceededError
//   'short-write'  write() writes only half of the bytes
//   'truncate'     truncate() throws
//   'flush'        flush() throws
//   'removeEntry'  removeEntry() rejects
//   'space'        a file cannot grow: write() and truncate() throw QuotaExceededError, as in Chrome
//   'space-firefox'  the same as in Firefox: write() writes a part, and truncate() throws an error without message
export function createOpfs() {
  const log = [];
  const fail = new Set();
  const files = new Map(); // name -> { data: Uint8Array, locked: boolean }

  // For the steps 'space' and 'space-firefox': "size" is the one that the file would have
  function noSpace(file, size) {
    if (size > file.data.length && fail.has('space')) {
      throw new DOMException('No space available for this operation.', 'QuotaExceededError');
    }
    return size > file.data.length && fail.has('space-firefox');
  }

  function accessHandle(file) {
    let open = true;
    return {
      getSize() {
        log.push('getSize');
        return file.data.length;
      },
      read(buffer, options) {
        log.push('read');
        const at = options && options.at ? options.at : 0;
        const bytes = file.data.subarray(at, at + buffer.byteLength);
        new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength).set(bytes);
        return bytes.length;
      },
      write(buffer, options) {
        log.push('write');
        if (fail.has('write')) {
          throw new DOMException('The storage quota has been exceeded.', 'QuotaExceededError');
        }
        const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
        const at = options && options.at ? options.at : 0;
        const count = noSpace(file, at + bytes.length) || fail.has('short-write') ? Math.floor(bytes.length / 2) : bytes.length;
        const data = new Uint8Array(Math.max(file.data.length, at + count));
        data.set(file.data);
        data.set(bytes.subarray(0, count), at);
        file.data = data;
        return count;
      },
      truncate(size) {
        log.push('truncate');
        if (fail.has('truncate')) {
          throw new DOMException('Truncate failed.', 'InvalidStateError');
        }
        if (noSpace(file, size)) {
          throw new DOMException('', 'NS_ERROR_FILE_NO_DEVICE_SPACE');
        }
        const data = new Uint8Array(size);
        data.set(file.data.subarray(0, size));
        file.data = data;
      },
      flush() {
        log.push('flush');
        if (fail.has('flush')) {
          throw new DOMException('Flush failed.', 'InvalidStateError');
        }
      },
      close() {
        log.push('close');
        if (open) {
          open = false;
          file.locked = false;
        }
      }
    };
  }

  const directory = {
    getFileHandle(name, options) {
      log.push('getFileHandle');
      if (!files.has(name)) {
        if (!(options && options.create)) {
          return Promise.reject(new DOMException('File not found.', 'NotFoundError'));
        }
        files.set(name, { data: new Uint8Array(0), locked: false });
      }
      return Promise.resolve({
        createSyncAccessHandle() {
          log.push('createSyncAccessHandle');
          const file = files.get(name);
          if (!file) {
            return Promise.reject(new DOMException('File not found.', 'NotFoundError'));
          }
          if (file.locked) {
            return Promise.reject(new DOMException('Access handle already open.', 'NoModificationAllowedError'));
          }
          file.locked = true;
          return Promise.resolve(accessHandle(file));
        }
      });
    },
    removeEntry(name) {
      log.push('removeEntry');
      const file = files.get(name);
      if (!file) {
        return Promise.reject(new DOMException('File not found.', 'NotFoundError'));
      }
      if (file.locked) {
        return Promise.reject(new DOMException('The file has an open access handle.', 'NoModificationAllowedError'));
      }
      if (fail.has('removeEntry')) {
        return Promise.reject(new DOMException('Remove failed.', 'InvalidModificationError'));
      }
      files.delete(name);
      return Promise.resolve();
    }
  };

  return {
    log,
    fail,
    files,
    storage: {
      getDirectory() {
        log.push('getDirectory');
        return Promise.resolve(directory);
      }
    }
  };
}

// Returns { send, writeToOpfs, sqlite, opfs } once SQLite is initialized: send() as in _sqlite-worker.mjs, the
// Worker's own writeToOpfs(), a function that returns the Worker's SQLite module, and the OPFS mock used as
// navigator.storage.
export async function loadOpfsWorker() {
  const source = fs.readFileSync(path.join(EXT_ROOT, 'extensions/sqlite.frontend/estructura.sqlite.frontend.wasm.worker.js'), 'utf8');
  if (!source.includes(IMPORT_LINE)) {
    throw new Error('The Worker no longer imports SQLite with: ' + IMPORT_LINE + ' (update tests/node/_sqlite-opfs-mock.mjs)');
  }
  if (!/\bfunction writeToOpfs\s*\(/.test(source)) {
    throw new Error('The Worker no longer defines writeToOpfs() (update tests/node/_sqlite-opfs-mock.mjs)');
  }
  const nodeBuild = pathToFileURL(path.join(ROOT, 'extensions/sqlite.frontend/_dependencies/_sqlite/node.mjs')).href;
  const code = source.replace(IMPORT_LINE, [
    "import sqlite3InitModule from '" + nodeBuild + "';",
    'const self = {};',
    'const __out = [];',
    'let __ready;',
    'const __readyPromise = new Promise(resolve => { __ready = resolve; });',
    'function postMessage(message) { if (message && message.sqlite) { __ready(); } else { __out.push(message); } }',
    'class Blob { constructor(parts) { this.size = parts[0].byteLength; } }',
    'let __storage = null;',
    'const navigator = { get storage() { return __storage; } };'
  ].join('\n')) + [
    '',
    'export async function send(data) { await __readyPromise; const n = __out.length; await processMessage({ data }); return __out[n]; }',
    'export function whenReady() { return __readyPromise; }',
    'export function setStorage(storage) { __storage = storage; }',
    'export function getSqlite() { return sqlite; }',
    'export { writeToOpfs };',
    ''
  ].join('\n');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'estructura-worker-'));
  const file = path.join(dir, 'worker.mjs');
  fs.writeFileSync(file, code);
  let worker;
  try {
    worker = await import(pathToFileURL(file).href);
  }
  finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const opfs = createOpfs();
  worker.setStorage(opfs.storage);
  await worker.whenReady();
  return { send: worker.send, writeToOpfs: worker.writeToOpfs, sqlite: worker.getSqlite, opfs };
}
