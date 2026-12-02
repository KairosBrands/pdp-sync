import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkPush, diff, hashFile, isProtected, isThemePath, namedBy, pdpFiles, planPull, references, shopImages, undefinedBlocks, unreferenced, verifyRollback, verifyUpload,
  type PdpFiles, type Snapshot,
} from './rules.ts';

const b = (s: string): Uint8Array => Buffer.from(s, 'utf8');
const none = new Set<string>();

// --- comparing files -------------------------------------------------------------------------------------------------

test('compare: CRLF and LF are the same text', () => {
  assert.equal(hashFile('sections/a.liquid', b('a\r\nb\r\n')), hashFile('sections/a.liquid', b('a\nb\n')));
});

test('compare: a real text change is a change', () => {
  assert.notEqual(hashFile('sections/a.liquid', b('a\nb\n')), hashFile('sections/a.liquid', b('a\nc\n')));
});

test('compare: JSON ignores Shopify\'s comment header, key order, whitespace and empty keys', () => {
  const pushed = '{"sections":{"main":{"type":"x","settings":{"a":1,"b":2}}},"order":["main"]}';
  const readBack = `/*\r\n * ------------------------------------------------------------\r\n * IMPORTANT: The contents of this file are auto-generated.\r\n * ------------------------------------------------------------\r\n */\r\n{\r\n  "order": ["main"],\r\n  "sections": {\r\n    "main": {"settings": {"b": 2, "a": 1}, "type": "x", "blocks": {}, "block_order": []}\r\n  }\r\n}\r\n`;
  assert.equal(hashFile('templates/product.x.json', b(pushed)), hashFile('templates/product.x.json', b(readBack)));
});

test('compare: JSON with a changed value is a change', () => {
  assert.notEqual(hashFile('templates/product.x.json', b('{"a":1}')), hashFile('templates/product.x.json', b('{"a":2}')));
});

test('compare: JSON array order matters', () => {
  assert.notEqual(hashFile('templates/product.x.json', b('{"order":["a","b"]}')), hashFile('templates/product.x.json', b('{"order":["b","a"]}')));
});

test('compare: invalid JSON falls back to text with line endings normalised', () => {
  assert.equal(hashFile('locales/en.default.json', b('{oops\r\n')), hashFile('locales/en.default.json', b('{oops\n')));
});

test('compare: binary files are compared byte for byte, CR bytes included', () => {
  assert.notEqual(hashFile('assets/font.woff2', b('a\r\nb')), hashFile('assets/font.woff2', b('a\nb')));
});

test('diff lists added, removed and changed', () => {
  assert.deepEqual(diff({ a: '1', b: '2', c: '3' }, { a: '1', b: '9', d: '4' }), { added: ['d'], removed: ['c'], changed: ['b'] });
});

test('theme paths: theme folders only, no escaping', () => {
  assert.ok(isThemePath('templates/product.knee-support.json'));
  assert.ok(isThemePath('templates/customers/account.json'));
  assert.ok(!isThemePath('.page-clone/owned.json'));
  assert.ok(!isThemePath('sections/../config/settings_data.json'));
  assert.ok(!isThemePath('sections/a"&calc.liquid'));
});

// --- pull: one test per row of the table in docs/PLAN.md section 4 ----------------------------------------------------

const step = (live: Snapshot, staging: Snapshot, base: Snapshot | null, owned: ReadonlySet<string> = none) => planPull(live, staging, base, owned);

test('pull row 1: live changed, staging same -> take live', () => {
  assert.deepEqual(step({ f: 'L2' }, { f: 'L1' }, { f: 'L1' }), [{ path: 'f', action: 'take-live', reason: 'live-changed' }]);
});

test('pull row 2: live changed, staging changed -> take live, report the dropped staging change', () => {
  assert.deepEqual(step({ f: 'L2' }, { f: 'S2' }, { f: 'L1' }), [{ path: 'f', action: 'take-live', reason: 'staging-dropped' }]);
});

