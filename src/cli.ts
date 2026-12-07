#!/usr/bin/env node
// pdp-sync: moves new product pages from a store's staging theme to its live theme, and keeps staging in step with live.
// Usage: node src/cli.ts <command> --store <name> [options]. See README.md.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  checkPush, diff, diffSize, hashFile, isProtected, isThemePath, namedBy, pdpFiles, planPull, shopImages, unreferenced, verifyRollback, verifyUpload,
  type PullStep, type Snapshot,
} from './rules.ts';
import { deleteFiles, listThemes, pullTheme, readTheme, uploadFiles, writeTarget, type Theme } from './shopify.ts';
import {
  commitAndPush, findVersion, git, loadStore, readLock, readOwned, readRecord, showAt, syncClone, writeLock, writeOwned, writeRecord,
  type Owned, type PushRecord, type Store,
} from './staging.ts';
import { appScopes, publish, restoreProduct, scopeProblems } from './publish.ts';
import { checkoutTest } from './checkout.ts';
import { addSkeleton, buildCheck, land, prompt } from './studio.ts';

const USAGE = `usage: node src/cli.ts <command> --store <name>
  status                                         live vs lock vs staging (read-only)
  pull [--dry-run]                               bring live into staging
  plan --template <file> [--include <file>...]   what a push would upload, or why it is blocked (read-only)
  push --template <file> [--include <file>...]   upload the PDP's files, then prove nothing else changed
  publish --push <id> --handle <handle>          product or page: template suffix, shown (Active / published),
                                                 Kaching flag, checkout test
  checkout-test --url <url>                      add to cart > cart > checkout in a browser, then clear the cart
  rollback --push <id> [--dry-run]               undo one push
  (push, publish and rollback take --at <commit>: refuse unless staging is still at the commit a reviewer saw)
  access                                         the connector app's scopes: products, pages and Files, no themes (read-only)
  PDP Studio builds (pdp-build.yml), --request is the form as JSON:
  build-check --template <file> --skeleton <id> --request <json>          refuse a build before it starts (read-only)
  build-prompt --template <file> --skeleton <id> --request <json> --brand-brain <dir> --out <dir> --staging <dir>   print the prompt
  land --template <file> --skeleton <id> --request <json> --from <dir> --run <id>   the build's new files into staging
  skeleton-add --data <json>   a skeleton from the Studio's Skeletons › Upload into staging`;

const say = (s = ''): void => console.log(s);
const fail = (m: string): never => {
  throw new Error(m);
};
const list = (title: string, items: readonly string[], verbose = true): void => {
  say(`${title}: ${items.length}`);
  if (verbose) for (const i of items) say(`  ${i}`);
};
// PDP_SYNC_BY: the Studio user who asked for the run (the workflow's token belongs to whoever set it up).
const who = (): string => (process.env.PDP_SYNC_BY || process.env.GITHUB_ACTOR || os.userInfo().username).slice(0, 200);
const byFolder = (paths: readonly string[]): string =>
  Object.entries(Object.groupBy(paths, (p) => p.split('/')[0] ?? '')).map(([k, v]) => `${k} ${v?.length ?? 0}`).join(', ');

/** A theme read from the store into a temp folder: its snapshot, its text, and the folder to copy bytes from. */
function readRemote(store: Store, themeId: number): { dir: string; snapshot: Snapshot; text: Map<string, string> } {
  const dir = pullTheme(store.store, themeId);
  return { dir, ...readTheme(dir) };
}
const cleanup = (dir: string): void => fs.rmSync(dir, { recursive: true, force: true });

// --- status ----------------------------------------------------------------------------------------------------------

