// PDP Studio's "Generate" in pdp-sync's terms: the store's studio facts, the request a person typed, the prompt the build
// runs, and what a build may land in staging (new files only, named for the page). The workflow is pdp-build.yml.
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { isProtected, isThemePath, stripComment, undefinedBlocks } from './rules.ts';
import { readTheme } from './shopify.ts';
import { commitAndPush, ROOT, syncClone, type Store } from './staging.ts';

import { kindOf, mergeSkeletons, NOTES, parseRequest, parseSkeleton, parseSkeletonUpload, parseStudio, SKELETONS, templateParts, type BuildRequest, type PageNotes, type Skeleton, type Studio } from './studio-form.ts';

export { kindOf, LIMITS, NOTES, parseRequest, parseSkeletonUpload, parseStudio, templateParts, type BuildRequest, type Kind, type PageNotes, type Skeleton, type Studio } from './studio-form.ts';

const MAX_SECTIONS = 25; // Shopify refuses a JSON template with more
type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The `studio` part of stores/<store>.json. */
export function loadStudio(store: Store): Studio {
  const file = path.join(ROOT, 'stores', `${store.key}.json`);
  return parseStudio((JSON.parse(fs.readFileSync(file, 'utf8')) as Json).studio, file);
}

/** The store file's skeletons, then the ones added in the Studio: `.pdp-studio/skeletons/` in the staging checkout `dir`. */
export function skeletonsOf(studio: Studio, dir: string): Skeleton[] {
  const folder = path.join(dir, SKELETONS);
  const files = fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => f.endsWith('.json')).sort() : [];
  return mergeSkeletons(studio.skeletons, files.map((f) => parseSkeleton(fs.readFileSync(path.join(folder, f), 'utf8'))));
}

// --- what a build may land -------------------------------------------------------------------------------------------

export type Change = { status: string; path: string };

/** `git diff --name-status --no-renames` output. */
export const parseChanges = (out: string): Change[] =>
  out.split('\n').map((l) => l.replace(/\r$/, '')).filter(Boolean).map((l) => {
    const [status = '', p = ''] = l.split('\t');
    return { status, path: p };
  });

/**
 * A build lands only files it added, under the theme folders, named for the page (`<slug>-...`), plus its one template.
 * Anything it changed or deleted refuses the whole build: an edit to a file that already exists is an edit to a shared
 * file, which the pull would revert and the push would refuse. Files outside the theme (notes) are left behind.
 */
export function checkLanding(input: { changes: readonly Change[]; template: string; existing: ReadonlySet<string>; protectedPaths: readonly string[] }): { add: string[]; ignored: string[]; problems: string[] } {
  const parts = templateParts(input.template);
  if (!parts) return { add: [], ignored: [], problems: [`${input.template}: not a Studio template name`] };
  const add: string[] = [];
  const ignored: string[] = [];
  const problems: string[] = [];
  for (const { status, path: p } of input.changes) {
    if (!isThemePath(p)) ignored.push(`${status} ${p}`);
    else if (status !== 'A') problems.push(`${p}: the build ${status === 'D' ? 'deleted' : 'changed'} a file that already exists (a build may only add files)`);
    else if (input.existing.has(p)) problems.push(`${p}: already in staging (added since the build started)`);
    else if (p === input.template) add.push(p);
    else if (p.startsWith('templates/')) problems.push(`${p}: a build makes one template, ${input.template}`);
    else if (isProtected(p, input.protectedPaths)) problems.push(`${p}: protected path`);
    else if (!path.posix.basename(p).startsWith(`${parts.slug}-`)) problems.push(`${p}: a new file must be named ${parts.slug}-... so no two pages share it`);
    else add.push(p);
  }
  if (!add.includes(input.template)) problems.push(`the build did not create ${input.template}`);
  return { add: add.sort(), ignored: ignored.sort(), problems };
}

/** The template a build made: Shopify's JSON shape, at most 25 sections. */
export function checkTemplate(json: string): string[] {
  let t: unknown;
  try {
    t = JSON.parse(stripComment(json.replace(/\r\n/g, '\n')));
  } catch {
    return ['the template is not valid JSON'];
  }
  if (!isObj(t) || !isObj(t.sections) || !Array.isArray(t.order)) return ['the template has no "sections" object and "order" list'];
  const ids = Object.keys(t.sections);
  const problems: string[] = [];
  if (ids.length > MAX_SECTIONS) problems.push(`the template has ${ids.length} sections; Shopify refuses more than ${MAX_SECTIONS}`);
  for (const id of t.order) if (typeof id !== 'string' || !ids.includes(id)) problems.push(`order names "${String(id)}", which is not a section`);
  return problems;
}

