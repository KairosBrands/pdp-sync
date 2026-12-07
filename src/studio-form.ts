// PDP Studio form and store facts, checked the same way by the CLI (src/studio.ts) and the Studio's API (studio/server).
// Pure: no node: imports, so the Studio bundles it as is.

export type Kind = 'product' | 'page';
export type Skeleton = { id: string; name: string; for: string; template: string; example: string };
export type Studio = {
  brand: string;
  checkout: string;
  bundles: string;
  /** Product handles a product page can be shown on (the first is the default). */
  products: string[];
  /** A page on live that alternate page templates are previewed through (?view=). */
  previewPage: string;
  /** brands/<x> in KairosBrands/brand-brain, or null when the brand has no folder there. */
  brandBrain: string | null;
  skeletons: Skeleton[];
};
/** What a person typed in the Studio's New PDP form. Untrusted: it reaches a prompt, a commit and a file. */
export type BuildRequest = { market: string; angle: string; who: string; point: string; offer: string; briefUrl: string; handle: string; by: string };
/** `.pdp-studio/<kind>.<slug>.json` in staging: what the Studio's library shows for a page it built. */
export type PageNotes = BuildRequest & { template: string; skeleton: string; skeletonTemplate: string; at: string; run: number; report: string };
/**
 * What Skeletons › Upload sends pdp-sync.yml (input "skeleton"). `file` is the uploaded template, gzip then base64, or
 * empty when the skeleton is a live page's template (already in staging: pull copies live).
 */
export type SkeletonUpload = Skeleton & { by: string; file: string };