function status(store: Store, verbose: boolean): void {
  const themes = listThemes(store.store);
  const target = themes.find((t) => t.id === store.liveThemeId);
  const actualLive = themes.find((t) => t.role === 'live');
  if (!target) throw new Error(`theme ${store.liveThemeId} is not on ${store.store}`);
  if (actualLive?.id !== target.id && target.role !== 'development') say(`WARNING: the store's live theme is now ${actualLive?.id} "${actualLive?.name}", not ${target.id}: update stores/${store.key}.json`);
  if (!themes.some((t) => t.id === store.stagingThemeId)) say(`WARNING: staging theme ${store.stagingThemeId} is not on the store`);
  const dir = syncClone(store);
  const lock = readLock(dir);
  const owned = readOwned(dir);
  const live = readRemote(store, target.id);
  try {
    const staging = readTheme(dir);
    const vsLock = lock ? diff(lock.files, live.snapshot) : null;
    const d = diff(live.snapshot, staging.snapshot); // added: staging-only, removed: live-only, changed: differ
    const identical = Object.keys(live.snapshot).filter((p) => staging.snapshot[p] === live.snapshot[p]).length;
    // The plan counted with line endings normalised and JSON as plain text; JSON compared semantically can only differ less.
    const asText = (base: string, p: string): string => hashFile(`${p}.txt`, fs.readFileSync(path.join(base, p)));
    const textDiffer = Object.keys(live.snapshot).filter((p) => p in staging.snapshot && asText(live.dir, p) !== asText(dir, p));
    say(`live     ${target.id} "${target.name}" (${target.role}): ${Object.keys(live.snapshot).length} files; ${vsLock === null ? 'no lock yet (first pull not run)' : diffSize(vsLock) ? `CHANGED since the last pull: ${vsLock.added.length} added, ${vsLock.removed.length} removed, ${vsLock.changed.length} changed` : 'same as the lock'}`);
    say(`lock     ${lock ? `taken ${lock.takenAt} from theme ${lock.themeId}, ${Object.keys(lock.files).length} files` : 'none'}`);
    say(`staging  ${store.stagingBranch} @ ${git(dir, ['rev-parse', '--short', 'HEAD'])}: ${Object.keys(staging.snapshot).length} files; vs live: ${identical} identical, ${d.changed.length} differ, ${d.added.length} staging-only, ${d.removed.length} live-only; owned ${Object.keys(owned).length}`);
    say(`         differ by folder: ${byFolder(d.changed) || 'none'}`);
    say(`         compared as plain text (line endings only, as in the plan): ${textDiffer.length} differ; ${textDiffer.length - d.changed.length} of those are JSON that is the same once parsed`);
    if (verbose) {
      if (vsLock) for (const [k, v] of Object.entries(vsLock)) list(`live ${k} since the lock`, v);
      list('differ', d.changed);
      list('staging-only', d.added);
      list('live-only', d.removed);
      list('differ as plain text only (same once parsed)', textDiffer.filter((p) => !d.changed.includes(p)));
    }
  } finally {
    cleanup(live.dir);
  }
}

// --- pull ------------------------------------------------------------------------------------------------------------

const PULL_WORDS: Record<PullStep['reason'], string> = {
  'first-pull': 'take live (first pull, no lock: live wins)',
  'new-on-live': 'take live (only on live)',
  'live-changed': 'take live (changed on live)',
  'staging-dropped': 'take live, DROPPING a staging change (both changed)',
  'shared-reverted': 'take live, REVERTING a staging edit to a shared file',
  'owned-restored': 'take live, RESTORING a builder file deleted in staging (rollback removes it from live)',
  'deleted-on-live': 'delete in staging (deleted on live)',
  'owned-edit': 'keep staging (unpushed edit to a builder file)',
  'new-pdp-file': 'keep staging (not on live yet)',
};

function pull(store: Store, dryRun: boolean): void {
  const dir = syncClone(store);
  const lock = readLock(dir);
  const owned = readOwned(dir);
  if (lock && lock.themeId !== store.liveThemeId) throw new Error(`the lock is from theme ${lock.themeId}, the store file names ${store.liveThemeId}: a new live theme needs a deliberate first pull (delete the lock in a reviewed commit)`);
  const live = readRemote(store, store.liveThemeId);
  try {
    const staging = readTheme(dir);
    const steps = planPull(live.snapshot, staging.snapshot, lock?.files ?? null, new Set(Object.keys(owned)));
    say(`pull: live theme ${store.liveThemeId} (${Object.keys(live.snapshot).length} files) into ${store.stagingBranch} @ ${git(dir, ['rev-parse', '--short', 'HEAD'])} (${Object.keys(staging.snapshot).length} files); base: ${lock ? `lock of ${lock.takenAt}` : 'none, first pull'}`);
    const groups = Object.groupBy(steps, (s) => s.reason);
    for (const [reason, items] of Object.entries(groups)) list(PULL_WORDS[reason as PullStep['reason']], (items ?? []).map((s) => s.path));
    const writes = steps.filter((s) => s.action !== 'keep');
    say(`${dryRun ? 'dry run: would change' : 'changing'} ${writes.length} staging file(s); then the lock is set to live's ${Object.keys(live.snapshot).length} files`);
    if (dryRun) return;
    for (const s of writes) {
      const target = path.join(dir, s.path);
      if (s.action === 'delete') fs.rmSync(target, { force: true });
      else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(path.join(live.dir, s.path), target);
      }
    }
    const nextOwned: Owned = { ...owned };
    for (const s of steps) if (s.action === 'delete') delete nextOwned[s.path];
    writeOwned(dir, nextOwned);
    writeLock(dir, { themeId: store.liveThemeId, takenAt: new Date().toISOString(), files: live.snapshot });
    const commit = commitAndPush(dir, store, `Sync live into staging\n\npdp-sync pull from theme ${store.liveThemeId}: ${writes.length} file(s) from live, lock updated.`);
    say(`done: ${store.stagingBranch} @ ${commit.slice(0, 7)}`);
  } finally {
    cleanup(live.dir);
  }
}

