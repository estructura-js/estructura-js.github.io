// SQLite Frontend Worker: SQLite cannot start (without WebAssembly, for example)
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWorker } from './_sqlite-worker.mjs';

test('REP-3: if SQLite cannot start, the page and each of its requests receive the message of that error', async () => {
  for (const [reason, text] of [["new Error('no WebAssembly')", 'no WebAssembly'], ["'aborted'", 'aborted'], ['undefined', 'undefined']]) {
    const worker = await loadWorker('() => Promise.reject(' + reason + ')');
    assert.deepEqual(await worker.started, { error: text });
    for (const request of [{ id: 1, db: 'a.db' }, { id: 2, sql: 'SELECT 1' }]) {
      assert.deepEqual({ ...await worker.send(request) }, { id: request.id, error: text });
    }
  }
});