export const NOTES = '.pdp-studio';
/** `.pdp-studio/skeletons/<id>.json` in staging: skeletons added in the Studio, next to the store file's own. */
export const SKELETONS = `${NOTES}/skeletons`;
/** The template an uploaded file becomes. The library leaves these out: they are page structures, not pages. */
export const SKELETON_TEMPLATE = /^templates\/(product|page)\.skeleton-[a-z0-9-]+\.json$/;
const STUDIO_TEMPLATE = /^templates\/(product|page)\.([a-z0-9][a-z0-9-]{0,62})\.json$/;
const HANDLE = /^[a-z0-9][a-z0-9-]*$/;
export const LIMITS: Record<keyof BuildRequest, number> = { market: 80, angle: 120, who: 2000, point: 2000, offer: 300, briefUrl: 500, handle: 100, by: 200 };

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (o: Json, k: string, what: string): string => {
  const v = o[k];
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${what}.${k}: expected text`);
  return v;
};

/** A template the Studio may build: templates/product.<slug>.json or templates/page.<slug>.json, slug lowercase. */
export function templateParts(template: string): { kind: Kind; slug: string } | null {
  const m = STUDIO_TEMPLATE.exec(template);
  return m?.[1] && m[2] ? { kind: m[1] as Kind, slug: m[2] } : null;
}

export const kindOf = (template: string): Kind | null => (/^templates\/product(\.[\w-]+)?\.json$/.test(template) ? 'product' : /^templates\/page(\.[\w-]+)?\.json$/.test(template) ? 'page' : null);

/** The `studio` part of stores/<store>.json, checked. `file` names it in errors. No disk or network: the Studio's API uses it too. */
export function parseStudio(raw: unknown, file: string): Studio {
  if (!isObj(raw)) throw new Error(`${file}: no "studio" part (PDP Studio's facts for this store)`);
  const list = (k: string): unknown[] => {
    const v = raw[k];
    if (!Array.isArray(v) || !v.length) throw new Error(`${file}: studio.${k} must be a non-empty list`);
    return v;
  };
  const products = list('products').map((p) => (typeof p === 'string' && HANDLE.test(p) ? p : (() => { throw new Error(`${file}: studio.products: bad handle`); })()));
  const skeletons = list('skeletons').map((s, i) => checkSkeleton(s, `${file}: studio.skeletons[${i}]`));
  const brandBrain = raw.brandBrain ?? null;
  if (brandBrain !== null && (typeof brandBrain !== 'string' || !/^brands\/[\w-]+$/.test(brandBrain))) throw new Error(`${file}: studio.brandBrain must be brands/<name> or null`);
  const previewPage = text(raw, 'previewPage', 'studio');
  if (!HANDLE.test(previewPage)) throw new Error(`${file}: studio.previewPage must be a page handle`);
  return { brand: text(raw, 'brand', 'studio'), checkout: text(raw, 'checkout', 'studio'), bundles: text(raw, 'bundles', 'studio'), products, previewPage, brandBrain, skeletons };
}

function checkSkeleton(s: unknown, where: string): Skeleton {
  if (!isObj(s)) throw new Error(`${where} must be an object`);
  const k = { id: text(s, 'id', 'skeleton'), name: text(s, 'name', 'skeleton'), for: text(s, 'for', 'skeleton'), template: text(s, 'template', 'skeleton'), example: text(s, 'example', 'skeleton') };
  if (!/^[a-z0-9-]+$/.test(k.id) || !kindOf(k.template) || !k.example.startsWith('https://')) throw new Error(`${where} is not valid`);
  return k;
}

/** One `.pdp-studio/skeletons/<id>.json`; null when it is not one (the list skips it rather than failing every build). */
export function parseSkeleton(json: string): Skeleton | null {
  try {
    return checkSkeleton(JSON.parse(json), 'skeleton');
  } catch {
    return null;
  }
}

/** The store file's skeletons, then the uploaded ones; an uploaded one never replaces a store file one with its id. */
export const mergeSkeletons = (own: readonly Skeleton[], added: readonly (Skeleton | null)[]): Skeleton[] => [
  ...own,
  ...added.filter((s): s is Skeleton => !!s && !own.some((o) => o.id === s.id)),
];

// Control characters other than line breaks, and direction overrides, have no business in a brief: they can hide text from
// the person reading the run.
const clean = (v: string): string => v.replace(/[^\P{Cc}\n\t]|[‪-‮⁦-⁩]/gu, '').trim();

/** The upload, checked again here: the Studio checks it, but the workflow can also be started by hand. */
export function parseSkeletonUpload(json: string): SkeletonUpload {
  let o: unknown;
  try {
    o = JSON.parse(json);
  } catch {
    throw new Error('skeleton: not JSON');
  }
  if (!isObj(o)) throw new Error('skeleton: expected an object');
  const field = (k: string, max: number): string => {
    const v = typeof o[k] === 'string' ? clean(o[k]) : '';
    if (!v) throw new Error(`skeleton.${k}: required`);
    if (v.length > max) throw new Error(`skeleton.${k}: longer than ${max} characters`);
    return v;
  };
  const s = checkSkeleton({ id: field('id', 60), name: field('name', 60), for: field('for', 200), template: field('template', 120), example: field('example', 500) }, 'skeleton');
  const up: SkeletonUpload = { ...s, by: field('by', 200), file: typeof o.file === 'string' ? o.file : '' };
  if (!/^[a-z0-9][a-z0-9-]*$/.test(up.id)) throw new Error('skeleton.id: lowercase letters, digits and hyphens');
  if (up.file && (!/^[A-Za-z0-9+/]+={0,2}$/.test(up.file) || up.template !== `templates/${kindOf(up.template)}.skeleton-${up.id}.json`)) {
    throw new Error(`skeleton: an uploaded file is base64 and becomes templates/<product or page>.skeleton-${up.id}.json`);
  }
  return up;
}

/** The form's fields, checked again here: the Studio checks them, but the workflow can also be started by hand. */
export function parseRequest(json: string): BuildRequest {
  let o: unknown;
  try {
    o = JSON.parse(json);
  } catch {
    throw new Error('request: not JSON');
  }
  if (!isObj(o)) throw new Error('request: expected an object');
  const out = {} as BuildRequest;
  for (const k of Object.keys(LIMITS) as (keyof BuildRequest)[]) {
    const v = o[k] ?? '';
    if (typeof v !== 'string') throw new Error(`request.${k}: expected text`);
    const c = clean(v);
    if (c.length > LIMITS[k]) throw new Error(`request.${k}: longer than ${LIMITS[k]} characters`);
    out[k] = c;
  }
  if (!out.market) throw new Error('request.market: required');
  if (!out.by) throw new Error('request.by: required');
  if (out.handle && !HANDLE.test(out.handle)) throw new Error('request.handle: not a handle');
  if (out.briefUrl && !/^https:\/\/[^\s]+$/.test(out.briefUrl)) throw new Error('request.briefUrl: must be an https link');
  return out;
}