// --- plan and push ---------------------------------------------------------------------------------------------------

type Prepared = {
  dir: string;
  theme: Theme;
  live: { dir: string; snapshot: Snapshot; text: Map<string, string> };
  staging: Snapshot;
  check: ReturnType<typeof checkPush>;
  pdp: ReturnType<typeof pdpFiles>;
  orphans: string[];
  restore: PushRecord['updated'];
  problems: string[];
  owned: Owned;
};

/** The store's Files the PDP's JSON files name, each asked for on the storefront CDN: 200 is there, 404 is missing. */
async function missingImages(store: Store, dir: string, files: string[]): Promise<string[]> {
  const names = new Set(files.filter((f) => f.endsWith('.json')).flatMap((f) => shopImages(fs.readFileSync(path.join(dir, f), 'utf8'))));
  const problems: string[] = [];
  for (const name of names) {
    const res = await fetch(`https://${store.domain}/cdn/shop/files/${encodeURIComponent(name)}`, { method: 'HEAD' }).catch(() => null);
    if (res?.status === 200) continue;
    // ponytail: no retry; a 429 or a bot check blocks the plan until it is run again
    problems.push(res?.status === 404 ? `rule 6: ${name}: named by the PDP but not in the store's Files (Shopify would refuse the template)` : `rule 6: ${name}: could not check the store's Files (${res ? `HTTP ${res.status}` : 'no answer'}); run again`);
  }
  return problems;
}

async function prepare(store: Store, template: string, include: string[], at?: string): Promise<Prepared> {
  for (const f of [template, ...include]) if (!isThemePath(f)) throw new Error(`not a theme file path: ${f}`);
  if (!/^templates\/(product|page)\.[\w-]+\.json$/.test(template)) throw new Error(`--template must be templates/product.<suffix>.json or templates/page.<suffix>.json, got ${template}`);
  const theme = listThemes(store.store).find((t) => t.id === store.liveThemeId);
  if (!theme) throw new Error(`theme ${store.liveThemeId} is not on ${store.store}`);
  const dir = syncClone(store, at);
  const lock = readLock(dir);
  const owned = readOwned(dir);
  const staging = readTheme(dir);
  const live = readRemote(store, theme.id);
  const ownedSet = new Set(Object.keys(owned));
  const stagingPaths = new Set(Object.keys(staging.snapshot));
  const livePaths = new Set(Object.keys(live.snapshot));
  const pdp = pdpFiles(template, include, staging.text, stagingPaths, livePaths, ownedSet);
  const check = checkPush({ live: live.snapshot, lock: lock?.files ?? null, staging: staging.snapshot, owned: ownedSet, pdp, protectedPaths: store.protected });
  const problems = check.blocks.map((b) => `rule ${b.rule}: ${b.path}: ${b.why}`);
  if (lock && lock.themeId !== theme.id) problems.unshift(`rule 1: the lock is from theme ${lock.themeId}, not ${theme.id}`);
  // A live file that already names a new file (a dead render or asset_url) would change the moment it lands.
  problems.push(...namedBy(live.text, check.add).map((n) => `rule 2: ${n} on live, which would change when it appears`));
  // A push is only allowed if it can be undone: each file it updates needs its live version somewhere in staging's history.
  const restore = check.update.map((p) => {
    const before = live.snapshot[p] ?? '';
    const from = findVersion(dir, p, before);
    if (!from) problems.push(`undo: the live version of ${p} is in no staging commit, so a rollback could not restore it`);
    return { path: p, before, after: staging.snapshot[p] ?? '', restoreFrom: from ?? '' };
  });
  problems.push(...(await missingImages(store, dir, pdp.files.filter((f) => f in staging.snapshot))));
  const orphans = unreferenced(staging.text, stagingPaths, livePaths).filter((p) => !pdp.files.includes(p));
  return { dir, theme, live, staging: staging.snapshot, check, pdp, orphans, restore, problems, owned };
}

