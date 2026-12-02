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

const tryJson = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};

/**
 * The JSON documents in CLI output: one-line objects or arrays (CLI 4.x prints its answer and progress events this way),
 * or a block indented by JSON.stringify, from a line "{" or "[" to its closing line at column 0 (CLI 5.x). Warnings and
 * other text around them are skipped.
 */
export function jsonDocs(out: string): unknown[] {
  const lines = out.split(/\r?\n/);
  const docs: unknown[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!/^[[{]/.test(line)) continue;
    const one = tryJson(line);
    if (one !== undefined) {
      docs.push(one);
      continue;
    }
    const end = lines.findIndex((x, j) => j > i && /^[\]}]\s*$/.test(x));
    const block = end < 0 ? undefined : tryJson(lines.slice(i, end + 1).join('\n'));
    if (block !== undefined) {
      docs.push(block);
      i = end;
    }
  }
  return docs;
}

/** `theme list --json`: CLI 4.x prints an array with numeric ids; 5.x prints {"themes": [...]} with ids as digit strings. */
export function parseThemeList(out: string): Theme[] {
  const list = jsonDocs(out).map((d) => (Array.isArray(d) ? d : (d as { themes?: unknown } | null)?.themes)).find(Array.isArray);
  if (!list) throw new Error('theme list: no list in the answer');
  return list.map((t: unknown) => {
    const r = t as Record<string, unknown>;
    const id = typeof r.id === 'string' && /^\d+$/.test(r.id) ? Number(r.id) : r.id;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || typeof r.name !== 'string' || typeof r.role !== 'string') throw new Error(`theme list: unexpected entry ${JSON.stringify(t)}`);
    return { id, name: r.name, role: r.role };
  });
}

export const listThemes = (store: string): Theme[] => parseThemeList(shopify(['theme', 'list', '--store', store, '--json']));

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
 * Shopify's refusals from a `theme push --json` answer. The push still exits 0 when some files are refused, so this is
 * read every time. CLI 4.x: {"theme": {..., "errors": {"<file>": ["<message>"]}}}. CLI 5.x: {"status": "success" | "partial",
 * "issues": [{"filePath": "<absolute path under dir>", "message": ...}]}, and a push where every file failed exits non-zero.
 */
export function pushErrors(out: string, dir: string): string[] {
  type Answer = { theme?: { errors?: Record<string, unknown> }; status?: unknown; issues?: unknown };
  const a = jsonDocs(out).find((d): d is Answer => !!d && typeof d === 'object' && ('status' in d || 'theme' in d)) as Answer | undefined;
  if (!a) return [];
  if (a.status === 'skipped') return ['the CLI skipped the push: the folder did not look like a theme'];
  if (Array.isArray(a.issues)) {
    return a.issues.map((i: { filePath?: unknown; message?: unknown }) =>
      `Shopify refused ${typeof i.filePath === 'string' ? path.relative(dir, i.filePath).replaceAll('\\', '/') : '(no file)'}: ${String(i.message)}`);
  }
  return Object.entries(a.theme?.errors ?? {}).map(([f, m]) => `Shopify refused ${f}: ${Array.isArray(m) ? m.join(' ') : String(m)}`);
}

/** Uploads exactly these files to the theme, deleting nothing. Call writeTarget first. Returns Shopify's refusals. */
export function uploadFiles(store: string, theme: Theme, files: Record<string, Uint8Array>): string[] {
  const paths = Object.keys(files);
  if (!paths.length) throw new Error('nothing to upload');
  const dir = stage(files);
  try {
    return pushErrors(shopify(['theme', 'push', '--store', store, '--theme', String(theme.id), '--path', dir, '--nodelete', '--json',
      ...(theme.role === 'live' ? ['--allow-live'] : []), ...only(paths)]), dir);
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
      ...(theme.role === 'live' ? ['--allow-live'] : []), ...only(paths)]), dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