test('pull row 3: live same, staging changed, owned -> keep staging', () => {
  assert.deepEqual(step({ f: 'L1' }, { f: 'S2' }, { f: 'L1' }, new Set(['f'])), [{ path: 'f', action: 'keep', reason: 'owned-edit' }]);
});

test('pull row 3, deleted in staging: an owned file comes back from live (a kept delete would block every push)', () => {
  assert.deepEqual(step({ f: 'L1' }, {}, { f: 'L1' }, new Set(['f'])), [{ path: 'f', action: 'take-live', reason: 'owned-restored' }]);
});

test('pull row 4: live same, staging changed, not owned -> take live, report the reverted shared edit', () => {
  assert.deepEqual(step({ f: 'L1' }, { f: 'S2' }, { f: 'L1' }), [{ path: 'f', action: 'take-live', reason: 'shared-reverted' }]);
});

test('pull row 5: deleted on live -> delete in staging (whatever staging holds)', () => {
  assert.deepEqual(step({}, { f: 'L1' }, { f: 'L1' }), [{ path: 'f', action: 'delete', reason: 'deleted-on-live' }]);
  assert.deepEqual(step({}, { f: 'S2' }, { f: 'L1' }, new Set(['f'])), [{ path: 'f', action: 'delete', reason: 'deleted-on-live' }]);
  // gone from staging too but still owned: the step drops it from owned.json
  assert.deepEqual(step({}, {}, { f: 'L1' }, new Set(['f'])), [{ path: 'f', action: 'delete', reason: 'deleted-on-live' }]);
});

test('pull row 6: not on live, never in base, in staging -> keep', () => {
  assert.deepEqual(step({}, { f: 'S1' }, {}), [{ path: 'f', action: 'keep', reason: 'new-pdp-file' }]);
});

test('pull: a file added on live since the base comes into staging', () => {
  assert.deepEqual(step({ f: 'L1' }, {}, {}), [{ path: 'f', action: 'take-live', reason: 'live-changed' }]);
});

test('pull: same on both sides -> no step', () => {
  assert.deepEqual(step({ f: 'X' }, { f: 'X' }, { f: 'old' }), []);
});

test('pull first run, no lock: live wins for every file on both sides, live-only files come in, staging-only stay', () => {
  assert.deepEqual(step({ same: 'A', differ: 'L', liveOnly: 'L' }, { same: 'A', differ: 'S', stagingOnly: 'S' }, null), [
    { path: 'differ', action: 'take-live', reason: 'first-pull' },
    { path: 'liveOnly', action: 'take-live', reason: 'new-on-live' },
    { path: 'stagingOnly', action: 'keep', reason: 'new-pdp-file' },
  ]);
});

// --- PDP file discovery ----------------------------------------------------------------------------------------------

const template = JSON.stringify({
  sections: {
    hero: { type: 'pdp-hero', blocks: { b1: { type: 'pdp-star' }, b2: { type: 'text' }, app: { type: 'shopify://apps/kaching-bundles/blocks/deal/1' } } },
    shared: { type: 'rich-text' },
  },
  order: ['hero', 'shared'],
});
const stagingText = new Map<string, string>([
  ['templates/product.pdp.json', `/* generated */\n${template}`],
  ['sections/pdp-hero.liquid', "{% render 'pdp-icon' %}\n{{ 'pdp.css' | asset_url | stylesheet_tag }}\n{% comment %}{% render 'old-thing' %}{% endcomment %}\n{% liquid\n  render 'cart-drawer'\n%}"],
  ['blocks/pdp-star.liquid', "{{ 'star.svg' | inline_asset_content }}"],
  ['snippets/pdp-icon.liquid', '{% render icon_name %}'],
  ['sections/rich-text.liquid', "{% render 'never-followed' %}"],
  ['snippets/cart-drawer.liquid', ''],
]);
const stagingPaths = new Set([...stagingText.keys(), 'assets/pdp.css', 'assets/star.svg']);
const livePaths = new Set(['sections/rich-text.liquid', 'snippets/cart-drawer.liquid']);

