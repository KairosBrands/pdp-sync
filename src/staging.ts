// The store file, the app's clone of the staging repo, and the state the app keeps in it under .page-clone/.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hashFile, isThemePath, type Snapshot } from './rules.ts';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// --- validation of what crosses a boundary ---------------------------------------------------------------------------

type Json = Record<string, unknown>;
const obj = (v: unknown, what: string): Json => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${what}: expected an object`);
  return v as Json;
};
const str = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || !v) throw new Error(`${what}: expected a string`);
  return v;
};
const num = (v: unknown, what: string): number => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) throw new Error(`${what}: expected an integer`);
  return v;
};
const strOrNull = (v: unknown, what: string): string | null => (v === null ? null : str(v, what));
const snapshot = (v: unknown, what: string): Snapshot => {
  const o = obj(v, what);
  for (const [k, h] of Object.entries(o)) if (!isThemePath(k) || typeof h !== 'string' || !/^[0-9a-f]{64}$/.test(h)) throw new Error(`${what}: bad entry ${k}`);
  return o as Snapshot;
};
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));

// --- the store file --------------------------------------------------------------------------------------------------

export type Store = {
  key: string;
  name: string;
  store: string;
  domain: string;
  liveThemeId: number;
  liveThemeName: string;
  stagingThemeId: number;
  stagingRepo: string;
  stagingBranch: string;
  checkoutHost: string | null;
  protected: string[];
};

/** `--store ripping` reads stores/ripping.json; a path to a .json file is read as given (rehearsals, kept under work/). */
export function loadStore(name: string): Store {
  const file = name.endsWith('.json') ? path.resolve(name) : path.join(ROOT, 'stores', `${name}.json`);
  if (!/^[a-z0-9._-]+$/i.test(path.basename(file, '.json'))) throw new Error(`bad store name ${name}`);
  if (!fs.existsSync(file)) throw new Error(`no store file ${file}`);
  const o = obj(readJson(file), file);
  const prot = o.protected ?? [];
  if (!Array.isArray(prot) || !prot.every((x) => typeof x === 'string')) throw new Error(`${file}: protected must be a list of paths`);
  const s: Store = {
    key: path.basename(file, '.json'),
    name: str(o.name, 'name'),
    store: str(o.store, 'store'),
    domain: str(o.domain, 'domain'),
    liveThemeId: num(o.liveThemeId, 'liveThemeId'),
    liveThemeName: str(o.liveThemeName, 'liveThemeName'),
    stagingThemeId: num(o.stagingThemeId, 'stagingThemeId'),
    stagingRepo: str(o.stagingRepo, 'stagingRepo'),
    stagingBranch: str(o.stagingBranch, 'stagingBranch'),
    checkoutHost: strOrNull(o.checkoutHost ?? null, 'checkoutHost'),
    protected: prot,
  };
  if (!/^[a-z0-9-]+\.myshopify\.com$/.test(s.store)) throw new Error(`${file}: store must be <x>.myshopify.com`);
  if (!/^[\w.-]+$/.test(s.stagingBranch)) throw new Error(`${file}: bad stagingBranch`);
  return s;
}

// --- git -------------------------------------------------------------------------------------------------------------

export function git(dir: string, args: string[], opts: { bytes?: boolean; ok?: boolean } = {}): string {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 256e6 });
  if (r.status !== 0 && !opts.ok) throw new Error(`git ${args[0]} failed: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-4).join(' | ')}`);
  return (r.stdout ?? '').trim();
}

const gitBytes = (dir: string, args: string[]): Buffer | null => {
  const r = spawnSync('git', ['-C', dir, ...args], { maxBuffer: 256e6 });
  return r.status === 0 ? r.stdout : null;
};

// The commits pdp-sync makes. ponytail: a message check catches a skill or a person editing .page-clone/ state by mistake, not
// forgery (a message can be copied); a GitHub push ruleset that lets only the app's token change those paths is the real lock.
const APP_COMMIT = /^(Sync live into staging|pdp-sync )/;

/**
 * The app's own clone of staging (under work/, never the user's checkout), up to date with the branch, no line ending
 * conversion, symbolic links checked out as plain files. With `at`, staging must still be at that commit (the reviewed plan).
 */
export function syncClone(store: Store, at?: string): string {
  const dir = path.join(ROOT, 'work', store.key, 'staging');
  if (!fs.existsSync(path.join(dir, '.git'))) {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    const r = spawnSync('git', ['clone', '-q', '-c', 'core.autocrlf=false', '-c', 'core.symlinks=false', '--branch', store.stagingBranch, store.stagingRepo, dir], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git clone of ${store.stagingRepo} failed: ${r.stderr.trim()}`);
  }
  if (git(dir, ['config', 'core.autocrlf']) !== 'false') throw new Error(`${dir} converts line endings: delete it and run again`);
  if (git(dir, ['config', 'core.symlinks']) !== 'false') throw new Error(`${dir} checks out symbolic links: delete it and run again`);
  if (git(dir, ['status', '--porcelain'])) {
    throw new Error(`${dir} has uncommitted changes from an earlier run. A new file under .page-clone/pushes/ means a push may have reached the theme without being verified: run status, and commit and push that record before anything else.`);
  }
  git(dir, ['checkout', '-q', store.stagingBranch]);
  git(dir, ['fetch', '-q', 'origin', store.stagingBranch]);
  const ahead = git(dir, ['rev-list', '--count', `FETCH_HEAD..HEAD`]);
  if (ahead !== '0') throw new Error(`${dir} has ${ahead} commit(s) not on ${store.stagingBranch} yet (an earlier push of state failed). Push them first: git -C "${dir}" pull --rebase origin ${store.stagingBranch} && git -C "${dir}" push origin HEAD:${store.stagingBranch}`);
  git(dir, ['merge', '-q', '--ff-only', 'FETCH_HEAD']);
  if (at !== undefined) {
    if (!SHA.test(at)) throw new Error(`--at needs a full commit id, got ${at}`);
    const head = git(dir, ['rev-parse', 'HEAD']);
    if (head !== at) throw new Error(`staging moved since the reviewed plan (planned at ${at.slice(0, 7)}, now ${head.slice(0, 7)}): plan again`);
  }
  const last = git(dir, ['log', '-1', '--format=%h %s', '--', `${STATE}/owned.json`, `${STATE}/live.lock.json`, `${STATE}/pushes`]);
  if (last && !APP_COMMIT.test(last.slice(last.indexOf(' ') + 1))) {
    throw new Error(`.page-clone/ state was last changed by commit "${last}", not by pdp-sync. Review it; undo it in a commit whose message starts with "pdp-sync fix:", then run again.`);
  }
  return dir;
}

