// PDP Studio's API. Reads come from GitHub (staging repo + workflow runs); "Generate PDP" starts pdp-build.yml and the
// admin buttons start pdp-sync.yml. Nothing here writes to Shopify or to a repo: every write is a workflow run, and every
// live write runs in the pdp-sync-live environment (main only), started by an admin's click here.
import { gzipSync } from 'node:zlib';
import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { kindOf, parseRequest, parseSkeletonUpload, type Kind, type SkeletonUpload } from '../../src/studio-form.ts';
import type { BuildInput, Library, Me, Member, RunDetail, RunInfo, SkeletonInfo, Started, StoreSummary } from '../shared/types.ts';
import { identify, type Env } from './auth.ts';
import { dispatch, getJobs, getRun, GitHubError, listRuns, readFiles, readStaging } from './github.ts';
import { buildLibrary, isActive, liveTemplatesOf, runOf, sectionIdsOf, sectionsOf, sectionTypesOf, skeletonsFor, slugFor, stepsOf, templateForPage, type StagingRead, type StoreFacts } from './library.ts';
import { STORES } from './stores.ts';
import { parseTeam } from './team.ts';

type App = { Bindings: Env; Variables: { me: Member } };
type C = Context<App>;
type Json = Record<string, unknown>;

// ponytail: a cap per store, since each build can spend up to PDP_BUILD_BUDGET_USD; raise it when the team grows.
const MAX_ACTIVE_BUILDS = 3;
const ALTERNATE = /^templates\/(product|page)\.[\w-]+\.json$/;
const PUSH_ID = /^[\w.-]{1,120}$/;
const HANDLE = /^[a-z0-9][a-z0-9-]{0,99}$/;
// GitHub takes at most 65,535 characters of workflow inputs in all; the packed template gets most of them.
const MAX_PACKED = 60_000;
const MAX_FILE = 2_000_000;

const app = new Hono<App>().basePath('/api');

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  if (err instanceof GitHubError) return c.json({ error: err.message }, err.status === 404 ? 404 : 502);
  console.error(err);
  return c.json({ error: 'Something went wrong in the Studio. Try again; if it keeps happening, tell Auzan.' }, 500);
});

app.use('*', async (c, next) => {
  if (c.req.method !== 'GET') {
    // A form on another site cannot send JSON without a preflight, and a browser names the page it came from.
    const origin = c.req.header('Origin');
    if (!c.req.header('Content-Type')?.startsWith('application/json') || (origin && origin !== new URL(c.req.url).origin)) throw new HTTPException(403, { message: 'Refused: not sent by the Studio page.' });
  }
  if (!c.env.GITHUB_TOKEN) throw new HTTPException(500, { message: 'The Studio has no GITHUB_TOKEN setting yet (docs/STUDIO.md).' });
  const email = await identify(c.req.raw, c.env);
  const me = parseTeam(c.env.TEAM).find((m) => m.email === email);
  if (!me) throw new HTTPException(403, { message: `${email} is not on the Studio team yet. Ask Kyle for access.` });
  c.set('me', me);
  await next();
});

const fail = (status: 400 | 403 | 404 | 409 | 429, message: string): never => {
  throw new HTTPException(status, { message });
};
const visible = (me: Member): StoreFacts[] => [...STORES.values()].filter((s) => me.role === 'admin' || me.stores.includes(s.key));
const storeOf = (c: C): StoreFacts => visible(c.var.me).find((s) => s.key === c.req.param('store')) ?? fail(404, 'No such store, or it is not one of yours.');
const adminOnly = (c: C): void => {
  if (c.var.me.role !== 'admin') fail(403, 'Only an admin can do this.');
};
const body = async (c: C): Promise<Json> => {
  const b: unknown = await c.req.json().catch(() => null);
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Json) : fail(400, 'Send a JSON object.');
};
const text = (b: Json, k: string): string => (typeof b[k] === 'string' ? b[k] : '');
const runsOf = async (c: C, store: StoreFacts): Promise<RunInfo[]> => (await listRuns(c.env.GITHUB_TOKEN, c.env.PDP_SYNC_REPO)).map((r) => runOf(r, store.key)).filter((r): r is RunInfo => !!r);
const started = (c: C, store: StoreFacts, id: number | null, what: RunInfo['what'], target: string): RunInfo | null =>
  id ? { id, store: store.key, what, target, state: 'queued', url: `https://github.com/${c.env.PDP_SYNC_REPO}/actions/runs/${id}`, at: new Date().toISOString() } : null;

