import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { RunInfo } from '../shared/types.ts';
import { buildLibrary, liveTemplatesOf, parseStore, runOf, sectionIdsOf, sectionsOf, sectionTypesOf, skeletonsFor, slugFor, stepsOf, templateForPage, type GhRun, type StagingRead } from './library.ts';

const store = parseStore('ripping', JSON.parse(fs.readFileSync(new URL('../../stores/ripping.json', import.meta.url), 'utf8')));
const T = 'templates/product.knee-pain-stairs.json';
const gh = (title: string, status = 'completed', conclusion: string | null = 'success', at = '2026-12-04T10:00:00Z'): GhRun => ({
  id: 7,
  display_title: title,
  status,
  conclusion,
  html_url: 'https://github.com/KairosBrands/pdp-sync/actions/runs/7',
  created_at: at,
  path: '.github/workflows/pdp-build.yml',
});
const run = (title: string, status?: string, conclusion?: string | null, at?: string): RunInfo => {
  const r = runOf(gh(title, status, conclusion, at), 'ripping');
  assert.ok(r, title);
  return r;
};
const notes = JSON.stringify({ template: T, market: 'Knee pain', angle: 'Stairs', by: 'kyle@x.com', at: '2026-12-04T09:00:00Z', handle: '', report: 'r' });
const record = (o: object = {}): string =>
  JSON.stringify({ id: '2026-12-04T09-30-00-000Z-product.knee-pain-stairs', template: T, at: '2026-12-04T09:30:00Z', by: 'kyle', verified: true, themeRole: 'live', problems: [], ...o });
const read = (o: Partial<StagingRead> = {}): StagingRead => ({ lock: null, templates: ['product.json', 'product.knee-pain-stairs.json'], notes: { 'product.knee-pain-stairs.json': notes }, records: {}, sections: [], skeletons: {}, ...o });
const only = (r: StagingRead, runs: RunInfo[] = []) => {
  const lib = buildLibrary(store, r, runs);
  assert.deepEqual(lib.problems, []);
  return lib.rows;
};

test('store file: ripping.json gives the Studio its facts', () => {
  assert.equal(store.repo, 'KairosBrands/Revella-base-theme');
  assert.equal(store.domain, 'wellnessplanned.com');
  assert.deepEqual(store.studio.products, ['tredix']);
  assert.throws(() => parseStore('x', { name: 'x' }), /missing/);
});

test('runs: read by title, this store only, our two workflows only', () => {
  assert.deepEqual(run(`build · ripping · ${T}`, 'in_progress', null).state, 'running');
  assert.equal(run('push · ripping · x', 'waiting', null).state, 'waiting');
  assert.equal(run('pull · ripping · all', 'completed', 'failure').state, 'failed');
  assert.equal(runOf(gh(`build · other · ${T}`), 'ripping'), null);
  assert.equal(runOf(gh('pdp-sync'), 'ripping'), null);
  assert.equal(runOf({ ...gh(`build · ripping · ${T}`), path: '.github/workflows/evil.yml' }, 'ripping'), null);
});

test('slug: from market and angle, cut at a word, never one that is taken', () => {
  assert.equal(slugFor('Knee pain', 'Stairs (3am!)', 'product', new Set()), 'knee-pain-stairs-3am');
  assert.equal(slugFor('Knee pain', 'Stairs', 'product', new Set([T])), 'knee-pain-stairs-2');
  assert.equal(slugFor('Genou', 'Escaliers à 3h', 'page', new Set()), 'genou-escaliers-a-3h');
  assert.equal(slugFor('!!!', '', 'product', new Set()), 'page');
  const long = slugFor('Women over fifty with stiff knees in the morning', 'before the school run', 'product', new Set());
  assert.ok(long.length <= 48 && !long.endsWith('-'), long);
  assert.equal(long, 'women-over-fifty-with-stiff-knees-in-the');
});

test('library: a built page in staging is ready, with a staging preview', () => {
  const [row, ...rest] = only(read());
  assert.equal(rest.length, 0, 'the base product.json is never a row, and with no lock theme templates are not listed');
  assert.equal(row?.status, 'ready');
  assert.equal(row?.market, 'Knee pain');
  assert.equal(row?.preview, 'https://wellnessplanned.com/products/tredix?view=knee-pain-stairs&preview_theme_id=169032614134');
  assert.equal(row?.onLiveTheme, null);
  assert.equal(row?.live, null);
});

