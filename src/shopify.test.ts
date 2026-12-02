import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pushErrors, readTheme, tempDir } from './shopify.ts';

test('readTheme refuses a symbolic link (it would upload the bytes of whatever it points at)', (t) => {
  const dir = tempDir('test');
  try {
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.writeFileSync(path.join(dir, 'secret.env'), 'TOKEN=x');
    try {
      fs.symlinkSync(path.join(dir, 'secret.env'), path.join(dir, 'assets', 'data.js'), 'file');
    } catch {
      t.skip('this machine does not let a normal user make symbolic links');
      return;
    }
    assert.throws(() => readTheme(dir), /assets\/data\.js is a symbolic link/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('push answer: Shopify\'s refusals are read from the JSON line (the CLI exits 0 with them)', () => {
  // as CLI 4.9.4 printed it on 2 Dec 2026, progress lines after it
  const out = '{"theme":{"id":1,"name":"t","role":"development","warning":"The theme \'t\' was pushed with errors","errors":{"templates/product.knee-support.json":["Invalid value for type in block \'person_20\'. Type must be defined in schema."]}}}\n{"type":"progress","status":"completed"}';
  assert.deepEqual(pushErrors(out), ["Shopify refused templates/product.knee-support.json: Invalid value for type in block 'person_20'. Type must be defined in schema."]);
  assert.deepEqual(pushErrors('{"theme":{"id":1,"name":"t","role":"live"}}\n'), []);
});