/** Commits everything in the clone and pushes it to the branch: fetch and rebase first (Shopify commits too), never force. */
export function commitAndPush(dir: string, store: Store, message: string): string {
  git(dir, ['add', '-A']);
  if (!git(dir, ['status', '--porcelain'])) return git(dir, ['rev-parse', 'HEAD']);
  git(dir, ['commit', '-q', '-m', message]);
  for (let attempt = 1; ; attempt++) {
    git(dir, ['fetch', '-q', 'origin', store.stagingBranch]);
    const rebase = spawnSync('git', ['-C', dir, 'rebase', '-q', 'FETCH_HEAD'], { encoding: 'utf8' });
    if (rebase.status !== 0) {
      git(dir, ['rebase', '--abort'], { ok: true });
      throw new Error(`staging moved and the commit "${message}" does not rebase cleanly onto it. The commit is kept in ${dir}; resolve by hand, then push it.`);
    }
    const push = spawnSync('git', ['-C', dir, 'push', '-q', 'origin', `HEAD:${store.stagingBranch}`], { encoding: 'utf8' });
    if (push.status === 0) return git(dir, ['rev-parse', 'HEAD']);
    // ponytail: three tries cover Shopify committing in between; more means something else is wrong
    if (attempt === 3) throw new Error(`git push to ${store.stagingBranch} failed: ${push.stderr.trim()}. The commit is kept in ${dir}.`);
  }
}

const SHA = /^[0-9a-f]{40}$/;

/** The file as it was in a staging commit, or null. Only a full commit id and a theme or state path are accepted. */
export const showAt = (dir: string, commit: string, file: string): Buffer | null => {
  if (!SHA.test(commit) || !(isThemePath(file) || file === '.page-clone/live.lock.json')) throw new Error(`bad git object ${commit}:${file}`);
  return gitBytes(dir, ['show', '--end-of-options', `${commit}:${file}`]);
};

/** The newest staging commit holding a version of `file` whose hash is `hash`: where a rollback restores it from. */
export function findVersion(dir: string, file: string, hash: string): string | null {
  for (const c of git(dir, ['log', '--format=%H', '--', file]).split('\n').filter(Boolean)) {
    const bytes = showAt(dir, c, file);
    if (bytes && hashFile(file, bytes) === hash) return c;
  }
  return null;
}

// --- state under .page-clone/ ----------------------------------------------------------------------------------------

export type Lock = { themeId: number; takenAt: string; files: Snapshot };
export type Owned = Record<string, { push: string; date: string }>;
export type ProductState = { templateSuffix: string | null; status: string };
export type PushRecord = {
  id: string;
  store: string;
  themeId: number;
  themeRole: string;
  template: string;
  by: string;
  at: string;
  stagingCommit: string;
  added: { path: string; hash: string }[];
  updated: { path: string; before: string; after: string; restoreFrom: string }[];
  verified: boolean;
  problems: string[];
  product?: { handle: string; id: string; before: ProductState; after?: ProductState; at: string };
  checkout?: { url: string; landed: string; result: 'pass' | 'fail' | 'unconfirmed'; why: string; cartCleared: boolean; at: string };
  kaching?: string;
  rolledBack?: { at: string; by: string; verified: boolean; problems: string[] };
};

const STATE = '.page-clone';
const at = (dir: string, ...p: string[]): string => path.join(dir, STATE, ...p);