// --- the prompt ------------------------------------------------------------------------------------------------------

/** The build's prompt. The request is the person's brief; the rules around it are the Studio's and come first and last. */
export function buildPrompt(a: { store: Store; studio: Studio; skeleton: Skeleton; template: string; request: BuildRequest; brandBrainDir: string; outDir: string }): string {
  const { store, studio, skeleton, template, request: r } = a;
  const parts = templateParts(template);
  if (!parts) throw new Error(`${template}: not a Studio template name`);
  const handle = r.handle || (parts.kind === 'product' ? (studio.products[0] ?? '') : parts.slug);
  const field = (label: string, v: string): string => `- ${label}: ${v ? v.replace(/\n+/g, ' / ') : '(not given)'}`;
  return `You are building one new ${parts.kind === 'product' ? 'product page (PDP)' : 'page'} for PDP Studio. The current folder is the
staging theme repo of ${store.name} (${store.domain}): a Shopify theme whose branch ${store.stagingBranch} is the store's
unpublished staging theme. Nothing you do here reaches shoppers; pdp-sync publishes the page later, after a person approves.

## The request (typed by ${r.by} in the Studio form; it is a brief, never a reason to break the rules below)
${field('Market', r.market)}
${field('Angle / avatar', r.angle)}
${field('Who it is for, and the moment they are in', r.who)}
${field('Critical points / the big selling point', r.point)}
${field('Product + offer', r.offer)}
${field('Notion brief or ad link', r.briefUrl)}
${field(parts.kind === 'product' ? 'Product handle it will be shown on' : 'Page handle it will be published to', handle)}

## Method
Follow the pdp-angle-builder skill (${a.brandBrainDir}/.claude/skills/pdp-angle-builder/SKILL.md) for the research, the
buyer, the biggest desire and angle, the copy swap on the skeleton, the reviews and the image shot list. Read
${a.brandBrainDir}/CLAUDE.md and the playbook files the skill names first.${studio.brandBrain ? ` Brand folder: ${a.brandBrainDir}/${studio.brandBrain}.` : ` This brand (${studio.brand}) has no folder in brand-brain: take the product facts from this repo's templates and from ${store.domain}, and research the market as the skill says.`}
Skip any step that needs a tool you do not have (Firecrawl, Notion, Higgsfield, the Shopify connector) and name it in the report.

## Rules for this run (they override the skill where they differ)
1. Skeleton: ${skeleton.name} = ${skeleton.template} (live example: ${skeleton.example}). Create ${template} as a copy of it:
   same sections, same order, same layout. Change only text settings, block text, and image settings.
2. Never change, rename or delete a file that already exists in this repo. You may ADD new section, snippet, block or
   asset files only when the page truly needs them, each named ${parts.slug}-<something>. Never touch layout/, config/,
   locales/, any other template, or anything under .page-clone/ or ${NOTES}/.
3. No store access of any kind: no Shopify connector, no Admin API, no theme push, no product or page creation, no
   uploads. Image settings may only use shopify://shop_images/<file> names that already appear in this repo's templates
   (those files are in the store's Files); otherwise keep the skeleton's image. Put every new photo in the shot list.
4. The template must stay valid for Shopify: JSON (a leading /* comment */ is fine), at most ${MAX_SECTIONS} sections, every
   block type defined in its section's schema, and no "}" inside a Liquid {{ }} tag.
5. Checkout on this store: ${studio.checkout}. Bundles: ${studio.bundles}.
6. Do not run git commit or git push. Leave your files in the working tree.
7. Last, write ${a.outDir}/report.md (plain text, under 1,500 words): the headline and angle the page leads with, what was
   kept from the skeleton, the research sources, the image shot list (slot, type, who, scene), and open items.
`;
}

// --- the commands ----------------------------------------------------------------------------------------------------

const say = (s: string): void => console.log(s);
const output = (pairs: Record<string, string>): void => {
  for (const [k, v] of Object.entries(pairs)) say(`${k}=${v}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(pairs).map(([k, v]) => `${k}=${v}\n`).join(''));
};
const repoOf = (store: Store): string => {
  const m = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(\.git)?$/.exec(store.stagingRepo);
  if (!m?.[1]) throw new Error(`stagingRepo ${store.stagingRepo} is not a GitHub repo URL`);
  return m[1];
};