const summary = (s: StoreFacts): StoreSummary => ({
  key: s.key,
  name: s.name,
  domain: s.domain,
  brand: s.studio.brand,
  checkout: s.studio.checkout,
  bundles: s.studio.bundles,
  liveThemeName: s.liveThemeName,
  stagingThemeId: s.stagingThemeId,
  stagingRepo: s.repo,
  products: s.studio.products,
});

app.get('/me', (c) => {
  const { email, name, role } = c.var.me;
  return c.json<Me>({ email, name, role, stores: visible(c.var.me).map(summary) });
});

app.get('/team', (c) => {
  adminOnly(c);
  return c.json<Member[]>(parseTeam(c.env.TEAM));
});

app.get('/stores/:store/library', async (c) => {
  const store = storeOf(c);
  const [read, runs] = await Promise.all([readStaging(c.env.GITHUB_TOKEN, store.repo, store.branch), runsOf(c, store)]);
  return c.json<Library>(buildLibrary(store, read, runs));
});

app.get('/stores/:store/skeletons', async (c) => {
  const store = storeOf(c);
  const skeletons = skeletonsFor(store, await readStaging(c.env.GITHUB_TOKEN, store.repo, store.branch));
  const files = await readFiles(c.env.GITHUB_TOKEN, store.repo, store.branch, [...new Set(skeletons.map((s) => s.template))]);
  return c.json<SkeletonInfo[]>(skeletons.map((s) => ({ ...s, kind: kindOf(s.template) ?? 'product', sections: files[s.template] ? sectionsOf(files[s.template] ?? '') : [] })));
});

/** The template a live page of this store uses: ?view=<name> in the link, or else the one whose sections the page shows. */
async function templateOfPage(c: C, store: StoreFacts, read: StagingRead, runs: RunInfo[], link: string): Promise<{ template: string; example: string }> {
  let u: URL;
  try {
    u = new URL(link.trim());
  } catch {
    return fail(400, 'Paste the whole link, starting with https://');
  }
  const hosts = [store.domain, `www.${store.domain}`];
  if (u.protocol !== 'https:' || !hosts.includes(u.hostname)) fail(400, `Paste a page of ${store.domain}. A page of another store: upload its template file instead.`);
  const m = /^(?:\/collections\/[\w-]+)?\/(products|pages)\/([\w-]+)\/?$/.exec(u.pathname);
  if (!m?.[1]) return fail(400, 'Paste a product page (/products/…) or a page (/pages/…).');
  const kind: Kind = m[1] === 'products' ? 'product' : 'page';
  const inStaging = (t: string): boolean => read.templates.includes(t.slice('templates/'.length));
  const view = u.searchParams.get('view');
  if (view !== null) {
    const t = `templates/${kind}.${view}.json`;
    if (!/^[\w-]+$/.test(view) || !inStaging(t)) fail(400, `${t} is not in staging. Bring live into staging first (PDP library), then try again.`);
    return { template: t, example: u.href };
  }
  // The store's own domain only, redirects included, so this fetch cannot be pointed anywhere else.
  let at = `https://${store.domain}${u.pathname}`;
  let res: Response | null = null;
  for (let hop = 0; hop < 4; hop++) {
    res = await fetch(at, { redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { 'User-Agent': 'pdp-studio' } }).catch(() => null);
    const to = res && res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!to) break;
    const next = new URL(to, at);
    if (next.protocol !== 'https:' || !hosts.includes(next.hostname)) return fail(400, `That page sends visitors to another site. Use a page of ${store.domain}, or upload its template file.`);
    at = next.href;
  }
  if (res?.status === 429) return fail(429, 'The store asked the Studio to slow down. Try again in a minute.');
  if (!res?.ok) return fail(400, `That page did not open${res ? ` (HTTP ${res.status})` : ''}. Use a page shoppers can see now, or upload its template file.`);
  const ids = sectionIdsOf(await res.text());
  const candidates = liveTemplatesOf(store, read, runs, kind);
  const found = templateForPage(ids, await readFiles(c.env.GITHUB_TOKEN, store.repo, store.branch, candidates), m[2]);
  if (found.template) return { template: found.template, example: u.href };
  if (found.candidates.length > 1) {
    const names = found.candidates.map((t) => t.replace(/^templates\/[a-z]+\.?|\.json$/g, '') || '(default)');
    return fail(400, `That page fits more than one template: ${names.join(', ')}. Add ?view= and the name of the one this page uses to the end of the link.`);
  }
  return fail(400, ids.size ? 'No template in staging fits that page. Bring live into staging first (PDP library), then try again.' : 'Could not read the page\'s sections. Is it a page of this store\'s theme? Upload its template file instead.');
}