function report(store: Store, template: string, p: Prepared): void {
  say(`plan: ${template} -> theme ${p.theme.id} "${p.theme.name}" (${p.theme.role}) on ${store.store}`);
  list('upload, new on live', p.check.add);
  list('upload, update of an owned file', p.check.update);
  list('owned and already identical on live (not uploaded)', p.check.same);
  list('needed from live as it is', p.pdp.needed.filter((x) => !p.pdp.files.includes(x)));
  list('names built at runtime, not followed (pass the files with --include)', p.pdp.dynamic);
  list('staging-only files nothing names (not in this push)', p.orphans);
  const suffix = template.replace(/^templates\/\w+\.|\.json$/g, '');
  say(`preview after the push: https://${store.domain}/${template.startsWith('templates/page.') ? 'pages/<any page on live>' : 'products/<handle>'}?view=${suffix}`);
}

async function plan(store: Store, template: string, include: string[]): Promise<boolean> {
  const p = await prepare(store, template, include);
  try {
    report(store, template, p);
    if (p.problems.length) {
      list('BLOCKED', p.problems);
      return false;
    }
    say(p.check.add.length + p.check.update.length ? `READY: push would upload ${p.check.add.length + p.check.update.length} file(s) and nothing else` : 'nothing to push: live already has this PDP');
    return true;
  } finally {
    cleanup(p.live.dir);
  }
}

