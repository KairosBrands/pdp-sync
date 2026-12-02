import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeLanding } from './checkout.ts';

const store = { key: 'ripping', domain: 'wellnessplanned.com', checkoutHost: 'wellnessplanned.com' };
const cart = 'https://wellnessplanned.com/cart';
const judge = (to: string, s: Parameters<typeof judgeLanding>[2] = store): string => {
  const r = judgeLanding(new URL(to), cart, s);
  return `${r.result}: ${r.why}`;
};

test('checkout landing: only Shopify\'s checkout path on the storefront host passes', () => {
  // as the test landed on 2 Dec 2026
  assert.match(judge('https://wellnessplanned.com/checkouts/cn/hWN1abcdefghijklmnop/en-us'), /^pass/);
  assert.match(judge('https://www.wellnessplanned.com/checkouts/cn/x'), /^pass/);
  assert.match(judge(cart), /^fail: the checkout button did not leave the page/);
  assert.match(judge('https://wellnessplanned.com/products/tredix'), /^fail: .*not Shopify's checkout/);
  assert.match(judge('https://checkout.reign.example/c/1'), /^fail: expected wellnessplanned\.com, landed on checkout\.reign\.example/);
  assert.match(judge('https://wellnessplanned.com/checkouts/cn/x', { ...store, checkoutHost: null }), /^unconfirmed/);
});

test('checkout landing: a checkout on another host passes on that host, whatever the path', () => {
  const reign = { ...store, checkoutHost: 'reign.example' };
  assert.match(judge('https://pay.reign.example/session/1', reign), /^pass/);
  assert.match(judge('https://wellnessplanned.com/checkouts/cn/x', reign), /^fail: expected reign\.example/);
});