app.post('/stores/:store/skeletons', async (c) => {
  adminOnly(c);
  const store = storeOf(c);
  const b = await body(c);
  const name = text(b, 'name').trim();
  const purpose = text(b, 'for').trim();
  if (!name || name.length > 60) fail(400, 'Give the skeleton a name (up to 60 characters).');
  if (!purpose || purpose.length > 200) fail(400, 'Say what the skeleton is for (up to 200 characters).');
  const [read, runs] = await Promise.all([readStaging(c.env.GITHUB_TOKEN, store.repo, store.branch), runsOf(c, store)]);
  const skeletons = skeletonsFor(store, read);
  if (runs.some((r) => r.what === 'skeleton' && isActive(r))) fail(429, 'A skeleton is still being added. Try again when it is done.');

  const kind: Kind | null = typeof b.url === 'string' ? null : b.kind === 'product' || b.kind === 'page' ? b.kind : fail(400, 'Say whether the template is a product page or a page.');
  // The id comes from the name; an uploaded file's template is named after it, so neither may be taken.
  const base = slugFor(name, '', 'page', new Set());
  let id = base;
  for (let n = 2; skeletons.some((s) => s.id === id) || `${id}.json` in read.skeletons || (kind && read.templates.includes(`${kind}.skeleton-${id}.json`)); n++) id = `${base}-${n}`;

  let template: string;
  let example: string;
  let file = '';
  if (kind === null) {
    ({ template, example } = await templateOfPage(c, store, read, runs, text(b, 'url')));
    const same = skeletons.find((s) => s.template === template);
    if (same) fail(409, `That page's template (${template}) is already the skeleton "${same.name}".`);
  } else {
    const raw = text(b, 'file').replace(/^﻿/, '');
    if (!raw || raw.length > MAX_FILE) fail(400, 'Pick a template file (.json, under 2 MB).');
    const types = sectionTypesOf(raw);
    if (!types) return fail(400, 'That file is not a Shopify template: a .json file from the theme\'s templates folder, with "sections" and "order".');
    const missing = types.filter((t) => !t.startsWith('shopify://') && !read.sections.includes(`${t}.liquid`));
    if (missing.length) fail(400, `This theme does not have ${missing.length === 1 ? 'the section' : 'these sections'} the template uses: ${missing.join(', ')}. Only a template built on this theme's sections can be a skeleton.`);
    file = gzipSync(JSON.stringify(JSON.parse(raw.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, '')))).toString('base64');
    if (file.length > MAX_PACKED) fail(400, 'That template is too big to add here. Ask Auzan to add it.');
    template = `templates/${kind}.skeleton-${id}.json`;
    const view = `?view=skeleton-${id}&preview_theme_id=${store.stagingThemeId}`;
    example = `https://${store.domain}${kind === 'product' ? `/products/${store.studio.products[0]}` : `/pages/${store.studio.previewPage}`}${view}`;
  }
  let upload: SkeletonUpload;
  try {
    upload = parseSkeletonUpload(JSON.stringify({ id, name, for: purpose, template, example, by: c.var.me.email, file }));
  } catch (e) {
    return fail(400, (e as Error).message.replace(/^skeleton\.?/, '').trim());
  }
  return sync(c, store, 'skeleton', template, { template, skeleton: JSON.stringify(upload) });
});