async function push(store: Store, template: string, include: string[], at?: string): Promise<boolean> {
  const theme = writeTarget(store.store, store.liveThemeId); // refuses live without PDP_SYNC_ALLOW_LIVE=1, before any work
  const p = await prepare(store, template, include, at);
  try {
    report(store, template, p);
    if (p.problems.length) {
      list('BLOCKED, nothing uploaded', p.problems);
      return false;
    }
    const paths = [...p.check.add, ...p.check.update];
    if (!paths.length) {
      say('nothing to push: live already has this PDP');
      return true;
    }
    const at = new Date().toISOString();
    const record: PushRecord = {
      id: `${at.replace(/[:.]/g, '-')}-${path.basename(template, '.json')}`,
      store: store.store,
      themeId: theme.id,
      themeRole: theme.role,
      template,
      by: who(),
      at,
      stagingCommit: git(p.dir, ['rev-parse', 'HEAD']),
      added: p.check.add.map((f) => ({ path: f, hash: p.staging[f] ?? '' })),
      updated: p.restore,
      verified: false,
      problems: ['upload started; not verified yet (the run stopped before it could check)'],
    };
    // The bytes are read now, before the commit below rebases onto whatever staging gained since the checks, and must be
    // exactly what was checked: nothing a later commit brought in can reach live.
    const files = Object.fromEntries(paths.map((f) => [f, fs.readFileSync(path.join(p.dir, f))]));
    const drift = Object.entries(files).filter(([f, bytes]) => hashFile(f, bytes) !== p.staging[f]).map(([f]) => f);
    if (drift.length) throw new Error(`changed in the clone after the checks, nothing uploaded: ${drift.join(', ')}`);
    // Committed and pushed before the upload, with the adds owned by this push: if the run dies (a CI runner keeps nothing),
    // staging still holds a record that rollback accepts. If this commit fails, nothing is uploaded.
    writeRecord(p.dir, record);
    writeOwned(p.dir, { ...p.owned, ...Object.fromEntries(p.check.add.map((f) => [f, { push: record.id, date: at }])) });
    commitAndPush(p.dir, store, `pdp-sync push ${record.id}: started`);
    say(`uploading ${paths.length} file(s) to theme ${theme.id} (${theme.role})...`);
    let refused: string[];
    try {
      refused = uploadFiles(store.store, theme, files);
    } catch (e) {
      refused = [`the upload stopped: ${e instanceof Error ? e.message : String(e)}`];
    }
    // Whatever happened, read live back: the record must say what is really there.
    const after = readRemote(store, theme.id);
    try {
      const uploaded = Object.fromEntries(paths.map((f) => [f, p.staging[f] ?? '']));
      record.problems = [...refused, ...verifyUpload(p.live.snapshot, after.snapshot, uploaded)];
      record.verified = record.problems.length === 0;
      // What is on live now is recorded, with the hash it landed with (Shopify may rewrite a file): a rollback undoes exactly that.
      record.added = record.added.filter((a) => a.path in after.snapshot).map((a) => ({ path: a.path, hash: after.snapshot[a.path] ?? a.hash }));
      record.updated = record.updated.filter((u) => after.snapshot[u.path] !== u.before).map((u) => ({ ...u, after: after.snapshot[u.path] ?? u.after }));
      const owned: Owned = { ...p.owned };
      for (const a of record.added) owned[a.path] = { push: record.id, date: at };
      writeOwned(p.dir, owned);
      writeRecord(p.dir, record);
      // Only a proven push moves the lock: otherwise the next push stops on rule 1 until someone looks.
      if (record.verified) writeLock(p.dir, { themeId: theme.id, takenAt: new Date().toISOString(), files: after.snapshot });
      const commit = commitAndPush(p.dir, store, `pdp-sync push ${record.id}${record.verified ? '' : ' (NOT VERIFIED)'}`);
      say(`live before: ${Object.keys(p.live.snapshot).length} files; after: ${Object.keys(after.snapshot).length} files; ${diffSize(diff(p.live.snapshot, after.snapshot))} changed`);
      say(`push record: ${record.id} (staging ${commit.slice(0, 7)})`);
      if (!record.verified) {
        list('PUSH NOT VERIFIED: live differs from the pre-push snapshot outside the pushed files, or a file did not land', record.problems);
        say(`look at live now; undo with: node src/cli.ts rollback --store ${store.key} --push ${record.id}`);
        return false;
      }
      say(`VERIFIED: live differs from the pre-push snapshot only in the ${paths.length} pushed file(s)`);
      return true;
    } finally {
      cleanup(after.dir);
    }
  } finally {
    cleanup(p.live.dir);
  }
}

// --- rollback --------------------------------------------------------------------------------------------------------

