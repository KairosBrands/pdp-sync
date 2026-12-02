// The product step after a push: point the product at the new template and set it Active, through the Admin GraphQL API
// with the store's connector app "PDP Sync" (docs/CONNECTOR-APP.md). The theme itself is never written here.
import { checkoutTest } from './checkout.ts';
import { commitAndPush, readOwned, readRecord, showAt, syncClone, writeRecord, type ProductState, type PushRecord, type Store } from './staging.ts';
import { stripComment } from './rules.ts';

// Latest stable on 2 Dec 2026 (shopify.dev/docs/api/usage/versioning). Revisit each quarter.
const API_VERSION = '2026-10';

type Product = { id: string; handle: string; status: string; templateSuffix: string | null; onlineStoreUrl: string | null };

/** A product write is a write to the selling store: like a live theme write, a person allows it for one command. */
function allowLive(what: string): void {
  if (process.env.PDP_SYNC_ALLOW_LIVE !== '1') throw new Error(`${what} changes a product on the live store. It needs PDP_SYNC_ALLOW_LIVE=1 set by a person for this one command.`);
}

async function adminToken(store: Store): Promise<string> {
  const id = process.env.PDP_SYNC_CLIENT_ID;
  const secret = process.env.PDP_SYNC_CLIENT_SECRET;
  if (!id || !secret) throw new Error('blocked: PDP_SYNC_CLIENT_ID and PDP_SYNC_CLIENT_SECRET are not set (the store\'s connector app "PDP Sync": docs/CONNECTOR-APP.md)');
  const res = await fetch(`https://${store.store}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }),
  });
  const body = (await res.json().catch(() => null)) as { access_token?: unknown; error?: unknown } | null;
  if (body?.error === 'shop_not_permitted') throw new Error(`the app is not in ${store.store}'s own organization: create it from the store's admin (docs/CONNECTOR-APP.md)`);
  if (!res.ok || typeof body?.access_token !== 'string') throw new Error(`the store refused the app credentials (HTTP ${res.status})`);
  return body.access_token;
}

/** The connector app holds products and Files. Any theme scope would let its holder reach the live theme. */
export const APP_SCOPES = ['read_products', 'write_products', 'read_files', 'write_files'] as const;

export function scopeProblems(granted: readonly string[]): string[] {
  const has = (s: string): boolean => granted.includes(s) || (s.startsWith('read_') && granted.includes(`write_${s.slice(5)}`));
  return [
    ...APP_SCOPES.filter((s) => !has(s)).map((s) => `missing ${s}`),
    ...granted.filter((s) => s.includes('themes')).map((s) => `has ${s}: the connector must not reach themes`),
  ];
}

export async function appScopes(store: Store): Promise<string[]> {
  const token = await adminToken(store);
  const d = await gql<{ app: { accessScopes: { handle: string }[] } }>(store, token, '{ app: currentAppInstallation { accessScopes { handle } } }', {});
  return d.app.accessScopes.map((s) => s.handle);
}

async function gql<T>(store: Store, token: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://${store.store}/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await res.json().catch(() => null)) as { data?: T; errors?: unknown } | null;
  if (!res.ok || !body?.data || body.errors) throw new Error(`Admin API call failed (HTTP ${res.status}): ${JSON.stringify(body?.errors ?? body).slice(0, 300)}`);
  return body.data;
}

const FIELDS = 'id handle status templateSuffix onlineStoreUrl';

function isProduct(v: unknown): v is Product {
  const p = v as Record<string, unknown> | null;
  return !!p && typeof p.id === 'string' && typeof p.handle === 'string' && typeof p.status === 'string'
    && (p.templateSuffix === null || typeof p.templateSuffix === 'string') && (p.onlineStoreUrl === null || typeof p.onlineStoreUrl === 'string');
}

async function findProduct(store: Store, token: string, handle: string): Promise<Product> {
  const d = await gql<{ product: unknown }>(store, token, `query ($identifier: ProductIdentifierInput!) { product: productByIdentifier(identifier: $identifier) { ${FIELDS} } }`, { identifier: { handle } });
  if (!isProduct(d.product)) throw new Error(`no product with handle "${handle}" on ${store.store}`);
  return d.product;
}

async function updateProduct(store: Store, token: string, id: string, state: ProductState): Promise<Product> {
  const d = await gql<{ productUpdate: { product: unknown; userErrors: { field: string[] | null; message: string }[] } }>(store, token,
    `mutation ($product: ProductUpdateInput!) { productUpdate(product: $product) { product { ${FIELDS} } userErrors { field message } } }`,
    { product: { id, templateSuffix: state.templateSuffix, status: state.status } });
  const errs = d.productUpdate.userErrors;
  if (errs.length) throw new Error(`Shopify refused the product update: ${errs.map((e) => `${(e.field ?? []).join('.')} ${e.message}`).join('; ')}`);
  if (!isProduct(d.productUpdate.product)) throw new Error('productUpdate returned no product');
  return d.productUpdate.product;
}

/**
 * Kaching in a template: app blocks typed "shopify://apps/<kaching app>/blocks/..." and links to one
 * ("#shopify-block-..._kaching_bundles_app_block_..."). No theme on the pilot store holds a Kaching block, so the exact type
 * string is unverified; any value naming Kaching counts. Kaching has no API for deals.
 */
export function kachingBlocks(templateJson: string): string[] {
  const found = new Set<string>();
  const walk = (n: unknown): void => {
    if (typeof n === 'string' && /kaching/i.test(n)) found.add(n);
    else if (n !== null && typeof n === 'object') for (const v of Object.values(n)) walk(v);
  };
  walk(JSON.parse(stripComment(templateJson)));
  return [...found];
}

export async function publish(store: Store, pushId: string, handle: string, at?: string): Promise<boolean> {
  allowLive('publish');
  const dir = syncClone(store, at);
  const record = readRecord(dir, pushId);
  if (!record.verified) throw new Error(`${pushId} is not a verified push`);
  if (record.rolledBack) throw new Error(`${pushId} was rolled back`);
  if (record.themeRole !== 'live' || record.themeId !== store.liveThemeId) throw new Error(`${pushId} went to theme ${record.themeId} (${record.themeRole}), not live ${store.liveThemeId}: a live product may only point at a template that is on live`);
  // The same bar rollback sets: the template is a builder file, and this push uploaded it.
  if (!readOwned(dir)[record.template] || ![...record.added, ...record.updated].some((f) => f.path === record.template)) {
    throw new Error(`${pushId} did not push ${record.template} as a builder file`);
  }
  if (record.product) throw new Error(`${pushId} was already published to ${record.product.handle}; roll back first to publish elsewhere`);
  const m = /^templates\/product\.([\w-]+)\.json$/.exec(record.template);
  if (!m?.[1]) throw new Error(`${record.template} is not a product template`);
  const suffix = m[1];
  const token = await adminToken(store);
  const product = await findProduct(store, token, handle);
  // The earlier state is committed before the product changes, so a rollback can always put it back.
  record.product = { handle, id: product.id, before: { templateSuffix: product.templateSuffix, status: product.status }, at: new Date().toISOString() };
  writeRecord(dir, record);
  commitAndPush(dir, store, `pdp-sync publish ${pushId}: ${handle} before`);
  const after = await updateProduct(store, token, product.id, { templateSuffix: suffix, status: 'ACTIVE' });
  record.product.after = { templateSuffix: after.templateSuffix, status: after.status };
  // Committed before the checkout test, so a test that crashes cannot leave a record rollback refuses.
  writeRecord(dir, record);
  commitAndPush(dir, store, `pdp-sync publish ${pushId}: ${handle} after`);
  console.log(`product ${handle}: template suffix ${product.templateSuffix ?? '(default)'} -> ${after.templateSuffix}, status ${product.status} -> ${after.status}`);
  if (!after.onlineStoreUrl) console.log(`WARNING: ${handle} has no Online Store URL: it is not on the Online Store sales channel, so the page will not show`);
  const template = showAt(dir, record.stagingCommit, record.template);
  const kaching = template ? kachingBlocks(template.toString('utf8')) : [];
  const url = `https://${store.domain}/products/${handle}`;
  const test = await checkoutTest(store, url);
  record.checkout = { url, landed: test.landed, result: test.result, why: test.why, cartCleared: test.cartCleared, at: test.at };
  record.kaching = kaching.length
    ? `template names Kaching (${kaching.join(', ')}); widget ${test.kachingWidget ? 'shows' : 'does NOT show'} on the live page. MANUAL: add ${handle} to its deal in the Kaching app (Kaching has no API for deals)`
    : 'template has no Kaching block';
  writeRecord(dir, record);
  commitAndPush(dir, store, `pdp-sync publish ${pushId}: ${handle} checkout ${test.result}`);
  console.log(`kaching: ${record.kaching}`);
  console.log(`checkout test: ${test.result.toUpperCase()}: landed on ${test.landed}; ${test.why}; cart ${test.cartCleared ? 'cleared' : 'NOT CLEARED'}`);
  return test.result !== 'fail' && test.cartCleared;
}

/**
 * Rollback step 1: the product back to its suffix and status from before publish. Safe to run again: a product already back
 * is left alone. Only a product that still points at this push's template, as publish left it, is changed; anything else
 * (someone edited it, or the record is not what it says) a person decides.
 */
export async function restoreProduct(store: Store, record: PushRecord): Promise<void> {
  if (!record.product) return;
  allowLive('rollback of a published push');
  const { handle, id, before } = record.product;
  const token = await adminToken(store);
  const now = await findProduct(store, token, handle);
  if (now.id !== id) throw new Error(`product ${handle} is not the product publish changed; nothing rolled back`);
  if (now.templateSuffix === before.templateSuffix && now.status === before.status) return;
  const suffix = /^templates\/product\.([\w-]+)\.json$/.exec(record.template)?.[1];
  // A publish that stopped before writing `after` left the product on this template, Active.
  const expected = record.product.after ?? { templateSuffix: suffix ?? null, status: 'ACTIVE' };
  if (!suffix || now.templateSuffix !== suffix || now.templateSuffix !== expected.templateSuffix || now.status !== expected.status) {
    throw new Error(`product ${handle} is not as publish left it (now suffix ${now.templateSuffix ?? '(default)'}, status ${now.status}); nothing rolled back`);
  }
  await updateProduct(store, token, id, before);
}
