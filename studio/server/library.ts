// The library and the run pages, worked out from what the API read: staging's files and pdp-sync's records (one
// GraphQL read) and the two workflows' runs. Pure, so server/library.test.ts covers it without GitHub.
import { mergeSkeletons, parseSkeleton, parseStudio, SKELETON_TEMPLATE, type Skeleton, type Studio } from '../../src/studio-form.ts';
import { BUILD_STEPS, type Checkout, type Kind, type Library, type Row, type RunDetail, type RunInfo, type RunState, type RunWhat, type Status, type StepState } from '../shared/types.ts';

export type StoreFacts = {
  key: string;
  name: string;
  domain: string;
  liveThemeName: string;
  stagingThemeId: number;
  /** owner/name of the staging theme repo */
  repo: string;
  branch: string;
  protected: string[];
  studio: Studio;
};

/** The parts of a GitHub workflow run the Studio reads. */
export type GhRun = { id: number; display_title: string; status: string | null; conclusion: string | null; html_url: string; created_at: string; path: string };
export type GhJob = { name: string; status: string; conclusion: string | null; steps?: { name: string; status: string; conclusion: string | null }[] };

/** What one read of staging gives: file texts by name; null when the file or folder is not there. */
export type StagingRead = {
  lock: string | null;
  templates: string[];
  /** File names in sections/ */
  sections: string[];
  notes: Record<string, string | null>;
  records: Record<string, string | null>;
  /** .pdp-studio/skeletons/: the skeletons added in the Studio */
  skeletons: Record<string, string | null>;
};

/** One stores/<key>.json, checked: the facts the library, the previews and the workflows need. */
export function parseStore(key: string, raw: unknown): StoreFacts {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Json;
  const where = `stores/${key}.json`;
  const text = (k: string): string => {
    const v = o[k];
    if (typeof v !== 'string' || !v) throw new Error(`${where}: ${k} is missing`);
    return v;
  };
  const repo = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(\.git)?$/.exec(text('stagingRepo'))?.[1];
  if (!repo) throw new Error(`${where}: stagingRepo is not a GitHub repo URL`);
  const domain = text('domain');
  if (!/^[a-z0-9.-]+$/.test(domain)) throw new Error(`${where}: domain is not a host name`);
  if (typeof o.stagingThemeId !== 'number' || !Array.isArray(o.protected)) throw new Error(`${where}: stagingThemeId or protected is missing`);
  return { key, name: text('name'), domain, liveThemeName: text('liveThemeName'), stagingThemeId: o.stagingThemeId, repo, branch: text('stagingBranch'), protected: o.protected.map(String), studio: parseStudio(o.studio, where) };
}

const ALTERNATE = /^templates\/(product|page)\.([\w-]+)\.json$/;
const WHAT: readonly RunWhat[] = ['build', 'push', 'publish', 'rollback', 'pull', 'status', 'skeleton'];
type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function runState(status: string | null, conclusion: string | null): RunState {
  if (status === 'completed') return conclusion === 'success' ? 'succeeded' : conclusion === 'cancelled' || conclusion === 'skipped' ? 'cancelled' : 'failed';
  if (status === 'waiting') return 'waiting';
  if (status === 'in_progress') return 'running';
  return 'queued';
}
export const isActive = (r: RunInfo | null): boolean => !!r && (r.state === 'queued' || r.state === 'running' || r.state === 'waiting');

/** A run of this store, from its title (both workflows set run-name). Older runs without that title are skipped. */
export function runOf(raw: GhRun, store: string): RunInfo | null {
  if (!/(^|\/)\.github\/workflows\/(pdp-build|pdp-sync)\.yml$/.test(raw.path)) return null;
  const [what, s, target, ...rest] = raw.display_title.split(' · ');
  if (rest.length || s !== store || !target || !WHAT.includes(what as RunWhat)) return null;
  return { id: raw.id, store, what: what as RunWhat, target, state: runState(raw.status, raw.conclusion), url: raw.html_url, at: raw.created_at };
}