test('references: a template names its sections and theme blocks, not app blocks; a section group names nothing by its own type', () => {
  assert.deepEqual(references('templates/product.pdp.json', template).paths, ['blocks/pdp-star.liquid', 'blocks/text.liquid', 'sections/pdp-hero.liquid', 'sections/rich-text.liquid']);
  assert.deepEqual(references('sections/header-group.json', '{"type":"header","name":"h","sections":{"a":{"type":"header"}},"order":["a"]}').paths, ['sections/header.liquid']);
});

test('references: Liquid names snippets, sections, assets; comments are ignored; runtime names are listed', () => {
  const r = references('sections/pdp-hero.liquid', stagingText.get('sections/pdp-hero.liquid') ?? '');
  assert.deepEqual(r.paths, ['assets/pdp.css', 'snippets/cart-drawer.liquid', 'snippets/pdp-icon.liquid']);
  assert.deepEqual(references('snippets/pdp-icon.liquid', '{% render icon_name %}').dynamic, ['snippets/pdp-icon.liquid: render icon_name']);
  assert.deepEqual(references('sections/x.liquid', '{%- when "@app" -%}{% render block %}').dynamic, []); // an app block, not a snippet
  assert.deepEqual(references('layout/x.liquid', "{% sections 'header-group' %}{% section 'announcement' %}").paths, ['sections/announcement.liquid', 'sections/header-group.json']);
});

test('discovery: the template, the new files it needs (followed), not the live ones; a schema-only block type is ignored', () => {
  const r = pdpFiles('templates/product.pdp.json', [], stagingText, stagingPaths, livePaths, none);
  assert.deepEqual(r.files, ['assets/pdp.css', 'assets/star.svg', 'blocks/pdp-star.liquid', 'sections/pdp-hero.liquid', 'snippets/pdp-icon.liquid', 'templates/product.pdp.json']);
  assert.deepEqual(r.needed, ['assets/pdp.css', 'assets/star.svg', 'blocks/pdp-star.liquid', 'sections/pdp-hero.liquid', 'sections/rich-text.liquid', 'snippets/cart-drawer.liquid', 'snippets/pdp-icon.liquid']);
  assert.deepEqual(r.dynamic, ['snippets/pdp-icon.liquid: render icon_name']);
});

test('discovery: an owned file on live is part of the PDP; --include adds a file by hand', () => {
  const r = pdpFiles('templates/product.pdp.json', ['snippets/icon-x.liquid'], stagingText, stagingPaths, new Set([...livePaths, 'assets/pdp.css']), new Set(['assets/pdp.css']));
  assert.ok(r.files.includes('assets/pdp.css'));
  assert.ok(r.files.includes('snippets/icon-x.liquid'));
});

test('shop images: the store Files a template names, once each', () => {
  const t = '{"sections":{"a":{"settings":{"image":"shopify://shop_images/hero.jpg","b":"shopify://shop_images/hero.jpg","c":"shopify://shop_images/x y.png"}}}}';
  assert.deepEqual(shopImages(t), ['hero.jpg', 'x y.png']);
});

test('namedBy: another page that names a file blocks deleting it; the files being removed do not count', () => {
  const live = new Map([
    ['templates/product.a.json', JSON.stringify({ sections: { m: { type: 'oc-a' } }, order: ['m'] })],
    ['sections/oc-a.liquid', `{% render 'oc-icon' %}`],
    ['templates/product.b.json', JSON.stringify({ sections: { m: { type: 'oc-b' } }, order: ['m'] })],
    ['sections/oc-b.liquid', `{% render 'oc-icon' %}{{ 'b.css' | asset_url }}`],
  ]);
  assert.deepEqual(namedBy(live, ['templates/product.a.json', 'sections/oc-a.liquid']), []);
  assert.deepEqual(namedBy(live, ['templates/product.a.json', 'sections/oc-a.liquid', 'snippets/oc-icon.liquid']), ['snippets/oc-icon.liquid: named by sections/oc-b.liquid']);
  assert.deepEqual(namedBy(live, ['assets/b.css']), ['assets/b.css: named by sections/oc-b.liquid']);
});