app.post('/stores/:store/builds', async (c) => {
  const store = storeOf(c);
  const b = await body(c);
  const input: BuildInput = { skeleton: text(b, 'skeleton'), market: text(b, 'market'), angle: text(b, 'angle'), who: text(b, 'who'), point: text(b, 'point'), offer: text(b, 'offer'), briefUrl: text(b, 'briefUrl'), handle: text(b, 'handle') };
  const [read, runs] = await Promise.all([readStaging(c.env.GITHUB_TOKEN, store.repo, store.branch), runsOf(c, store)]);
  const skeleton = skeletonsFor(store, read).find((s) => s.id === input.skeleton) ?? fail(400, 'Pick a skeleton.');
  const kind = kindOf(skeleton.template) ?? fail(400, 'That skeleton is not a product or page template.');
  const { skeleton: _, ...fields } = input;
  let request;
  try {
    request = parseRequest(JSON.stringify({ ...fields, by: c.var.me.email }));
  } catch (e) {
    return fail(400, (e as Error).message.replace(/^request\./, ''));
  }
  if (kind === 'product' && request.handle && !store.studio.products.includes(request.handle)) fail(400, `Pick one of the store's products: ${store.studio.products.join(', ')}.`);
  const builds = runs.filter((r) => r.what === 'build');
  if (builds.filter(isActive).length >= MAX_ACTIVE_BUILDS) fail(429, `${MAX_ACTIVE_BUILDS} pages are already building for ${store.name}. Start this one when one of them is done.`);
  const taken = new Set([...read.templates.map((n) => `templates/${n}`), ...Object.keys(read.notes).map((n) => `templates/${n}`), ...builds.map((r) => r.target)]);
  const template = `templates/${kind}.${slugFor(request.market, request.angle, kind, taken)}.json`;
  const id = await dispatch(c.env.GITHUB_TOKEN, c.env.PDP_SYNC_REPO, 'pdp-build.yml', { store: store.key, template, skeleton: skeleton.id, request: JSON.stringify(request) });
  return c.json<Started>({ run: started(c, store, id, 'build', template), template }, 201);
});

app.get('/runs/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isSafeInteger(id) || id <= 0) fail(400, 'Bad run id.');
  const raw = await getRun(c.env.GITHUB_TOKEN, c.env.PDP_SYNC_REPO, id);
  const store = visible(c.var.me).find((s) => runOf(raw, s.key));
  const run = store ? runOf(raw, store.key) : null;
  if (!run) return fail(404, 'No such run, or it is not for one of your stores.');
  const jobs = await getJobs(c.env.GITHUB_TOKEN, c.env.PDP_SYNC_REPO, id);
  return c.json<RunDetail>({ ...run, steps: stepsOf(run, jobs) });
});

// --- admin: each one starts pdp-sync.yml; the live write inside it runs as soon as an admin clicks ------------------

const sync = async (c: C, store: StoreFacts, what: 'push' | 'publish' | 'rollback' | 'pull' | 'skeleton', target: string, inputs: Record<string, string>) => {
  const id = await dispatch(c.env.GITHUB_TOKEN, c.env.PDP_SYNC_REPO, 'pdp-sync.yml', { store: store.key, command: what, requested_by: c.var.me.email, ...inputs });
  return c.json<Started>({ run: started(c, store, id, what, target), template: null }, 201);
};

app.post('/stores/:store/publish', async (c) => {
  adminOnly(c);
  const store = storeOf(c);
  const template = text(await body(c), 'template');
  if (!ALTERNATE.test(template)) fail(400, 'Not a page template.');
  const read = await readStaging(c.env.GITHUB_TOKEN, store.repo, store.branch);
  if (!read.templates.includes(template.slice('templates/'.length))) fail(409, `${template} is not in staging.`);
  return sync(c, store, 'push', template, { template });
});

app.post('/stores/:store/turn-on', async (c) => {
  adminOnly(c);
  const store = storeOf(c);
  const b = await body(c);
  const pushId = text(b, 'pushId');
  const handle = text(b, 'handle').trim().toLowerCase();
  if (!PUSH_ID.test(pushId)) fail(400, 'Bad push id.');
  if (!HANDLE.test(handle)) fail(400, 'Type the handle of the product or page (lowercase letters, digits and hyphens).');
  return sync(c, store, 'publish', pushId, { push_id: pushId, handle });
});

app.post('/stores/:store/undo', async (c) => {
  adminOnly(c);
  const store = storeOf(c);
  const pushId = text(await body(c), 'pushId');
  if (!PUSH_ID.test(pushId)) fail(400, 'Bad push id.');
  return sync(c, store, 'rollback', pushId, { push_id: pushId });
});

app.post('/stores/:store/pull', async (c) => {
  adminOnly(c);
  return sync(c, storeOf(c), 'pull', 'all', {});
});

export default app;