/** A build run's steps: pdp-build.yml's numbered steps, in order, whether or not their job has started. */
export function stepsOf(run: RunInfo, jobs: GhJob[]): RunDetail['steps'] {
  const seen = new Map<string, StepState>();
  for (const job of jobs)
    for (const step of job.steps ?? []) {
      const m = /^(\d)\. (.+)$/.exec(step.name);
      if (!m?.[2]) continue;
      seen.set(m[2], step.status === 'completed' ? (step.conclusion === 'success' ? 'done' : step.conclusion === 'skipped' ? 'skipped' : 'failed') : step.status === 'in_progress' ? 'running' : 'pending');
    }
  if (run.what === 'build') return BUILD_STEPS.map((name) => ({ name, state: seen.get(name) ?? 'pending' }));
  // pdp-sync.yml has no numbered steps: its two jobs are the steps (check, then the live write a reviewer approves).
  return jobs.map((j) => ({ name: j.name === 'plan' ? 'Check against live' : j.name === 'live' ? 'Write to live (after approval)' : j.name, state: j.status === 'completed' ? (j.conclusion === 'success' ? 'done' : j.conclusion === 'skipped' ? 'skipped' : 'failed') : j.status === 'in_progress' ? 'running' : 'pending' }));
}

/** Section names of a template, in page order, for the skeleton preview. */
export function sectionsOf(json: string): string[] {
  try {
    const t: unknown = JSON.parse(json.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ''));
    if (!isObj(t) || !isObj(t.sections) || !Array.isArray(t.order)) return [];
    const sections = t.sections;
    return t.order.map((id) => {
      const s = sections[String(id)];
      const name = isObj(s) && isObj(s.settings) ? str(s.settings.heading) || str(s.settings.title) : '';
      const type = isObj(s) ? str(s.type).replace(/[-_]+/g, ' ') : String(id);
      return name ? `${type}: ${name.replace(/<[^>]*>/g, '').slice(0, 80)}` : type;
    });
  } catch {
    return [];
  }
}

/** The store file's skeletons, then the ones added in the Studio (staging's .pdp-studio/skeletons/). */
export const skeletonsFor = (store: StoreFacts, read: StagingRead): Skeleton[] =>
  mergeSkeletons(store.studio.skeletons, Object.values(read.skeletons).map((t) => (t ? parseSkeleton(t) : null)));

/** The section ids a storefront page shows: Shopify wraps each section of a JSON template in id="shopify-section-template--<n>__<id>". */
export const sectionIdsOf = (html: string): Set<string> => new Set([...html.matchAll(/id="shopify-section-template--\d+__([\w-]+)"/g)].map((m) => m[1] ?? ''));

/**
 * Which template a live page uses, from the section ids it shows. A template matches when it holds every one of them;
 * one whose shown (not disabled) sections are exactly those wins over the rest. A page built from a skeleton has the
 * skeleton's sections, so several can still fit: then the one named after the page's handle (as the Studio names them).
 * Still several: ambiguous, and the person adds ?view=<name> to the link.
 */
export function templateForPage(ids: ReadonlySet<string>, texts: Record<string, string | null>, handle = ''): { template: string | null; candidates: string[] } {
  const fits: { template: string; exact: boolean }[] = [];
  for (const [template, text] of Object.entries(texts)) {
    if (!text || !ids.size) continue;
    try {
      const t: unknown = JSON.parse(text.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ''));
      if (!isObj(t) || !isObj(t.sections)) continue;
      const all = t.sections;
      const shown = Object.keys(all).filter((k) => !(isObj(all[k]) && all[k].disabled === true));
      if ([...ids].every((id) => Object.hasOwn(all, id))) fits.push({ template, exact: shown.length === ids.size && shown.every((k) => ids.has(k)) });
    } catch {
      continue; // ponytail: a template that is not JSON is not the one the page uses
    }
  }
  const best = fits.some((f) => f.exact) ? fits.filter((f) => f.exact) : fits;
  const named = best.filter((f) => handle && f.template.endsWith(`.${handle}.json`));
  const one = best.length === 1 ? best[0] : named.length === 1 ? named[0] : undefined;
  return { template: one?.template ?? null, candidates: best.map((f) => f.template).sort() };
}

/** The staging templates of this kind a live page can be using: not an uploaded skeleton, not a build that never reached live. */
export function liveTemplatesOf(store: StoreFacts, read: StagingRead, runs: RunInfo[], kind: Kind): string[] {
  const stagingOnly = new Set(buildLibrary(store, read, runs).rows.filter((r) => ['building', 'build-failed', 'ready', 'publishing'].includes(r.status)).map((r) => r.template));
  return read.templates.map((n) => `templates/${n}`).filter((t) => t.startsWith(`templates/${kind}.`) && t.endsWith('.json') && !SKELETON_TEMPLATE.test(t) && !stagingOnly.has(t));
}