test('library: published to the live theme, then turned on, then undone', () => {
  const onTheme = only(read({ records: { [`${JSON.parse(record()).id}.json`]: record() } }))[0];
  assert.equal(onTheme?.status, 'on-live-theme');
  assert.equal(onTheme?.onLiveTheme, 'https://wellnessplanned.com/products/tredix?view=knee-pain-stairs');
  assert.ok(onTheme?.pushId);

  const on = record({ product: { handle: 'tredix', id: 'gid://shopify/Product/1', before: {}, after: {}, at: '2026-12-04T09:40:00Z' }, checkout: { result: 'pass', why: 'reached checkout' } });
  const live = only(read({ records: { [`${JSON.parse(on).id}.json`]: on } }))[0];
  assert.equal(live?.status, 'live');
  assert.equal(live?.live, 'https://wellnessplanned.com/products/tredix');
  assert.equal(live?.checkout, 'pass');

  const undone = record({ rolledBack: { at: '2026-12-04T11:00:00Z', by: 'kyle', verified: true, problems: [] } });
  const back = only(read({ records: { [`${JSON.parse(undone).id}.json`]: undone } }))[0];
  assert.equal(back?.status, 'ready');
  assert.equal(back?.pushId, null);
  assert.match(back?.problems.join() ?? '', /Taken off live 2026-12-04/);

  const unverified = record({ verified: false, problems: ['hash differs'] });
  const bad = only(read({ records: { [`${JSON.parse(unverified).id}.json`]: unverified } }))[0];
  assert.equal(bad?.status, 'push-unverified');
  assert.match(bad?.problems.join() ?? '', /hash differs/);
});

test('library: builds and publishes in flight show on their page', () => {
  const building = only(read({ templates: ['product.json'], notes: {} }), [run(`build · ripping · ${T}`, 'in_progress', null)])[0];
  assert.equal(building?.status, 'building');
  assert.equal(building?.market, 'Already in the theme');
  assert.equal(building?.preview, null);
  const failed = only(read({ templates: ['product.json'], notes: {} }), [run(`build · ripping · ${T}`, 'completed', 'failure')])[0];
  assert.equal(failed?.status, 'build-failed');
  assert.equal(failed?.run?.state, 'failed');
  const waiting = only(read(), [run(`push · ripping · ${T}`, 'waiting', null)])[0];
  assert.equal(waiting?.status, 'publishing');
  assert.equal(waiting?.run?.state, 'waiting');
  const old = only(read(), [run(`push · ripping · ${T}`, 'completed', 'failure', '2026-12-01T00:00:00Z')])[0];
  assert.equal(old?.run, null, 'a run older than the page is history, not news');
});

test('library: once live is in staging, the theme pages are listed too', () => {
  const lock = JSON.stringify({ themeId: 1, takenAt: '2026-12-04T08:00:00Z', files: { 'templates/page.knee-sleeve-reasons.json': 'h' } });
  const lib = buildLibrary(store, read({ lock, templates: ['product.json', 'product.knee-pain-stairs.json', 'page.knee-sleeve-reasons.json', 'product.draft-x.json'] }), []);
  assert.equal(lib.liveCopiedAt, '2026-12-04T08:00:00Z');
  const by = Object.fromEntries(lib.rows.map((r) => [r.template, r]));
  assert.equal(by['templates/page.knee-sleeve-reasons.json']?.status, 'on-live-theme');
  assert.equal(by['templates/page.knee-sleeve-reasons.json']?.source, 'theme');
  assert.equal(by['templates/page.knee-sleeve-reasons.json']?.onLiveTheme, 'https://wellnessplanned.com/pages/contact?view=knee-sleeve-reasons');
  assert.equal(by['templates/product.draft-x.json']?.status, 'ready');
  assert.equal(lib.rows[0]?.source, 'studio', 'Studio pages first');
});

test('library: unreadable records and notes are reported, not guessed', () => {
  const lib = buildLibrary(store, read({ records: { 'x.json': '{', 'y.json': null } }), []);
  assert.equal(lib.problems.length, 2);
});

test('run steps: the build shows its five numbered steps in order', () => {
  const r = run(`build · ripping · ${T}`, 'in_progress', null);
  const steps = stepsOf(r, [
    { name: 'pull', status: 'completed', conclusion: 'success', steps: [{ name: 'Check the request', status: 'completed', conclusion: 'success' }, { name: '1. Bring live into staging', status: 'completed', conclusion: 'success' }] },
    { name: 'build', status: 'in_progress', conclusion: null, steps: [{ name: '2. Research and write the page with Claude', status: 'in_progress', conclusion: null }] },
  ]);
  assert.deepEqual(steps.map((s) => s.state), ['done', 'running', 'pending', 'pending', 'pending']);
  assert.deepEqual(stepsOf(run('push · ripping · x', 'waiting', null), [{ name: 'plan', status: 'completed', conclusion: 'success' }, { name: 'live', status: 'waiting', conclusion: null }]).map((s) => s.name), ['Check against live', 'Write to live (after approval)']);
});

test('skeleton sections: in page order, with their heading when they have one', () => {
  assert.deepEqual(sectionsOf('/* auto */\n{"sections":{"a":{"type":"main-product"},"b":{"type":"rich_text","settings":{"heading":"<b>Why</b> it works"}}},"order":["a","b"]}'), ['main product', 'rich text: Why it works']);
  assert.deepEqual(sectionsOf('nope'), []);
});

