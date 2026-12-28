// The SQLite that the browser loads, in Node.js: fetch() does not read files, so its .wasm is taken from the disk, and
// OPFS, which needs a browser, is turned off
import fs from 'node:fs';
import sqlite3InitModule from '../../extensions/sqlite.frontend/_dependencies/_sqlite/index.mjs';

const nativeFetch = globalThis.fetch;
globalThis.fetch = function (url, options) {
  if (!String(url).startsWith('file:')) { return nativeFetch(url, options); }
  return Promise.resolve(new Response(fs.readFileSync(new URL(url)), { headers: { 'Content-Type': 'application/wasm' } }));
};

// One at a time: SQLite deletes its options when it starts
let previous = Promise.resolve();
export default function () {
  previous = previous.then(function () {
    globalThis.sqlite3ApiConfig = { disable: { vfs: { opfs: true, 'opfs-vfs': true, 'opfs-wl': true } } };
    return sqlite3InitModule();
  });
  return previous;
}
