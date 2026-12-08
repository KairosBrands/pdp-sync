// The step after a push: point the product (or page) at the new template and make it visible, through the Admin GraphQL
// API with the store's connector app "PDP Sync" (docs/CONNECTOR-APP.md). The theme itself is never written here.
import { checkoutTest } from './checkout.ts';
import { commitAndPush, readOwned, readRecord, showAt, syncClone, writeRecord, type ProductState, type PushRecord, type Store } from './staging.ts';
import { stripComment } from './rules.ts';

// Latest stable on 2 Dec 2026 (shopify.dev/docs/api/usage/versioning). Revisit each quarter.
const API_VERSION = '2026-10';

/** A product, or a page. A page's status is PUBLISHED or HIDDEN; a product's is Shopify's (ACTIVE, DRAFT, ...). */
type Target = { id: string; handle: string; status: string; templateSuffix: string | null; onlineStoreUrl: string | null };
type Kind = 'product' | 'page';

const TEMPLATE = /^templates\/(product|page)\.([\w-]+)\.json$/;
const SHOWN: Record<Kind, string> = { product: 'ACTIVE', page: 'PUBLISHED' };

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

/** The connector app holds products, pages and Files. Any theme scope would let its holder reach the live theme. */
export const APP_SCOPES = ['read_products', 'write_products', 'read_online_store_pages', 'write_online_store_pages', 'read_files', 'write_files'] as const;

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

const PRODUCT_FIELDS = 'id handle status templateSuffix onlineStoreUrl';
const PAGE_FIELDS = 'id handle isPublished templateSuffix';

/** Validates a product or page from the API and gives it one shape. */
function target(kind: Kind, v: unknown): Target | null {
  const p = v as Record<string, unknown> | null;
  if (!p || typeof p.id !== 'string' || typeof p.handle !== 'string' || !(p.templateSuffix === null || typeof p.templateSuffix === 'string')) return null;
  if (kind === 'page') return typeof p.isPublished === 'boolean' ? { id: p.id, handle: p.handle, status: p.isPublished ? 'PUBLISHED' : 'HIDDEN', templateSuffix: p.templateSuffix, onlineStoreUrl: null } : null;
  if (typeof p.status !== 'string' || !(p.onlineStoreUrl === null || typeof p.onlineStoreUrl === 'string')) return null;
  return { id: p.id, handle: p.handle, status: p.status, templateSuffix: p.templateSuffix, onlineStoreUrl: p.onlineStoreUrl };
}

async function find(store: Store, token: string, kind: Kind, handle: string): Promise<Target> {
  let found: Target | null = null;
  if (kind === 'product') {
    const d = await gql<{ product: unknown }>(store, token, `query ($identifier: ProductIdentifierInput!) { product: productByIdentifier(identifier: $identifier) { ${PRODUCT_FIELDS} } }`, { identifier: { handle } });
    found = target(kind, d.product);
  } else {
    // A search, not a lookup: keep only the exact handle.
    const d = await gql<{ pages: { nodes: unknown[] } }>(store, token, `query ($q: String!) { pages(first: 10, query: $q) { nodes { ${PAGE_FIELDS} } } }`, { q: `handle:${handle}` });
    found = d.pages.nodes.map((n) => target(kind, n)).find((t) => t?.handle === handle) ?? null;
  }
  if (!found) throw new Error(`no ${kind} with handle "${handle}" on ${store.store}${kind === 'page' ? ' (create it in admin, Online Store > Pages, hidden, then publish)' : ''}`);
  return found;
}

async function update(store: Store, token: string, kind: Kind, id: string, state: ProductState): Promise<Target> {
  type Payload = { node: unknown; userErrors: { field: string[] | null; message: string }[] };
  const p = kind === 'product'
    ? (await gql<{ r: Payload }>(store, token, `mutation ($product: ProductUpdateInput!) { r: productUpdate(product: $product) { node: product { ${PRODUCT_FIELDS} } userErrors { field message } } }`,
      { product: { id, templateSuffix: state.templateSuffix, status: state.status } })).r
    : (await gql<{ r: Payload }>(store, token, `mutation ($id: ID!, $page: PageUpdateInput!) { r: pageUpdate(id: $id, page: $page) { node: page { ${PAGE_FIELDS} } userErrors { field message } } }`,
      { id, page: { templateSuffix: state.templateSuffix, isPublished: state.status === 'PUBLISHED' } })).r;
  if (p.userErrors.length) throw new Error(`Shopify refused the ${kind} update: ${p.userErrors.map((e) => `${(e.field ?? []).join('.')} ${e.message}`).join('; ')}`);
  const t = target(kind, p.node);
  if (!t) throw new Error(`the ${kind} update returned no ${kind}`);
  return t;
}

