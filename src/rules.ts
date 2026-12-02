// The rules of docs/PLAN.md section 4 as pure functions: comparing files, the pull merge, the push guard and
// working out a PDP's files from its template. No network, no disk: src/cli.ts does the I/O.
import { createHash } from 'node:crypto';

/** Theme path -> hash of its normalised content. */
export type Snapshot = Record<string, string>;

const THEME_PATH = /^(assets|blocks|config|layout|locales|sections|snippets|templates)\/[^\\:*?"<>|]+$/;
/** A path inside a theme folder, with nothing that could escape it or confuse a command line. */
export const isThemePath = (p: string): boolean => THEME_PATH.test(p) && !p.split('/').some((s) => s === '' || s === '.' || s === '..');

// ponytail: an extension list; a text type Shopify serves that is not here is compared byte for byte (stricter, never looser).
const TEXT = /\.(liquid|json|css|js|svg|txt|md|html|scss)$/i;

// Shopify drops empty "blocks", "block_order" and "settings" and reorders keys when it saves a template: neither is a change.
const canonical = (key: string, v: unknown): unknown => {
  if (['blocks', 'block_order', 'settings'].includes(key) && v !== null && typeof v === 'object' && Object.keys(v).length === 0) return undefined;
  if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
    return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }
  return v;
};

/** Shopify's leading comment ("/* ... *\/") on a JSON template, removed. */
export const stripComment = (text: string): string => text.replace(/^﻿?\s*\/\*[\s\S]*?\*\/\s*/, '');

/**
 * What two copies of a file are compared on: text with line endings as LF, JSON parsed and re-serialised with sorted keys
 * (comment header and Shopify's empty keys dropped), anything else byte for byte.
 */