/** The section types a template uses (for "is every section in this theme?"); null when it is not a template. */
export function sectionTypesOf(json: string): string[] | null {
  try {
    const t: unknown = JSON.parse(json.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ''));
    if (!isObj(t) || !isObj(t.sections) || !Array.isArray(t.order) || !Object.keys(t.sections).length) return null;
    return [...new Set(Object.values(t.sections).map((s) => (isObj(s) ? str(s.type) : '')))];
  } catch {
    return null;
  }
}

/** templates/<kind>.<slug>.json for a new page: from the market and angle, not taken by any template or build. */
export function slugFor(market: string, angle: string, kind: Kind, taken: ReadonlySet<string>): string {
  const words = `${market} ${angle}`.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  // Cut at a word when it is too long; one long word is cut where it is.
  const base = (words.length > 48 ? words.slice(0, 48).replace(/-[^-]*$/, '') : words).replace(/-+$/, '') || 'page';
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!taken.has(`templates/${kind}.${slug}.json`)) return slug;
  }
}

type Notes = { template: string; market: string; angle: string; by: string; at: string; handle: string; report: string };
type Rec = { id: string; template: string; at: string; by: string; verified: boolean; live: boolean; problems: string[]; product: { handle: string; on: boolean; at: string } | null; checkout: { result: Checkout; why: string } | null; rolledBack: { at: string; verified: boolean } | null };

function parseNotes(text: string): Notes | null {
  try {
    const o: unknown = JSON.parse(text);
    if (!isObj(o) || !ALTERNATE.test(str(o.template))) return null;
    return { template: str(o.template), market: str(o.market), angle: str(o.angle), by: str(o.by), at: str(o.at), handle: str(o.handle), report: str(o.report) };
  } catch {
    return null;
  }
}

function parseRecord(text: string): Rec | null {
  try {
    const o: unknown = JSON.parse(text);
    if (!isObj(o) || typeof o.verified !== 'boolean' || !ALTERNATE.test(str(o.template)) || !str(o.id)) return null;
    const p = isObj(o.product) ? o.product : null;
    const c = isObj(o.checkout) ? o.checkout : null;
    const r = isObj(o.rolledBack) ? o.rolledBack : null;
    const result = c && (c.result === 'pass' || c.result === 'fail' || c.result === 'unconfirmed') ? c.result : null;
    return {
      id: str(o.id),
      template: str(o.template),
      at: str(o.at),
      by: str(o.by),
      verified: o.verified,
      live: o.themeRole === 'live',
      problems: Array.isArray(o.problems) ? o.problems.map(String) : [],
      product: p ? { handle: str(p.handle), on: isObj(p.after), at: str(p.at) } : null,
      checkout: result ? { result, why: c ? str(c.why) : '' } : null,
      rolledBack: r ? { at: str(r.at), verified: r.verified === true } : null,
    };
  } catch {
    return null;
  }
}

const words = (suffix: string): string => suffix.replace(/[-_]+/g, ' ');
const newest = <T extends { at: string }>(xs: T[]): T | null => xs.reduce<T | null>((a, b) => (!a || b.at > a.at ? b : a), null);

