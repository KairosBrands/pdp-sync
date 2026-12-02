import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pushErrors } from './shopify.ts';

test('push answer: Shopify\'s refusals are read from the JSON line (the CLI exits 0 with them)', () => {
  // as CLI 4.9.4 printed it on 2 Dec 2026, progress lines after it
  const out = '{"theme":{"id":1,"name":"t","role":"development","warning":"The theme \'t\' was pushed with errors","errors":{"templates/product.knee-support.json":["Invalid value for type in block \'person_20\'. Type must be defined in schema."]}}}\n{"type":"progress","status":"completed"}';
  assert.deepEqual(pushErrors(out), ["Shopify refused templates/product.knee-support.json: Invalid value for type in block 'person_20'. Type must be defined in schema."]);
  assert.deepEqual(pushErrors('{"theme":{"id":1,"name":"t","role":"live"}}\n'), []);
});