test('unreferenced: staging-only files nothing names (templates excluded)', () => {
  const paths = new Set([...stagingPaths, 'snippets/orphan.liquid', 'templates/page.other.json']);
  assert.deepEqual(unreferenced(stagingText, paths, livePaths), ['snippets/orphan.liquid']);
});

// --- push guard: one test per rule -----------------------------------------------------------------------------------

const pdp = (files: string[], needed: string[] = []): PdpFiles => ({ files, needed, dynamic: [] });
const base = { 'sections/shared.liquid': 'A', 'templates/product.json': 'P' };
const guard = (over: Partial<Parameters<typeof checkPush>[0]>) => checkPush({
  live: base, lock: base, staging: { ...base, 'templates/product.pdp.json': 'T' }, owned: none,
  pdp: pdp(['templates/product.pdp.json']), protectedPaths: [], ...over,
});
const rules = (r: ReturnType<typeof checkPush>) => r.blocks.map((x) => `${x.rule} ${x.path}`);

test('push: a clean new PDP passes and is an add', () => {
  const r = guard({});
  assert.deepEqual(r.blocks, []);
  assert.deepEqual(r.add, ['templates/product.pdp.json']);
});

test('push rule 1: live differs from the lock (and no lock at all)', () => {
  assert.deepEqual(rules(guard({ live: { ...base, 'sections/shared.liquid': 'B' }, staging: { ...base, 'sections/shared.liquid': 'B', 'templates/product.pdp.json': 'T' } })), ['1 sections/shared.liquid']);
  assert.deepEqual(rules(guard({ lock: null })), ['1 .page-clone/live.lock.json']);
});

test('push rule 2: a file that is not owned and not new differs between staging and live', () => {
  assert.deepEqual(rules(guard({ staging: { ...base, 'sections/shared.liquid': 'EDIT', 'templates/product.pdp.json': 'T' } })), ['2 sections/shared.liquid']);
});

test('push rule 2: an owned file that differs is allowed (another PDP\'s unpushed edit)', () => {
  assert.deepEqual(rules(guard({ owned: new Set(['sections/shared.liquid']), staging: { ...base, 'sections/shared.liquid': 'EDIT', 'templates/product.pdp.json': 'T' } })), []);
});

test('push rule 3: a file on live is missing in staging', () => {
  assert.deepEqual(rules(guard({ staging: { 'templates/product.json': 'P', 'templates/product.pdp.json': 'T' } })), ['3 sections/shared.liquid']);
});

test('push rule 4: a PDP file exists on live and is not owned', () => {
  const live = { ...base, 'templates/product.pdp.json': 'T0' };
  // identical on both sides: only rule 4 (a builder must never take over a file it did not create)
  assert.deepEqual(rules(guard({ live, lock: live, staging: { ...base, 'templates/product.pdp.json': 'T0' } })), ['4 templates/product.pdp.json']);
  // and when staging differs, rule 2 says so too
  assert.deepEqual(rules(guard({ live, lock: live, staging: { ...base, 'templates/product.pdp.json': 'T' } })), ['2 templates/product.pdp.json', '4 templates/product.pdp.json']);
});

test('push rule 4 does not fire for an owned file: it is an update', () => {
  const live = { ...base, 'templates/product.pdp.json': 'T0' };
  const r = guard({ live, lock: live, staging: { ...base, 'templates/product.pdp.json': 'T' }, owned: new Set(['templates/product.pdp.json']) });
  assert.deepEqual(r.blocks, []);
  assert.deepEqual(r.update, ['templates/product.pdp.json']);
  assert.deepEqual(r.add, []);
});