/** One row per page: Studio notes, push records, the theme's alternate templates (once live is in staging) and builds. */
export function buildLibrary(store: StoreFacts, read: StagingRead, runs: RunInfo[]): Library {
  const problems: string[] = [];
  let lock: { takenAt: string; files: Set<string> } | null = null;
  if (read.lock) {
    try {
      const o: unknown = JSON.parse(read.lock);
      if (isObj(o) && isObj(o.files)) lock = { takenAt: str(o.takenAt), files: new Set(Object.keys(o.files)) };
      else problems.push('.page-clone/live.lock.json is not the shape pdp-sync writes');
    } catch {
      problems.push('.page-clone/live.lock.json is not JSON');
    }
  }
  const inStaging = new Set(read.templates.map((n) => `templates/${n}`));
  const notes = new Map<string, Notes>();
  for (const [name, text] of Object.entries(read.notes)) {
    const n = text ? parseNotes(text) : null;
    if (n && `${n.template.slice('templates/'.length, -'.json'.length)}.json` === name) notes.set(n.template, n);
    else problems.push(`.pdp-studio/${name} could not be read`);
  }
  const records = new Map<string, Rec[]>();
  const recordOf = new Map<string, string>();
  for (const [name, text] of Object.entries(read.records)) {
    const r = text ? parseRecord(text) : null;
    if (!r || `${r.id}.json` !== name) {
      problems.push(`.page-clone/pushes/${name} could not be read`);
      continue;
    }
    records.set(r.template, [...(records.get(r.template) ?? []), r]);
    recordOf.set(r.id, r.template);
  }
  const targetOf = (r: RunInfo): string | null => (r.what === 'build' || r.what === 'push' ? r.target : r.what === 'publish' || r.what === 'rollback' ? (recordOf.get(r.target) ?? null) : null);

  const templates = new Set<string>([...notes.keys(), ...records.keys()]);
  for (const r of runs) if (r.what === 'build' && ALTERNATE.test(r.target)) templates.add(r.target);
  if (lock) for (const t of inStaging) if (ALTERNATE.test(t) && !SKELETON_TEMPLATE.test(t)) templates.add(t);

  const { domain, stagingThemeId } = store;
  const { products, previewPage } = store.studio;
  const rows: Row[] = [];
  for (const template of templates) {
    const m = ALTERNATE.exec(template);
    if (!m?.[1] || !m[2]) continue;
    const kind = m[1] as Kind;
    const suffix = m[2];
    const n = notes.get(template) ?? null;
    const recs = records.get(template) ?? [];
    const rec = newest(recs);
    const handle = n?.handle || (kind === 'product' ? (products[0] ?? '') : '');
    const view = `${kind === 'product' ? `/products/${handle || products[0]}` : `/pages/${previewPage}`}?view=${encodeURIComponent(suffix)}`;
    const changedAt = [n?.at, rec?.at, rec?.product?.at, rec?.rolledBack?.at].filter((x): x is string => !!x).sort().at(-1) ?? '';
    const latestRun = newest(runs.filter((r) => targetOf(r) === template));
    const run = latestRun && (isActive(latestRun) || latestRun.at > changedAt) ? latestRun : null;
    const rowProblems: string[] = [];

    const current = rec && !(rec.rolledBack?.verified) ? rec : null;
    let status: Status | null = null;
    if (current) {
      if (!current.verified) {
        status = 'push-unverified';
        rowProblems.push(...current.problems, 'The last publish was not verified: an admin runs "status" in GitHub before anything else.');
      } else if (current.product?.on) status = 'live';
      else {
        status = 'on-live-theme';
        if (current.product) rowProblems.push(`Turning on for ${current.product.handle} did not finish: check the run, then undo or turn on again.`);
      }
    } else if (rec?.rolledBack) {
      if (inStaging.has(template)) status = 'ready';
      if (!rec.rolledBack.verified) rowProblems.push('The undo was not verified: an admin checks the run.');
    } else if (inStaging.has(template)) status = !n && lock?.files.has(template) ? 'on-live-theme' : 'ready';
    if (rec?.rolledBack?.verified) rowProblems.push(`Taken off live ${rec.rolledBack.at.slice(0, 10)}.`);

    if (run && isActive(run)) status = run.what === 'build' ? 'building' : 'publishing';
    if (!status) {
      status = 'build-failed';
      if (run?.state === 'succeeded') rowProblems.push('The build finished, but its page is not in staging yet. Refresh in a minute.');
      else if (n) rowProblems.push(`${template} is no longer in staging.`);
    }

    const onLive = status === 'on-live-theme' || status === 'live' || (status === 'publishing' && !!current?.verified);
    rows.push({
      template,
      kind,
      suffix,
      market: n?.market || 'Already in the theme',
      angle: n?.angle || words(suffix),
      source: n ? 'studio' : 'theme',
      by: n?.by ?? rec?.by ?? '',
      at: changedAt || run?.at || '',
      status,
      run,
      preview: inStaging.has(template) ? `https://${domain}${view}&preview_theme_id=${stagingThemeId}` : null,
      onLiveTheme: onLive ? `https://${domain}${view}` : null,
      live: current?.product?.on ? `https://${domain}/${kind === 'product' ? 'products' : 'pages'}/${encodeURIComponent(current.product.handle)}` : null,
      checkout: current?.checkout?.result ?? null,
      checkoutWhy: current?.checkout?.why ?? '',
      pushId: current?.id ?? null,
      handle,
      problems: rowProblems,
      report: n?.report ?? '',
    });
  }
  rows.sort((a, b) => (a.source === b.source ? 0 : a.source === 'studio' ? -1 : 1) || a.market.localeCompare(b.market) || b.at.localeCompare(a.at));
  const pull = newest(runs.filter((r) => r.what === 'pull'));
  return { store: store.key, liveCopiedAt: lock?.takenAt ?? null, pull, rows, problems };
}