async function rollback(store: Store, id: string, dryRun: boolean, at?: string): Promise<boolean> {
  const dir = syncClone(store, at);
  const record = readRecord(dir, id);
  if (record.rolledBack) throw new Error(`${id} was already rolled back at ${record.rolledBack.at}`);
  if (record.themeId !== store.liveThemeId) throw new Error(`${id} went to theme ${record.themeId}, the store file names ${store.liveThemeId}`);
  // The record is in a repo skills also write to: it may only touch builder files this push added, never a protected path.
  const owned = readOwned(dir);
  const forged = [
    ...record.added.filter((a) => owned[a.path]?.push !== id).map((a) => `${a.path}: not in owned.json as added by this push`),
    ...record.updated.filter((u) => !owned[u.path]).map((u) => `${u.path}: not in owned.json`),
    ...[...record.added, ...record.updated].filter((f) => isProtected(f.path, store.protected)).map((f) => `${f.path}: protected path`),
    ...(record.product && record.themeRole !== 'live' ? [`${record.product.handle}: publish only runs on a live push`] : []),
  ];
  if (forged.length) {
    list('BLOCKED: this record names files a push could not have written', forged);
    return false;
  }
  const theme = dryRun ? (listThemes(store.store).find((t) => t.id === record.themeId) ?? fail(`theme ${record.themeId} is gone`)) : writeTarget(store.store, record.themeId);
  const pre = readRemote(store, theme.id);
  try {
    // An update already at its earlier content (the upload never landed) needs nothing.
    const toRestore = record.updated.filter((u) => pre.snapshot[u.path] !== u.before);
    const toDelete = record.added.map((a) => a.path).filter((p) => p in pre.snapshot);
    // Refuse when a file moved after this push (a later push or a hand edit), or when another live page still names a file
    // this push added (a later PDP that reused it): undo or look at that first.
    const blocked = [
      ...record.added.filter((a) => a.path in pre.snapshot && pre.snapshot[a.path] !== a.hash).map((a) => `${a.path}: changed on live after this push`),
      ...toRestore.filter((u) => pre.snapshot[u.path] !== u.after).map((u) => `${u.path}: changed on live after this push`),
      ...namedBy(pre.text, toDelete).map((n) => `${n} on live, which would break`),
    ];
    if (blocked.length) {
      list('BLOCKED (roll back the later push first, or look)', blocked);
      return false;
    }
    if (dryRun) {
      say(`rollback ${id} on theme ${theme.id} "${theme.name}" (${theme.role}), dry run:`);
      if (record.product) say(`${record.product.handle}: back to template suffix ${record.product.before.templateSuffix ?? '(default)'}, status ${record.product.before.status}`);
      list('delete (added by this push)', toDelete);
      list('restore (updated by this push)', toRestore.map((u) => `${u.path} from staging ${u.restoreFrom.slice(0, 7)}`));
      say('nothing else on live is touched');
      return true;
    }
    const restored: Record<string, Uint8Array> = {};
    for (const u of toRestore) {
      const bytes = showAt(dir, u.restoreFrom, u.path);
      if (!bytes || hashFile(u.path, bytes) !== u.before) throw new Error(`cannot find the earlier ${u.path} at staging ${u.restoreFrom}`);
      restored[u.path] = bytes;
    }
    // 1. the product (or page) first, so nothing live points at a template about to go
    if (record.product) {
      await restoreProduct(store, record);
      say(`${record.product.handle}: back to template suffix ${record.product.before.templateSuffix ?? '(default)'}, status ${record.product.before.status}`);
    }
    // 2. delete what the push added, 3. restore what it updated
    const refused: string[] = [];
    const attempt = (what: string, run: () => string[]): void => {
      try {
        refused.push(...run());
      } catch (e) {
        refused.push(`${what} stopped: ${e instanceof Error ? e.message : String(e)}`);
      }
    };
    if (toDelete.length) {
      say(`deleting ${toDelete.length} file(s) from theme ${theme.id} (${theme.role})...`);
      attempt('the delete', () => deleteFiles(store.store, theme, toDelete));
    }
    if (Object.keys(restored).length) {
      say(`restoring ${Object.keys(restored).length} file(s)...`);
      attempt('the restore', () => uploadFiles(store.store, theme, restored));
    }
    const post = readRemote(store, theme.id);
    try {
      const restoredHashes = Object.fromEntries(toRestore.map((u) => [u.path, u.before]));
      const problems = [...refused, ...verifyRollback(pre.snapshot, post.snapshot, toDelete, restoredHashes)];
      const prePushLock = showAt(dir, record.stagingCommit, '.page-clone/live.lock.json');
      const prePush = prePushLock ? (JSON.parse(prePushLock.toString('utf8')) as { files: Snapshot }).files : null;
      const sincePush = prePush ? diff(prePush, post.snapshot) : null;
      // A file this push named that is still not as it was before the push is this rollback's problem, not someone else's.
      const named = new Set([...record.added, ...record.updated].map((f) => f.path));
      for (const f of sincePush ? [...sincePush.added, ...sincePush.removed, ...sincePush.changed] : []) if (named.has(f)) problems.push(`${f} is not back to its pre-push state`);
      record.rolledBack = { at: new Date().toISOString(), by: who(), verified: problems.length === 0, problems };
      writeRecord(dir, record);
      for (const p of toDelete) if (!(p in post.snapshot)) delete owned[p];
      writeOwned(dir, owned);
      const lock = readLock(dir);
      if (problems.length === 0 && lock && diffSize(diff(lock.files, pre.snapshot)) === 0) writeLock(dir, { themeId: theme.id, takenAt: new Date().toISOString(), files: post.snapshot });
      else say('lock left as it was (the rollback is not verified, or live had moved from the lock before it): run status');
      const commit = commitAndPush(dir, store, `pdp-sync rollback ${record.id}${problems.length ? ' (NOT VERIFIED)' : ''}`);
      say(`live before rollback: ${Object.keys(pre.snapshot).length} files; after: ${Object.keys(post.snapshot).length} files; staging ${commit.slice(0, 7)}`);
      if (sincePush) {
        say(diffSize(sincePush) === 0 ? 'live now equals the pre-push snapshot' : `live differs from the pre-push snapshot in ${diffSize(sincePush)} file(s):`);
        for (const [k, v] of Object.entries(sincePush)) for (const f of v) say(`  ${k} ${f}${named.has(f) ? '' : ' (not touched by this push)'}`);
      }
      if (problems.length) {
        list('ROLLBACK NOT VERIFIED', problems);
        return false;
      }
      say(`VERIFIED: removed ${toDelete.length}, restored ${Object.keys(restored).length}, nothing else changed`);
      return true;
    } finally {
      cleanup(post.dir);
    }
  } finally {
    cleanup(pre.dir);
  }
}

