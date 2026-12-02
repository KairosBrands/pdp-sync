import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readRecord } from './staging.ts';
import { tempDir } from './shopify.ts';

test('push record: the published product or page must match the template kind', () => {
  const dir = tempDir('test');
  try {
    const git = (...a: string[]): string => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' });
    git('init', '-q');
    const write = (id: string, template: string, gid: string, status: string): void => {
      fs.mkdirSync(path.join(dir, '.page-clone', 'pushes'), { recursive: true });
      const product = { handle: 'h', id: gid, before: { templateSuffix: null, status }, at: 'now' };
      const record = { id, store: 's', themeId: 1, themeRole: 'live', template, by: 'b', at: 'now', stagingCommit: 'a'.repeat(40), added: [], updated: [], verified: true, problems: [], product };
      fs.writeFileSync(path.join(dir, '.page-clone', 'pushes', `${id}.json`), JSON.stringify(record));
      git('add', '-A');
      git('commit', '-q', '-m', `pdp-sync publish ${id}: h before`);
    };
    write('p1', 'templates/page.reasons.json', 'gid://shopify/Page/12', 'HIDDEN');
    assert.equal(readRecord(dir, 'p1').product?.before.status, 'HIDDEN');
    write('p2', 'templates/page.reasons.json', 'gid://shopify/Product/12', 'HIDDEN');
    assert.throws(() => readRecord(dir, 'p2'), /bad product\.id/);
    write('p3', 'templates/product.daily.json', 'gid://shopify/Product/12', 'PUBLISHED');
    assert.throws(() => readRecord(dir, 'p3'), /bad product\.before/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