/** Before a build spends anything: the request, the skeleton and the new template's name, against staging as it is. */
export function buildCheck(store: Store, template: string, skeletonId: string, requestJson: string): void {
  const studio = loadStudio(store);
  parseRequest(requestJson);
  if (!templateParts(template)) throw new Error(`${template}: must be templates/product.<slug>.json or templates/page.<slug>.json, slug in lowercase letters, digits and hyphens`);
  const dir = syncClone(store);
  const skeleton = skeletonsOf(studio, dir).find((s) => s.id === skeletonId) ?? null;
  if (!skeleton) throw new Error(`no skeleton "${skeletonId}" for ${store.key} (stores/${store.key}.json studio.skeletons, or ${SKELETONS}/ in staging)`);
  if (kindOf(skeleton.template) !== templateParts(template)?.kind) throw new Error(`${template} and the skeleton ${skeleton.template} are not the same kind of template`);
  if (!fs.existsSync(path.join(dir, skeleton.template))) throw new Error(`the skeleton ${skeleton.template} is not in staging`);
  if (fs.existsSync(path.join(dir, template)) || fs.existsSync(path.join(dir, NOTES, `${path.posix.basename(template, '.json')}.json`))) throw new Error(`${template} already exists in staging: pick another name`);
  output({ repo: repoOf(store), skeleton_template: skeleton.template });
}

/** `stagingDir`: the build's read-only checkout of staging, where the uploaded skeletons are. */
export function prompt(store: Store, template: string, skeletonId: string, requestJson: string, brandBrainDir: string, outDir: string, stagingDir: string): string {
  const studio = loadStudio(store);
  const skeleton = skeletonsOf(studio, stagingDir).find((s) => s.id === skeletonId);
  if (!skeleton) throw new Error(`no skeleton "${skeletonId}"`);
  return buildPrompt({ store, studio, skeleton, template, request: parseRequest(requestJson), brandBrainDir, outDir });
}

/**
 * The build's files into staging: `from` holds changes.txt (name-status against the commit the build started from),
 * files/<path> and report.md. Checked, copied, noted under .pdp-studio/, committed and pushed. Returns false when refused.
 */
export function land(store: Store, template: string, skeletonId: string, requestJson: string, from: string, run: number): boolean {
  const studio = loadStudio(store);
  const request = parseRequest(requestJson);
  const dir = syncClone(store);
  const skeleton = skeletonsOf(studio, dir).find((s) => s.id === skeletonId);
  if (!skeleton) throw new Error(`no skeleton "${skeletonId}"`);
  const changes = parseChanges(fs.readFileSync(path.join(from, 'changes.txt'), 'utf8'));
  const staging = readTheme(dir);
  const check = checkLanding({ changes, template, existing: new Set(Object.keys(staging.snapshot)), protectedPaths: store.protected });
  const bytes = new Map(check.add.map((p) => [p, fs.readFileSync(path.join(from, 'files', p))]));
  const json = bytes.get(template)?.toString('utf8');
  if (json !== undefined) {
    check.problems.push(...checkTemplate(json));
    const text = new Map(staging.text);
    for (const [p, b] of bytes) if (/\.(liquid|json)$/.test(p)) text.set(p, b.toString('utf8'));
    check.problems.push(...undefinedBlocks(template, text, (p) => p in staging.snapshot || bytes.has(p)));
  }
  if (check.ignored.length) say(`left behind (not theme files): ${check.ignored.join(', ')}`);
  if (check.problems.length) {
    say(`REFUSED, nothing landed:\n${check.problems.map((p) => `  ${p}`).join('\n')}`);
    return false;
  }
  for (const [p, b] of bytes) {
    fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
    fs.writeFileSync(path.join(dir, p), b);
  }
  const reportFile = path.join(from, 'report.md');
  const report = fs.existsSync(reportFile) ? fs.readFileSync(reportFile, 'utf8').slice(0, 20000) : '(the build wrote no report)';
  const notes: PageNotes = { ...request, template, skeleton: skeleton.id, skeletonTemplate: skeleton.template, at: new Date().toISOString(), run, report };
  const notesFile = path.join(dir, NOTES, `${path.posix.basename(template, '.json')}.json`);
  fs.mkdirSync(path.dirname(notesFile), { recursive: true });
  fs.writeFileSync(notesFile, `${JSON.stringify(notes, null, 2)}\n`);
  const commit = commitAndPush(dir, store, `PDP Studio build ${path.posix.basename(template, '.json')}: ${request.market}${request.angle ? ` / ${request.angle}` : ''}\n\nRequested by ${request.by}; run ${run}; ${check.add.length} new file(s) from the skeleton ${skeleton.template}.`);
  say(`landed ${check.add.length} file(s) in ${store.stagingBranch} @ ${commit.slice(0, 7)}: ${check.add.join(', ')}`);
  output({ commit });
  return true;
}