export function normalise(path: string, bytes: Uint8Array): string | Uint8Array {
  if (!TEXT.test(path)) return bytes;
  const text = Buffer.from(bytes).toString('utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
  if (path.toLowerCase().endsWith('.json')) {
    try {
      return JSON.stringify(JSON.parse(stripComment(text)), canonical);
    } catch {
      // not valid JSON (a hand-edited locale, say): compared as text, which can only report more changes, never fewer
    }
  }
  return text;
}

export const hashFile = (path: string, bytes: Uint8Array): string => createHash('sha256').update(normalise(path, bytes)).digest('hex');

export type Diff = { added: string[]; removed: string[]; changed: string[] };

/** What changed from `a` to `b`. */
export function diff(a: Snapshot, b: Snapshot): Diff {
  const out: Diff = { added: [], removed: [], changed: [] };
  for (const p of Object.keys(b)) if (!(p in a)) out.added.push(p);
  for (const p of Object.keys(a)) {
    if (!(p in b)) out.removed.push(p);
    else if (a[p] !== b[p]) out.changed.push(p);
  }
  for (const list of Object.values(out)) list.sort();
  return out;
}

export const diffSize = (d: Diff): number => d.added.length + d.removed.length + d.changed.length;

// ---------------------------------------------------------------------------------------------------------------------
// Pull: three-way, the lock (live at the last pull) is the base. Live wins except for an unpushed edit to a builder file.

export type PullStep =
  | { path: string; action: 'take-live'; reason: 'first-pull' | 'new-on-live' | 'live-changed' | 'staging-dropped' | 'shared-reverted' | 'owned-restored' }
  | { path: string; action: 'delete'; reason: 'deleted-on-live' }
  | { path: string; action: 'keep'; reason: 'owned-edit' | 'new-pdp-file' };

/**
 * One step per file that differs between live and staging, or that live deleted since the base. Files that are the same
 * on both sides get no step. `base` is null on the first pull: every file on both sides takes live's version.
 */
export function planPull(live: Snapshot, staging: Snapshot, base: Snapshot | null, owned: ReadonlySet<string>): PullStep[] {
  const steps: PullStep[] = [];
  const paths = new Set([...Object.keys(live), ...Object.keys(staging), ...Object.keys(base ?? {})]);
  for (const path of [...paths].sort()) {
    const [l, s, b] = [live[path], staging[path], base?.[path]];
    if (l === undefined) {
      if (base && b !== undefined) {
        if (s !== undefined || owned.has(path)) steps.push({ path, action: 'delete', reason: 'deleted-on-live' });
      } else if (s !== undefined) steps.push({ path, action: 'keep', reason: 'new-pdp-file' });
      continue;
    }
    if (l === s) continue;
    if (!base) {
      steps.push({ path, action: 'take-live', reason: s === undefined ? 'new-on-live' : 'first-pull' });
      continue;
    }
    const liveChanged = l !== b;
    const stagingChanged = s !== b;
    if (liveChanged) steps.push({ path, action: 'take-live', reason: stagingChanged ? 'staging-dropped' : 'live-changed' });
    // A builder file deleted in staging comes back: keeping the delete would block every push (rule 3); rollback removes it.
    else if (owned.has(path)) steps.push(s === undefined ? { path, action: 'take-live', reason: 'owned-restored' } : { path, action: 'keep', reason: 'owned-edit' });
    else steps.push({ path, action: 'take-live', reason: 'shared-reverted' });
  }
  return steps;
}

// ---------------------------------------------------------------------------------------------------------------------
// Which files a PDP is: its template and what that names, followed through the files that would be pushed.

const LIQUID_COMMENT = /{%-?\s*comment\s*-?%}[\s\S]*?{%-?\s*endcomment\s*-?%}/g;

/** The theme files a template, section group or Liquid file names, plus the names it builds at runtime (invisible here). */
export function references(path: string, text: string): { paths: string[]; dynamic: string[] } {
  const paths = new Set<string>();
  const dynamic: string[] = [];
  if (path.endsWith('.json')) {
    let json: unknown;
    try {
      json = JSON.parse(stripComment(text.replace(/\r\n/g, '\n')));
    } catch {
      return { paths: [], dynamic: [`${path} is not valid JSON`] };
    }
    // The file itself (a template, or a section group whose own "type" is "header" etc.) names nothing by its type.
    const walk = (node: unknown, kind: 'file' | 'section' | 'block'): void => {
      if (node === null || typeof node !== 'object') return;
      const rec = node as Record<string, unknown>;
      if (kind !== 'file' && typeof rec.type === 'string' && !rec.type.startsWith('shopify://') && !rec.type.startsWith('@')) {
        // ponytail: a block type is a blocks/ file only when one exists (a section's own schema blocks have none); pdpFiles checks
        paths.add(kind === 'block' ? `blocks/${rec.type}.liquid` : `sections/${rec.type}.liquid`);
      }
      for (const key of ['sections', 'blocks'] as const) {
        const kids = rec[key];
        if (kids && typeof kids === 'object') for (const kid of Object.values(kids)) walk(kid, key === 'sections' && kind === 'file' ? 'section' : 'block');
      }
    };
    walk(json, 'file');
    const layout = (json as Record<string, unknown> | null)?.layout;
    if (typeof layout === 'string') paths.add(`layout/${layout}.liquid`);
    return { paths: [...paths].sort(), dynamic };
  }
  if (!path.endsWith('.liquid')) return { paths: [], dynamic };
  const code = text.replace(LIQUID_COMMENT, '');
  // A tag opens with {% or, inside {% liquid %}, a line.
  for (const m of code.matchAll(/(?:{%-?|^)\s*(render|include|section|sections)\s+(['"])([^'"]+)\2/gm)) {
    const [, tag, , name] = m;
    paths.add(tag === 'sections' ? `sections/${name}.json` : tag === 'section' ? `sections/${name}.liquid` : `snippets/${name}.liquid`);
  }
  for (const m of code.matchAll(/\bcontent_for\s+(['"])block\1\s*,\s*type:\s*(['"])([^'"]+)\2/g)) paths.add(`blocks/${m[3]}.liquid`);
  for (const m of code.matchAll(/(['"])([^'"{}]+)\1\s*\|\s*(asset_url|asset_img_url|inline_asset_content)\b/g)) paths.add(`assets/${m[2]}`);
  for (const m of code.matchAll(/(?:{%-?|^)\s*(render|include)\s+([A-Za-z_][\w.[\]]*)/gm)) {
    if (!(m[1] === 'render' && m[2] === 'block')) dynamic.push(`${path}: ${m[1]} ${m[2]}`); // `render block` draws an app block
  }
  return { paths: [...paths].sort(), dynamic };
}

export type PdpFiles = {
  /** The template, the files named with --include, and every file it needs that is new on live or owned. */
  files: string[];
  /** Every file the template needs, followed through the files above. Each must be on live or in `files`. */
  needed: string[];
  /** Names built at runtime: the files behind them are not found here (pass them with --include). */
  dynamic: string[];
  /** Blocks in the template whose type the section's schema does not define: Shopify refuses such a template. */
  badBlocks?: string[];
};

/** The block types a section's {% schema %} accepts, or null when it has no readable schema. */
export function schemaBlocks(liquid: string): { types: Set<string>; theme: boolean; app: boolean } | null {
  const m = /{%-?\s*schema\s*-?%}([\s\S]*?){%-?\s*endschema\s*-?%}/.exec(liquid);
  if (!m?.[1]) return null;
  try {
    const blocks = (JSON.parse(m[1]) as { blocks?: unknown }).blocks;
    const types = new Set(Array.isArray(blocks) ? blocks.map((b) => String((b as { type?: unknown }).type)) : []);
    return { types, theme: types.has('@theme'), app: types.has('@app') };
  } catch {
    return null;
  }
}

/**
 * Each section block in a template checked against its section's schema. Shopify refuses the whole template when one type
 * is not defined there (seen on 2 Dec 2026: "Invalid value for type in block 'person_20'. Type must be defined in schema.").
 * ponytail: top-level section blocks only; nested theme blocks are not checked.
 */
export function undefinedBlocks(template: string, text: ReadonlyMap<string, string>, exists: (p: string) => boolean): string[] {
  const json = text.get(template);
  if (json === undefined) return [];
  let parsed: { sections?: Record<string, { type?: unknown; blocks?: Record<string, { type?: unknown }> }> };
  try {
    parsed = JSON.parse(stripComment(json.replace(/\r\n/g, '\n')));
  } catch {
    return ['the template is not valid JSON'];
  }
  const out: string[] = [];
  for (const [id, section] of Object.entries(parsed.sections ?? {})) {
    if (typeof section.type !== 'string' || section.type.startsWith('shopify://')) continue;
    const file = `sections/${section.type}.liquid`;
    const schema = schemaBlocks(text.get(file) ?? '');
    if (!schema) continue;
    for (const [blockId, block] of Object.entries(section.blocks ?? {})) {
      const type = String(block.type);
      const ok = type.startsWith('shopify://apps/') ? schema.app
        : schema.types.has(type) || (schema.theme && exists(`blocks/${type}.liquid`));
      if (!ok) out.push(`block "${blockId}" in section "${id}" has type "${type}", which ${file} does not define`);
    }
  }
  return out;
}

export function pdpFiles(
  template: string,
  include: readonly string[],
  stagingText: ReadonlyMap<string, string>,
  stagingPaths: ReadonlySet<string>,
  livePaths: ReadonlySet<string>,
  owned: ReadonlySet<string>,
): PdpFiles {
  const files = new Set([template, ...include]);
  const needed = new Set<string>();
  const dynamic: string[] = [];
  const queue = [...files];
  const seen = new Set(queue);
  while (queue.length) {
    const at = queue.shift() as string;
    const text = stagingText.get(at);
    if (text === undefined) continue;
    const refs = references(at, text);
    dynamic.push(...refs.dynamic);
    for (const ref of refs.paths) {
      if (ref.startsWith('blocks/') && !stagingPaths.has(ref) && !livePaths.has(ref)) continue;
      needed.add(ref);
      if (!stagingPaths.has(ref) || (livePaths.has(ref) && !owned.has(ref))) continue; // must already be on live, unchanged
      files.add(ref);
      if (!seen.has(ref)) {
        seen.add(ref);
        queue.push(ref);
      }
    }
  }
  const badBlocks = undefinedBlocks(template, stagingText, (p) => stagingPaths.has(p) || livePaths.has(p));
  return { files: [...files].sort(), needed: [...needed].sort(), dynamic, badBlocks };
}

/**
 * The store's Files a template or section group names ("shopify://shop_images/<name>"). They are not theme files: the
 * skill uploads them, and Shopify refuses a whole template whose image is missing from Files.
 * ponytail: images only; add shopify://files/videos/ when a PDP uses a video setting.
 */
export const shopImages = (json: string): string[] => [...new Set([...json.matchAll(/shopify:\/\/shop_images\/([^"\\]+)/g)].map((m) => m[1] ?? ''))].sort();

/**
 * Files outside `targets` that name one of them: pages that break if a target goes (rollback) or change if it appears (push).
 * ponytail: Liquid and JSON only, as `references`; a CSS url() or a name built at runtime is not seen.
 */
export function namedBy(text: ReadonlyMap<string, string>, targets: readonly string[]): string[] {
  const set = new Set(targets);
  const out: string[] = [];
  for (const [p, t] of text) if (!set.has(p)) for (const ref of references(p, t).paths) if (set.has(ref)) out.push(`${ref}: named by ${p}`);
  return out.sort();
}

/** Staging-only files that no file in staging names: what a runtime name may need, listed by `plan`. */
export function unreferenced(stagingText: ReadonlyMap<string, string>, stagingPaths: ReadonlySet<string>, livePaths: ReadonlySet<string>): string[] {
  const named = new Set<string>();
  for (const [path, text] of stagingText) for (const ref of references(path, text).paths) named.add(ref);
  return [...stagingPaths].filter((p) => !livePaths.has(p) && !p.startsWith('templates/') && !named.has(p)).sort();
}

// ---------------------------------------------------------------------------------------------------------------------
// Push guard.

/** Layout, config, locales and templates without a suffix, plus the store's own list (a path, or a folder ending in "/"). */
export function isProtected(path: string, extra: readonly string[]): boolean {
  if (/^(layout|config|locales)\//.test(path)) return true;
  if (/^templates\/(.+\/)?[^/.]+\.(json|liquid)$/.test(path)) return true;
  return extra.some((x) => (x.endsWith('/') ? path.startsWith(x) : path === x));
}

export type Block = { rule: 1 | 2 | 3 | 4 | 5 | 6; path: string; why: string };

export type PushCheck = {
  blocks: Block[];
  /** New on live. */
  add: string[];
  /** Owned, and staging differs from live. */
  update: string[];
  /** Owned and already identical on live: nothing to upload. */
  same: string[];
};

export function checkPush(input: {
  live: Snapshot;
  lock: Snapshot | null;
  staging: Snapshot;
  owned: ReadonlySet<string>;
  pdp: PdpFiles;
  protectedPaths: readonly string[];
}): PushCheck {
  const { live, lock, staging, owned, pdp, protectedPaths } = input;
  const blocks: Block[] = [];
  // 1. live changed since the last pull
  if (!lock) blocks.push({ rule: 1, path: '.page-clone/live.lock.json', why: 'no lock yet: run pull first' });
  else {
    const d = diff(lock, live);
    for (const p of d.added) blocks.push({ rule: 1, path: p, why: 'added on live since the last pull' });
    for (const p of d.removed) blocks.push({ rule: 1, path: p, why: 'deleted on live since the last pull' });
    for (const p of d.changed) blocks.push({ rule: 1, path: p, why: 'changed on live since the last pull' });
  }
  for (const p of Object.keys(live).sort()) {
    // 2. some other file would change
    if (p in staging && staging[p] !== live[p] && !owned.has(p)) blocks.push({ rule: 2, path: p, why: 'differs between staging and live and is not owned' });
    // 3. it would read as a delete
    if (!(p in staging)) blocks.push({ rule: 3, path: p, why: 'on live but missing in staging' });
  }
  for (const p of pdp.files) {
    // 4. the PDP would overwrite a file it does not own
    if (p in live && !owned.has(p)) blocks.push({ rule: 4, path: p, why: 'exists on live and is not owned' });
    // 5. never pushed
    if (isProtected(p, protectedPaths)) blocks.push({ rule: 5, path: p, why: 'protected path' });
    if (!(p in staging)) blocks.push({ rule: 6, path: p, why: 'not in staging' });
  }
  // 6. it would need a file that is not there
  for (const p of pdp.needed) {
    if (!(p in live) && !pdp.files.includes(p)) blocks.push({ rule: 6, path: p, why: 'needed by the template, neither on live nor in the push' });
  }
  for (const why of pdp.badBlocks ?? []) blocks.push({ rule: 6, path: pdp.files.find((f) => f.startsWith('templates/')) ?? '', why });
  const add = pdp.files.filter((p) => p in staging && !(p in live));
  const update = pdp.files.filter((p) => p in live && owned.has(p) && staging[p] !== undefined && staging[p] !== live[p]);
  const same = pdp.files.filter((p) => p in live && owned.has(p) && staging[p] === live[p]);
  return { blocks, add, update, same };
}

/**
 * After an upload: live may differ from the snapshot taken before it only in the uploaded files, and each of those must
 * now hold staging's content. Returns the problems; empty means proven.
 */
export function verifyUpload(before: Snapshot, after: Snapshot, uploaded: Snapshot): string[] {
  const problems: string[] = [];
  const d = diff(before, after);
  for (const p of [...d.added, ...d.changed]) if (!(p in uploaded)) problems.push(`${p} changed on live but was not uploaded`);
  for (const p of d.removed) problems.push(`${p} disappeared from live`);
  for (const [p, h] of Object.entries(uploaded)) if (after[p] !== h) problems.push(`${p} on live does not match what was uploaded`);
  return problems;
}

/** After a rollback: the added files are gone, the updated files are back to their earlier hash, nothing else moved. */
export function verifyRollback(before: Snapshot, after: Snapshot, removed: readonly string[], restored: Snapshot): string[] {
  const problems: string[] = [];
  const d = diff(before, after);
  for (const p of d.removed) if (!removed.includes(p)) problems.push(`${p} disappeared from live`);
  for (const p of removed) if (p in after) problems.push(`${p} is still on live`);
  for (const p of [...d.added, ...d.changed]) if (!(p in restored)) problems.push(`${p} changed on live but was not restored`);
  for (const [p, h] of Object.entries(restored)) if (after[p] !== h) problems.push(`${p} on live is not back to its earlier content`);
  return problems;
}
