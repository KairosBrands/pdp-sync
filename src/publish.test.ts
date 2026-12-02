import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kachingBlocks } from './publish.ts';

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