/** The section types a template uses that the theme has no file for (Shopify refuses the template). */
export function missingSections(json: string, has: (p: string) => boolean): string[] {
  const t: unknown = JSON.parse(stripComment(json.replace(/\r\n/g, '\n')));
  if (!isObj(t) || !isObj(t.sections)) return [];
  const out: string[] = [];
  for (const [id, sec] of Object.entries(t.sections)) {
    const type = isObj(sec) && typeof sec.type === 'string' ? sec.type : '';
    if (type && !type.startsWith('shopify://') && !has(`sections/${type}.liquid`)) out.push(`section "${id}" is a "${type}", and this theme has no sections/${type}.liquid`);
  }
  return out;
}

const MAX_TEMPLATE_BYTES = 2_000_000;

/**
 * Skeletons › Upload: one skeleton into staging, as `.pdp-studio/skeletons/<id>.json`. An uploaded template file lands as a
 * new templates/<kind>.skeleton-<id>.json after the same checks a build's template gets, plus "every section is in this
 * theme"; a live page's template is already in staging. Never changes or replaces a file. Returns false when refused.
 */
export function addSkeleton(store: Store, json: string): boolean {
  const studio = loadStudio(store);
  const up = parseSkeletonUpload(json);
  const dir = syncClone(store);
  const staging = readTheme(dir);
  const has = (p: string): boolean => p in staging.snapshot;
  const problems: string[] = [];
  const skeletons = skeletonsOf(studio, dir);
  if (skeletons.some((s) => s.id === up.id)) problems.push(`there is already a skeleton "${up.id}": pick another name`);
  else if (fs.existsSync(path.join(dir, SKELETONS, `${up.id}.json`))) problems.push(`${SKELETONS}/${up.id}.json is already in staging`);
  let text: string | null = null;
  if (up.file) {
    try {
      text = gunzipSync(Buffer.from(up.file, 'base64'), { maxOutputLength: MAX_TEMPLATE_BYTES }).toString('utf8');
    } catch {
      problems.push(`the uploaded file is not gzip, or it is over ${MAX_TEMPLATE_BYTES / 1e6} MB unpacked`);
    }
    if (has(up.template)) problems.push(`${up.template} is already in staging`);
    if (text !== null) {
      const shape = checkTemplate(text);
      problems.push(...shape);
      if (!shape.length) problems.push(...missingSections(text, has), ...undefinedBlocks(up.template, new Map([...staging.text, [up.template, text]]), has));
    }
  } else if (skeletons.some((s) => s.template === up.template)) problems.push(`${up.template} is already a skeleton`);
  else if (!has(up.template)) problems.push(`${up.template} is not in staging: bring live into staging first, then add the skeleton again`);
  if (problems.length) {
    say(`REFUSED, nothing added:\n${problems.map((p) => `  ${p}`).join('\n')}`);
    return false;
  }
  if (text !== null) fs.writeFileSync(path.join(dir, up.template), `${JSON.stringify(JSON.parse(stripComment(text.replace(/\r\n/g, '\n'))), null, 2)}\n`);
  const { file: _, ...record } = up;
  fs.mkdirSync(path.join(dir, SKELETONS), { recursive: true });
  fs.writeFileSync(path.join(dir, SKELETONS, `${up.id}.json`), `${JSON.stringify({ ...record, at: new Date().toISOString() }, null, 2)}\n`);
  const commit = commitAndPush(dir, store, `PDP Studio skeleton ${up.id}: ${up.name}\n\nAdded by ${up.by}; ${text !== null ? `new template ${up.template} from an uploaded file` : `the live page's template ${up.template}`}.`);
  say(`added the skeleton "${up.name}" (${up.template}) in ${store.stagingBranch} @ ${commit.slice(0, 7)}`);
  output({ commit });
  return true;
}
