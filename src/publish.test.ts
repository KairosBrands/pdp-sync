import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kachingBlocks, restorePlan, scopeProblems } from './publish.ts';

test('connector scopes: products, pages and Files are enough, write implies read, any theme scope is a problem', () => {
  const enough = ['write_products', 'write_online_store_pages', 'write_files'];
  assert.deepEqual(scopeProblems(enough), []);
  assert.deepEqual(scopeProblems(['read_products', 'write_products', 'read_online_store_pages', 'write_online_store_pages', 'read_files', 'write_files']), []);
  assert.deepEqual(scopeProblems(['read_files', 'write_files']), ['missing read_products', 'missing write_products', 'missing read_online_store_pages', 'missing write_online_store_pages']);
  assert.deepEqual(scopeProblems([...enough, 'write_themes']), ['has write_themes: the connector must not reach themes']);
  assert.deepEqual(scopeProblems([...enough, 'read_themes']), ['has read_themes: the connector must not reach themes']);
});

test('kaching: an app block and a link to one are both found; a template without Kaching gives nothing', () => {
  const t = `/* header */\n${JSON.stringify({
    sections: {
      main: {
        type: 'main-product',
        blocks: { k: { type: 'shopify://apps/kaching-bundles/blocks/deal/abc' } },
        settings: { btn_url: '#shopify-block-AR__kaching_bundles_app_block_FB' },
      },
    },
    order: ['main'],
  })}`;
  assert.deepEqual(kachingBlocks(t), ['shopify://apps/kaching-bundles/blocks/deal/abc', '#shopify-block-AR__kaching_bundles_app_block_FB']);
  assert.deepEqual(kachingBlocks('{"sections":{"a":{"type":"x"}},"order":["a"]}'), []);
});

test('undo: a page hidden, deleted or re-templated by hand after publish still lets the undo run, and never shows it again', () => {
  const before = { templateSuffix: 'page', status: 'HIDDEN' };
  const after = { templateSuffix: 'knee', status: 'PUBLISHED' };
  // as publish left it: back to before
  assert.deepEqual(restorePlan('page', 'knee', after, before, after).set, before);
  // hidden by hand: template back, stays hidden
  assert.deepEqual(restorePlan('page', 'knee', { templateSuffix: 'knee', status: 'HIDDEN' }, before, after).set, before);
  // a publish that stopped before writing `after` left it shown
  assert.deepEqual(restorePlan('page', 'knee', after, before, undefined).set, before);
  // a product someone set to draft after publish keeps draft, even though it was active before
  const p = restorePlan('product', 'daily', { templateSuffix: 'daily', status: 'DRAFT' }, { templateSuffix: null, status: 'ACTIVE' }, { templateSuffix: 'daily', status: 'ACTIVE' });
  assert.deepEqual(p.set, { templateSuffix: null, status: 'DRAFT' });
  assert.match(p.note, /changed by hand/);
  // nothing to do: already back, deleted, or on another template now
  assert.equal(restorePlan('page', 'knee', before, before, after).set, null);
  assert.equal(restorePlan('page', 'knee', null, before, after).set, null);
  assert.equal(restorePlan('page', 'knee', { templateSuffix: 'contact', status: 'PUBLISHED' }, before, after).set, null);
});