test('push rule 5: protected paths (layout, config, locales, templates without a suffix, store list)', () => {
  assert.ok(isProtected('layout/theme.liquid', []));
  assert.ok(isProtected('config/settings_data.json', []));
  assert.ok(isProtected('locales/en.default.json', []));
  assert.ok(isProtected('templates/product.json', []));
  assert.ok(isProtected('templates/customers/account.json', []));
  assert.ok(!isProtected('templates/product.knee-support.json', []));
  assert.ok(isProtected('sections/header.liquid', ['sections/header.liquid']));
  assert.ok(isProtected('snippets/x/y.liquid', ['snippets/x/']));
  const staging = { ...base, 'templates/page.json': 'N' };
  assert.deepEqual(rules(guard({ staging, pdp: pdp(['templates/page.json']) })), ['5 templates/page.json']);
});

test('push rule 6: the template needs a file that is neither on live nor in the push', () => {
  const r = guard({ pdp: pdp(['templates/product.pdp.json'], ['sections/shared.liquid', 'snippets/missing.liquid']) });
  assert.deepEqual(rules(r), ['6 snippets/missing.liquid']);
});

test('push rule 6: a template block whose type the section schema does not define (Shopify refuses the template)', () => {
  const text = new Map([
    ['templates/product.pdp.json', JSON.stringify({ sections: { main: { type: 'buy', blocks: { person_20: { type: 'person' }, t: { type: 'title' }, app: { type: 'shopify://apps/k/blocks/x/1' }, star: { type: 'star' } } } }, order: ['main'] })],
    ['sections/buy.liquid', '{% schema %}{"name":"Buy","blocks":[{"type":"title"},{"type":"@app"},{"type":"@theme"}]}{% endschema %}'],
  ]);
  const bad = undefinedBlocks('templates/product.pdp.json', text, (p) => p === 'blocks/star.liquid');
  assert.deepEqual(bad, ['block "person_20" in section "main" has type "person", which sections/buy.liquid does not define']);
  const r = guard({ pdp: { ...pdp(['templates/product.pdp.json']), badBlocks: bad } });
  assert.deepEqual(rules(r), ['6 templates/product.pdp.json']);
  // no @app in the schema: an app block is refused too
  const noApp = new Map([...text, ['sections/buy.liquid', '{% schema %}{"blocks":[{"type":"title"},{"type":"person"},{"type":"star"}]}{% endschema %}']]);
  assert.equal(undefinedBlocks('templates/product.pdp.json', noApp, () => false).length, 1);
});

test('push rule 6: an --include that is not in staging', () => {
  assert.deepEqual(rules(guard({ pdp: pdp(['templates/product.pdp.json', 'snippets/typo.liquid']) })), ['6 snippets/typo.liquid']);
});

// --- proof after an upload and after a rollback ----------------------------------------------------------------------

test('verify upload: only the pushed files changed, each to staging\'s content', () => {
  assert.deepEqual(verifyUpload({ a: '1' }, { a: '1', n: 'N' }, { n: 'N' }), []);
  assert.deepEqual(verifyUpload({ a: '1', c: '3' }, { a: '2', n: 'X' }, { n: 'N' }), [
    'a changed on live but was not uploaded', 'c disappeared from live', 'n on live does not match what was uploaded',
  ]);
});

test('verify rollback: added files gone, updated files back, nothing else moved', () => {
  assert.deepEqual(verifyRollback({ a: '1', n: 'N', u: 'U2' }, { a: '1', u: 'U1' }, ['n'], { u: 'U1' }), []);
  assert.deepEqual(verifyRollback({ a: '1', n: 'N', u: 'U2' }, { u: 'U2', n: 'N' }, ['n'], { u: 'U1' }), [
    'a disappeared from live', 'n is still on live', 'u on live is not back to its earlier content',
  ]);
});