export function readLock(dir: string): Lock | null {
  if (!fs.existsSync(at(dir, 'live.lock.json'))) return null;
  const o = obj(readJson(at(dir, 'live.lock.json')), 'live.lock.json');
  return { themeId: num(o.themeId, 'lock.themeId'), takenAt: str(o.takenAt, 'lock.takenAt'), files: snapshot(o.files, 'lock.files') };
}

export function readOwned(dir: string): Owned {
  if (!fs.existsSync(at(dir, 'owned.json'))) return {};
  const o = obj(readJson(at(dir, 'owned.json')), 'owned.json');
  for (const [k, v] of Object.entries(o)) {
    const e = obj(v, `owned ${k}`);
    if (!isThemePath(k)) throw new Error(`owned.json: bad path ${k}`);
    str(e.push, `owned ${k}.push`);
    str(e.date, `owned ${k}.date`);
  }
  return o as Owned;
}

const HASH = /^[0-9a-f]{64}$/;
const PRODUCT_STATUS = /^(ACTIVE|DRAFT|ARCHIVED|UNLISTED)$/;
const PAGE_STATUS = /^(PUBLISHED|HIDDEN)$/;

/**
 * A push record, checked field by field. Records live in the staging repo, which skills can also commit to, so a record
 * is treated as untrusted input: shapes here, and what it may touch is checked again by rollback against owned.json.
 */
export function readRecord(dir: string, id: string): PushRecord {
  if (!/^[\w.-]+$/.test(id)) throw new Error(`bad push id ${id}`);
  const file = at(dir, 'pushes', `${id}.json`);
  if (!fs.existsSync(file)) throw new Error(`no push record ${id} in staging`);
  // Each commit that wrote this record must be pdp-sync's, for this push (same ceiling as APP_COMMIT: a mistake, not forgery).
  const mine = new RegExp(`^(pdp-sync (push|publish|rollback) ${id.replaceAll('.', '\\.')}([: ]|$)|pdp-sync fix:)`);
  const foreign = git(dir, ['log', '--format=%h %s', '--', `${STATE}/pushes/${id}.json`]).split('\n').filter((l) => l && !mine.test(l.slice(l.indexOf(' ') + 1)));
  if (foreign.length) throw new Error(`push record ${id} was written outside pdp-sync (${foreign.join('; ')}): refusing it`);
  const o = obj(readJson(file), id);
  const bad = (what: string): never => {
    throw new Error(`push record ${id}: bad ${what}`);
  };
  if (o.id !== id) bad('id');
  num(o.themeId, 'themeId');
  if (typeof o.verified !== 'boolean') bad('verified');
  if (o.themeRole !== 'live' && o.themeRole !== 'development') bad('themeRole');
  const template = str(o.template, 'template');
  if (!/^templates\/(product|page)\.[\w-]+\.json$/.test(template)) bad('template');
  if (!SHA.test(str(o.stagingCommit, 'stagingCommit'))) bad('stagingCommit');
  if (!Array.isArray(o.added) || !Array.isArray(o.updated)) bad('added/updated');
  for (const a of o.added as unknown[]) {
    const e = obj(a, 'added');
    if (!isThemePath(str(e.path, 'added.path')) || !HASH.test(str(e.hash, 'added.hash'))) bad('added entry');
  }
  for (const u of o.updated as unknown[]) {
    const e = obj(u, 'updated');
    if (!isThemePath(str(e.path, 'updated.path')) || !HASH.test(str(e.before, 'before')) || !HASH.test(str(e.after, 'after')) || !SHA.test(str(e.restoreFrom, 'restoreFrom'))) bad('updated entry');
  }
  if (o.product !== undefined) {
    // `product` holds a page for a page template: the id's type and the statuses must match the template.
    const p = obj(o.product, 'product');
    const page = template.startsWith('templates/page.');
    if (!(page ? /^gid:\/\/shopify\/Page\/\d+$/ : /^gid:\/\/shopify\/Product\/\d+$/).test(str(p.id, 'product.id'))) bad('product.id');
    for (const k of ['before', 'after'] as const) {
      if (p[k] === undefined && k === 'after') continue;
      const s = obj(p[k], `product.${k}`);
      if (!(page ? PAGE_STATUS : PRODUCT_STATUS).test(str(s.status, 'status')) || !(s.templateSuffix === null || (typeof s.templateSuffix === 'string' && /^[\w-]*$/.test(s.templateSuffix)))) bad(`product.${k}`);
    }
  }
  return o as unknown as PushRecord;
}

const write = (file: string, value: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};
export const writeLock = (dir: string, lock: Lock): void => write(at(dir, 'live.lock.json'), lock);
export const writeOwned = (dir: string, owned: Owned): void =>
  write(at(dir, 'owned.json'), Object.fromEntries(Object.entries(owned).sort(([a], [b]) => (a < b ? -1 : 1))));
export const writeRecord = (dir: string, record: PushRecord): void => write(at(dir, 'pushes', `${record.id}.json`), record);