test('skeletons: the store file first, then the uploaded ones; a bad or clashing file is skipped', () => {
  const added = (id: string, o: object = {}): string => JSON.stringify({ id, name: 'Story page', for: 'Advertorials', template: 'templates/page.skeleton-story.json', example: 'https://wellnessplanned.com/pages/contact?view=skeleton-story', by: 'kyle', at: 'x', ...o });
  const list = skeletonsFor(store, read({ skeletons: { 'story.json': added('story'), 'main.json': added('main'), 'bad.json': '{', 'gone.json': null, 'x.json': added('x', { template: 'templates/collection.json' }) } }));
  assert.deepEqual(list.map((s) => s.id), ['main', 'advertorial', 'story']);
  assert.equal(list.find((s) => s.id === 'main')?.name, 'Main PDP', 'an upload never replaces the store file one');
});

test('library: an uploaded skeleton template is not a page', () => {
  const lock = JSON.stringify({ themeId: 1, takenAt: '2026-12-04T08:00:00Z', files: {} });
  const lib = buildLibrary(store, read({ lock, templates: ['product.json', 'product.knee-pain-stairs.json', 'page.skeleton-story.json'] }), [run('skeleton · ripping · templates/page.skeleton-story.json')]);
  assert.deepEqual(lib.rows.map((r) => r.template), [T]);
});

test('live page → template: by the section ids the page shows', () => {
  const html = '<div id="shopify-section-sections--1__header"></div><div id="shopify-section-template--24759__story-hero" class="x"></div><div id="shopify-section-template--24759__reason-list"></div>';
  const ids = sectionIdsOf(html);
  assert.deepEqual([...ids], ['story-hero', 'reason-list']);
  const t = (keys: string[], off: string[] = []): string => JSON.stringify({ sections: Object.fromEntries([...keys.map((k) => [k, { type: k }]), ...off.map((k) => [k, { type: k, disabled: true }])]), order: [...keys, ...off] });
  assert.equal(templateForPage(ids, { 'templates/page.a.json': t(['story-hero', 'reason-list'], ['old']), 'templates/page.json': t(['main']) }).template, 'templates/page.a.json');
  // exact beats "holds them all"
  assert.equal(templateForPage(ids, { 'templates/page.a.json': t(['story-hero', 'reason-list']), 'templates/page.b.json': t(['story-hero', 'reason-list', 'faq']) }).template, 'templates/page.a.json');
  const twins = templateForPage(ids, { 'templates/page.a.json': t(['story-hero', 'reason-list']), 'templates/page.b.json': t(['story-hero', 'reason-list']) });
  assert.equal(twins.template, null);
  assert.deepEqual(twins.candidates, ['templates/page.a.json', 'templates/page.b.json']);
  // a page built from a skeleton has its sections: the template named after the page's handle wins
  assert.equal(templateForPage(ids, { 'templates/page.knee-sleeve-reasons.json': t(['story-hero', 'reason-list']), 'templates/page.knee-pain-over-50.json': t(['story-hero', 'reason-list']) }, 'knee-pain-over-50').template, 'templates/page.knee-pain-over-50.json');
  assert.equal(templateForPage(new Set(), { 'templates/page.json': t(['main']) }).template, null);
  assert.equal(templateForPage(ids, { 'templates/page.json': t(['main']), 'templates/page.c.json': null }).template, null);
});

test('section types of an uploaded template; null when it is not one', () => {
  assert.deepEqual(sectionTypesOf('/* auto */ {"sections":{"a":{"type":"story-hero"},"b":{"type":"story-hero"},"c":{"type":"shopify://apps/x/blocks/y"}},"order":["a","b","c"]}'), ['story-hero', 'shopify://apps/x/blocks/y']);
  assert.equal(sectionTypesOf('{"sections":{},"order":[]}'), null);
  assert.equal(sectionTypesOf('{"name":"not a template"}'), null);
  assert.equal(sectionTypesOf('<html>'), null);
});

test('live link: only templates a live page can use are matched (not uploads, not builds that never went live)', () => {
  const r = read({ templates: ['product.json', 'product.knee-pain-stairs.json', 'product.skeleton-story.json', 'page.json'] });
  assert.deepEqual(liveTemplatesOf(store, r, [], 'product'), ['templates/product.json']);
  const pushed = read({ templates: r.templates, records: { '2026-12-04T09-30-00-000Z-product.knee-pain-stairs.json': record() } });
  assert.deepEqual(liveTemplatesOf(store, pushed, [], 'product'), ['templates/product.json', 'templates/product.knee-pain-stairs.json']);
  assert.deepEqual(liveTemplatesOf(store, r, [], 'page'), ['templates/page.json']);
});