// --- main ------------------------------------------------------------------------------------------------------------

async function main(): Promise<number> {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      store: { type: 'string' },
      template: { type: 'string' },
      include: { type: 'string', multiple: true },
      'dry-run': { type: 'boolean' },
      push: { type: 'string' },
      handle: { type: 'string' },
      url: { type: 'string' },
      at: { type: 'string' },
      verbose: { type: 'boolean' },
      help: { type: 'boolean' },
      skeleton: { type: 'string' },
      request: { type: 'string' },
      from: { type: 'string' },
      run: { type: 'string' },
      'brand-brain': { type: 'string' },
      out: { type: 'string' },
      staging: { type: 'string' },
      data: { type: 'string' },
    },
  });
  const [cmd] = positionals;
  if (o.help || !cmd) {
    say(USAGE);
    return cmd ? 0 : 2;
  }
  const need = (v: string | undefined, flag: string): string => {
    if (!v) throw new Error(`${cmd} needs --${flag}\n${USAGE}`);
    return v;
  };
  const store = loadStore(need(o.store, 'store'));
  switch (cmd) {
    case 'status': status(store, o.verbose ?? false); return 0;
    case 'pull': pull(store, o['dry-run'] ?? false); return 0;
    case 'plan': return (await plan(store, need(o.template, 'template'), o.include ?? [])) ? 0 : 1;
    case 'push': return (await push(store, need(o.template, 'template'), o.include ?? [], o.at)) ? 0 : 1;
    case 'rollback': return (await rollback(store, need(o.push, 'push'), o['dry-run'] ?? false, o.at)) ? 0 : 1;
    case 'publish': return (await publish(store, need(o.push, 'push'), need(o.handle, 'handle'), o.at)) ? 0 : 1;
    case 'checkout-test': {
      const r = await checkoutTest(store, need(o.url, 'url'));
      say(`checkout test: ${r.result.toUpperCase()}: landed on ${r.landed}; ${r.why}; cart ${r.cartCleared ? 'cleared' : 'NOT CLEARED'}`);
      return r.result === 'fail' || !r.cartCleared ? 1 : 0;
    }
    case 'access': {
      const granted = await appScopes(store);
      const problems = scopeProblems(granted);
      say(`connector app on ${store.store}: ${granted.join(', ') || '(no scopes)'}`);
      for (const p of problems) say(`PROBLEM: ${p}`);
      say(problems.length ? 'NOT READY' : 'READY: products, pages and Files, no theme access');
      return problems.length ? 1 : 0;
    }
    case 'build-check': buildCheck(store, need(o.template, 'template'), need(o.skeleton, 'skeleton'), need(o.request, 'request')); return 0;
    case 'build-prompt': say(prompt(store, need(o.template, 'template'), need(o.skeleton, 'skeleton'), need(o.request, 'request'), need(o['brand-brain'], 'brand-brain'), need(o.out, 'out'), need(o.staging, 'staging'))); return 0;
    case 'land': {
      const run = Number(need(o.run, 'run'));
      if (!Number.isSafeInteger(run)) throw new Error('--run must be the workflow run id');
      return land(store, need(o.template, 'template'), need(o.skeleton, 'skeleton'), need(o.request, 'request'), need(o.from, 'from'), run) ? 0 : 1;
    }
    case 'skeleton-add': return addSkeleton(store, need(o.data, 'data')) ? 0 : 1;
    default: throw new Error(`unknown command ${cmd}\n${USAGE}`);
  }
}

main().then((code) => process.exit(code), (e: unknown) => {
  console.error(`ERROR: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