/** Product or page, and the template suffix, from a push's template path. */
function templateOf(template: string): { kind: Kind; suffix: string } | null {
  const m = TEMPLATE.exec(template);
  return m?.[1] && m[2] ? { kind: m[1] as Kind, suffix: m[2] } : null;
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
  const t = templateOf(record.template);
  if (!t) throw new Error(`${record.template} is not a product or page template`);
  // Goes into a search query and a URL: a Shopify handle only.
  if (!/^[a-z0-9][a-z0-9-]*$/.test(handle)) throw new Error(`"${handle}" is not a handle (lowercase letters, digits, hyphens)`);
  const token = await adminToken(store);
  const now = await find(store, token, t.kind, handle);
  // The earlier state is committed before the product or page changes, so a rollback can always put it back.
  record.product = { handle, id: now.id, before: { templateSuffix: now.templateSuffix, status: now.status }, at: new Date().toISOString() };
  writeRecord(dir, record);
  commitAndPush(dir, store, `pdp-sync publish ${pushId}: ${handle} before`);
  const after = await update(store, token, t.kind, now.id, { templateSuffix: t.suffix, status: SHOWN[t.kind] });
  record.product.after = { templateSuffix: after.templateSuffix, status: after.status };
  // Committed before the checkout test, so a test that crashes cannot leave a record rollback refuses.
  writeRecord(dir, record);
  commitAndPush(dir, store, `pdp-sync publish ${pushId}: ${handle} after`);
  console.log(`${t.kind} ${handle}: template suffix ${now.templateSuffix ?? '(default)'} -> ${after.templateSuffix}, status ${now.status} -> ${after.status}`);
  if (t.kind === 'product' && !after.onlineStoreUrl) console.log(`WARNING: ${handle} has no Online Store URL: it is not on the Online Store sales channel, so the page will not show`);
  const template = showAt(dir, record.stagingCommit, record.template);
  const kaching = template ? kachingBlocks(template.toString('utf8')) : [];
  const url = `https://${store.domain}/${t.kind === 'page' ? 'pages' : 'products'}/${handle}`;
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
 * What rollback does to the product (or page) publish changed, from how it is now (null: deleted). Only one still on this
 * push's template is changed: back to the template from before. Its status goes back too, unless a person changed it by
 * hand (hid the page, say): theirs stays, so an undo never shows something someone hid. One deleted or moved to another
 * template no longer uses this push's files, so it is left alone and the files can still go.
 */
export function restorePlan(kind: Kind, suffix: string, now: Pick<Target, 'status' | 'templateSuffix'> | null, before: ProductState, after: ProductState | undefined): { set: ProductState | null; note: string } {
  if (!now) return { set: null, note: `the ${kind} is gone from the store: nothing to put back` };
  if (now.templateSuffix === before.templateSuffix && now.status === before.status) return { set: null, note: `already back to template ${before.templateSuffix ?? '(default)'}, ${now.status}` };
  if (now.templateSuffix !== suffix) return { set: null, note: `now on template ${now.templateSuffix ?? '(default)'}, not this push's: left as it is` };
  // A publish that stopped before writing `after` left it on this template, shown.
  const status = now.status === (after ?? { status: SHOWN[kind] }).status ? before.status : now.status;
  const kept = status === before.status ? '' : ` (kept: changed by hand after publish)`;
  return { set: { templateSuffix: before.templateSuffix, status }, note: `back to template ${before.templateSuffix ?? '(default)'}, ${status}${kept}` };
}

/** Rollback step 1: the product (or page) publish changed, found by its id (a new handle still finds it). Safe to run again. */
export async function restoreProduct(store: Store, record: PushRecord): Promise<string> {
  if (!record.product) return '';
  allowLive('rollback of a published push');
  const { handle, id, before, after } = record.product;
  const t = templateOf(record.template);
  if (!t) throw new Error(`${record.template} is not a product or page template; nothing rolled back`);
  const token = await adminToken(store);
  const d = await gql<{ node: unknown }>(store, token, `query ($id: ID!) { node: ${t.kind}(id: $id) { ${t.kind === 'page' ? PAGE_FIELDS : PRODUCT_FIELDS} } }`, { id });
  const now = d.node === null ? null : target(t.kind, d.node);
  if (d.node !== null && !now) throw new Error(`the ${t.kind} ${handle} came back in a shape this tool does not know; nothing rolled back`);
  const plan = restorePlan(t.kind, t.suffix, now, before, after);
  if (plan.set) await update(store, token, t.kind, id, plan.set);
  return `${t.kind} ${now?.handle ?? handle}: ${plan.note}`;
}
