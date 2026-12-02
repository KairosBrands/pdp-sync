import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseThemeList, pushErrors, readTheme, tempDir } from './shopify.ts';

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

test('push answer, CLI 4.x: Shopify\'s refusals are read from the JSON line (the CLI exits 0 with them)', () => {
  // as CLI 4.9.4 printed it on 2 Dec 2026, progress lines after it
  const out = '{"theme":{"id":1,"name":"t","role":"development","warning":"The theme \'t\' was pushed with errors","errors":{"templates/product.knee-support.json":["Invalid value for type in block \'person_20\'. Type must be defined in schema."]}}}\n{"type":"progress","status":"completed"}';
  assert.deepEqual(pushErrors(out, '/tmp/x'), ["Shopify refused templates/product.knee-support.json: Invalid value for type in block 'person_20'. Type must be defined in schema."]);
  assert.deepEqual(pushErrors('{"theme":{"id":1,"name":"t","role":"live"}}\n', '/tmp/x'), []);
});

test('push answer, CLI 5.x: indented JSON with issues under absolute paths; a skipped push is a problem', () => {
  // the shape of ThemePushJsonResult in Shopify/cli main on 2 Dec 2026, printed with JSON.stringify(_, null, 2)
  const dir = path.join(os.tmpdir(), 'pdp-sync-push-abc');
  const theme = { id: '1', name: 't', role: 'live', storeDomain: 's.myshopify.com', editorUrl: null, previewUrl: null };
  const answer = { status: 'partial', changed: true, theme, issues: [{ filePath: path.join(dir, 'templates', 'page.reasons.json'), message: 'Invalid block' }] };
  assert.deepEqual(pushErrors(`Upload complete\n${JSON.stringify(answer, null, 2)}\n`, dir), ['Shopify refused templates/page.reasons.json: Invalid block']);
  assert.deepEqual(pushErrors(JSON.stringify({ ...answer, status: 'success', issues: [] }, null, 2), dir), []);
  assert.deepEqual(pushErrors(JSON.stringify({ status: 'skipped', reason: 'unsafe-directory' }, null, 2), dir), ['the CLI skipped the push: the folder did not look like a theme']);
});

test('theme list: CLI 4.x array with numeric ids and CLI 5.x {"themes"} with digit-string ids give the same themes', () => {
  const want = [{ id: 169402269942, name: 'NVGD_Harron_2026-12-01', role: 'live' }];
  assert.deepEqual(parseThemeList('[{"id":169402269942,"name":"NVGD_Harron_2026-12-01","role":"live","processing":false}]'), want);
  const v5 = JSON.stringify({ themes: [{ id: '169402269942', name: 'NVGD_Harron_2026-12-01', role: 'live', processing: false }] }, null, 2);
  assert.deepEqual(parseThemeList(`a newer CLI is available\n${v5}`), want);
  assert.throws(() => parseThemeList(JSON.stringify({ themes: [{ id: 'gid://shopify/OnlineStoreTheme/1', name: 'x', role: 'live' }] })), /unexpected entry/);
  assert.throws(() => parseThemeList('no json here'), /no list/);
});
