// Theme I/O through Shopify CLI. Locally it runs under the CLI login on the machine; in CI under the Theme Access password
// in SHOPIFY_CLI_THEME_TOKEN, which the CLI reads by itself. Nothing here prints that value.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
import { hashFile, isThemePath, type Snapshot } from './rules.ts';

export const THEME_DIRS = ['assets', 'blocks', 'config', 'layout', 'locales', 'sections', 'snippets', 'templates'] as const;

let cliEntry = '';
// Node starts the CLI's own entry file, so no shell ever parses a file name.
function entry(): string {
  if (!cliEntry) {
    const root = execSync('npm root -g', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    cliEntry = path.join(root, '@shopify', 'cli', 'bin', 'run.js');
    if (!fs.existsSync(cliEntry)) throw new Error(`Shopify CLI not found at ${cliEntry}: npm install -g @shopify/cli`);
  }
  return cliEntry;
}

/** Runs `shopify <args>`. SHOPIFY_FLAG_* variables are dropped: one of them (ALLOW_LIVE, NODELETE, ONLY) could change what a push does. */
export function shopify(args: string[]): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^SHOPIFY_FLAG_/i.test(k)));
  const r = spawnSync(process.execPath, [entry(), ...args, '--no-color', '--no-input'], { encoding: 'utf8', env, maxBuffer: 256e6, timeout: 15 * 60_000 });
  const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  if (r.error) throw new Error(`shopify ${args.slice(0, 2).join(' ')}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`shopify ${args.slice(0, 2).join(' ')} failed (exit ${r.status}): ${out.trim().split('\n').slice(-6).join(' | ')}`);
  return out;
}

export type Theme = { id: number; name: string; role: string };

export function listThemes(store: string): Theme[] {
  const out = shopify(['theme', 'list', '--store', store, '--json']);
  const parsed: unknown = JSON.parse(out.slice(out.indexOf('['), out.lastIndexOf(']') + 1));
  if (!Array.isArray(parsed)) throw new Error('theme list: no list in the answer');
  return parsed.map((t: unknown) => {
    const r = t as Record<string, unknown>;
    if (typeof r.id !== 'number' || typeof r.name !== 'string' || typeof r.role !== 'string') throw new Error(`theme list: unexpected entry ${JSON.stringify(t)}`);
    return { id: r.id, name: r.name, role: r.role };
  });
}

/**
 * The theme a write goes to, after the refusal rules: a live-role theme only with PDP_SYNC_ALLOW_LIVE=1 for this command;
 * a named unpublished theme never (those belong to other people); a CLI development theme freely (rehearsals).
 */
export function writeTarget(store: string, themeId: number): Theme {
  const theme = listThemes(store).find((t) => t.id === themeId);
  if (!theme) throw new Error(`theme ${themeId} is not on ${store}`);
  if (theme.role === 'live' && process.env.PDP_SYNC_ALLOW_LIVE !== '1') {
    throw new Error(`theme ${theme.id} "${theme.name}" is the live theme. Writing to it needs PDP_SYNC_ALLOW_LIVE=1 set by a person for this one command.`);
  }
  if (theme.role !== 'live' && theme.role !== 'development') throw new Error(`theme ${theme.id} "${theme.name}" is ${theme.role}: pdp-sync writes only to the live theme or a CLI development theme`);
  return theme;
}

export const tempDir = (tag: string): string => fs.mkdtempSync(path.join(os.tmpdir(), `pdp-sync-${tag}-`));

/** Every file of a theme folder (a CLI pull or the staging clone): its hash, and the text of its Liquid and JSON files. */
export function readTheme(dir: string): { snapshot: Snapshot; text: Map<string, string> } {
  const snapshot: Snapshot = {};
  const text = new Map<string, string>();
  for (const top of THEME_DIRS) {
    const base = path.join(dir, top);
    if (!fs.existsSync(base)) continue;
    // A link would be hashed and uploaded with the bytes of whatever it points at (a token file, say), or written through by pull.
    if (fs.lstatSync(base).isSymbolicLink()) throw new Error(`${top}/ is a symbolic link: refusing to read the theme`);
    for (const rel of fs.readdirSync(base, { recursive: true, encoding: 'utf8' })) {
      const full = path.join(base, rel);
      const stat = fs.lstatSync(full);
      if (stat.isSymbolicLink()) throw new Error(`${top}/${rel} is a symbolic link: refusing to read the theme`);
      if (!stat.isFile()) continue;
      const p = `${top}/${rel.split(path.sep).join('/')}`;
      if (!isThemePath(p)) throw new Error(`unexpected file name in theme: ${p}`);
      const bytes = fs.readFileSync(full);
      snapshot[p] = hashFile(p, bytes);
      if (/\.(liquid|json)$/.test(p)) text.set(p, bytes.toString('utf8'));
    }
  }
  return { snapshot, text };
}

/** The whole theme, downloaded into a new temp folder. Read-only on the store. */
export function pullTheme(store: string, themeId: number): string {
  const dir = tempDir('pull');
  shopify(['theme', 'pull', '--store', store, '--theme', String(themeId), '--path', dir]);
  return dir;
}

// A folder holding only the given files, so nothing else can be uploaded or deleted. The standard folders must exist:
// without them CLI 4.9.4 aborts with "This command must run from a theme directory when user input is unavailable".
function stage(files: Record<string, Uint8Array>): string {
  const dir = tempDir('push');
  for (const d of THEME_DIRS) fs.mkdirSync(path.join(dir, d));
  for (const [p, bytes] of Object.entries(files)) {
    if (!isThemePath(p)) throw new Error(`refusing to stage ${p}`);
    fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
    fs.writeFileSync(path.join(dir, p), bytes);
  }
  return dir;
}

const only = (paths: string[]): string[] => paths.flatMap((p) => ['--only', p]);

/**
 * Shopify's refusals from a `theme push --json` answer: {"theme": {..., "errors": {"<file>": ["<message>"]}}}. The push
 * still exits 0 when a file is refused, so this is read every time.
 */
export function pushErrors(out: string): string[] {
  for (const line of out.split('\n')) {
    if (!line.startsWith('{"theme"')) continue;
    try {
      const errors = (JSON.parse(line) as { theme?: { errors?: Record<string, unknown> } }).theme?.errors ?? {};
      return Object.entries(errors).map(([f, m]) => `Shopify refused ${f}: ${Array.isArray(m) ? m.join(' ') : String(m)}`);
    } catch {
      return [`unreadable push answer: ${line.slice(0, 200)}`];
    }
  }
  return [];
}

/** Uploads exactly these files to the theme, deleting nothing. Call writeTarget first. Returns Shopify's refusals. */
export function uploadFiles(store: string, theme: Theme, files: Record<string, Uint8Array>): string[] {
  const paths = Object.keys(files);
  if (!paths.length) throw new Error('nothing to upload');
  const dir = stage(files);
  try {
    return pushErrors(shopify(['theme', 'push', '--store', store, '--theme', String(theme.id), '--path', dir, '--nodelete', '--json',
      ...(theme.role === 'live' ? ['--allow-live'] : []), ...only(paths)]));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Deletes exactly these files from the theme: a push without --nodelete, limited by --only, from a folder that lacks them.
 * Proven on a development theme on 2 Dec 2026: it removed the one named file and left the other 520 alone (docs/REHEARSAL.md).
 */
export function deleteFiles(store: string, theme: Theme, paths: string[]): string[] {
  if (!paths.length) throw new Error('nothing to delete');
  for (const p of paths) if (!isThemePath(p)) throw new Error(`refusing to delete ${p}`);
  const dir = stage({});
  try {
    return pushErrors(shopify(['theme', 'push', '--store', store, '--theme', String(theme.id), '--path', dir, '--json',
      ...(theme.role === 'live' ? ['--allow-live'] : []), ...only(paths)]));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
