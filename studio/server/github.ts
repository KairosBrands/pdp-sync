// GitHub, as the Studio uses it: one GraphQL read of staging, the two workflows' runs, and starting a workflow.
// The token (GITHUB_TOKEN secret) needs Actions read/write on the pdp-sync repo and Contents read on each staging repo.
import type { GhJob, GhRun, StagingRead } from './library.ts';

const API = 'https://api.github.com';
export class GitHubError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2026-03-10',
      'User-Agent': 'pdp-studio',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (res.status === 204) return null as T;
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message = body && typeof body === 'object' && 'message' in body ? String(body.message) : res.statusText;
    throw new GitHubError(res.status, `GitHub ${res.status} on ${path.split('?')[0]}: ${message}`);
  }
  return body as T;
}

type BlobNode = { text: string | null; isTruncated: boolean } | null;
type TreeNode = { entries: { name: string; type: string; object: BlobNode }[] } | null;
const BLOB = '... on Blob { text isTruncated }';
const DIR = `... on Tree { entries { name type object { ${BLOB} } } }`;

/** Staging's templates and section names, pdp-sync's lock and push records, the Studio's notes and added skeletons, in one read. */
export async function readStaging(token: string, repo: string, branch: string): Promise<StagingRead> {
  const [owner = '', name = ''] = repo.split('/');
  const at = (p: string): string => `${branch}:${p}`;
  type Repo = { lock: BlobNode; pushes: TreeNode; notes: TreeNode; skeletons: TreeNode; templates: TreeNode; sections: TreeNode };
  const res = await call<{ data?: { repository: Repo | null }; errors?: { message: string }[] }>(token, '/graphql', {
    method: 'POST',
    body: JSON.stringify({
      query: `query ($owner: String!, $name: String!, $lock: String!, $pushes: String!, $notes: String!, $skeletons: String!, $templates: String!, $sections: String!) {
        repository(owner: $owner, name: $name) {
          lock: object(expression: $lock) { ${BLOB} }
          pushes: object(expression: $pushes) { ${DIR} }
          notes: object(expression: $notes) { ${DIR} }
          skeletons: object(expression: $skeletons) { ${DIR} }
          templates: object(expression: $templates) { ... on Tree { entries { name type } } }
          sections: object(expression: $sections) { ... on Tree { entries { name type } } }
        }
      }`,
      variables: { owner, name, lock: at('.page-clone/live.lock.json'), pushes: at('.page-clone/pushes'), notes: at('.pdp-studio'), skeletons: at('.pdp-studio/skeletons'), templates: at('templates'), sections: at('sections') },
    }),
  });
  const r = res.data?.repository;
  if (!r) throw new GitHubError(502, `GitHub: cannot read ${repo} (${res.errors?.map((e) => e.message).join('; ') || 'no repository'}). Does the token have Contents read on it?`);
  const files = (t: TreeNode): Record<string, string | null> =>
    Object.fromEntries((t?.entries ?? []).filter((e) => e.type === 'blob' && e.name.endsWith('.json')).map((e) => [e.name, e.object && !e.object.isTruncated ? e.object.text : null]));
  let lock = r.lock?.text ?? null;
  // ponytail: GraphQL cuts big blobs; the lock is the one file that can be big, so it alone falls back to the raw read.
  if (r.lock?.isTruncated) lock = await rawFile(token, repo, branch, '.page-clone/live.lock.json');
  const names = (t: TreeNode): string[] => (t?.entries ?? []).filter((e) => e.type === 'blob').map((e) => e.name);
  return { lock, templates: names(r.templates), sections: names(r.sections), notes: files(r.notes), records: files(r.pushes), skeletons: files(r.skeletons) };
}

async function rawFile(token: string, repo: string, branch: string, path: string): Promise<string> {
  const res = await fetch(`${API}/repos/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`, {
    headers: { Accept: 'application/vnd.github.raw+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2026-03-10', 'User-Agent': 'pdp-studio' },
  });
  if (!res.ok) throw new GitHubError(res.status, `GitHub ${res.status} reading ${path}`);
  return res.text();
}

/** Template files by path, for the skeleton previews. */
export async function readFiles(token: string, repo: string, branch: string, paths: string[]): Promise<Record<string, string | null>> {
  if (!paths.length) return {};
  const [owner = '', name = ''] = repo.split('/');
  const vars = Object.fromEntries(paths.map((p, i) => [`p${i}`, `${branch}:${p}`]));
  const res = await call<{ data?: { repository: Record<string, BlobNode> | null } }>(token, '/graphql', {
    method: 'POST',
    body: JSON.stringify({
      query: `query ($owner: String!, $name: String!, ${paths.map((_, i) => `$p${i}: String!`).join(', ')}) {
        repository(owner: $owner, name: $name) { ${paths.map((_, i) => `f${i}: object(expression: $p${i}) { ${BLOB} }`).join(' ')} }
      }`,
      variables: { owner, name, ...vars },
    }),
  });
  const r = res.data?.repository ?? {};
  return Object.fromEntries(paths.map((p, i) => [p, r[`f${i}`]?.text ?? null]));
}

/** The newest runs of both workflows (50 each): enough for the library, which shows the newest run per page. */
export async function listRuns(token: string, repo: string): Promise<GhRun[]> {
  const lists = await Promise.all(
    ['pdp-build.yml', 'pdp-sync.yml'].map((w) =>
      call<{ workflow_runs: GhRun[] }>(token, `/repos/${repo}/actions/workflows/${w}/runs?per_page=50&event=workflow_dispatch`).catch((e: unknown) => {
        // A workflow that is not on main yet has no runs.
        if (e instanceof GitHubError && e.status === 404) return { workflow_runs: [] };
        throw e;
      }),
    ),
  );
  return lists.flatMap((l) => l.workflow_runs);
}

export const getRun = (token: string, repo: string, id: number): Promise<GhRun> => call<GhRun>(token, `/repos/${repo}/actions/runs/${id}`);
export const getJobs = async (token: string, repo: string, id: number): Promise<GhJob[]> => (await call<{ jobs: GhJob[] }>(token, `/repos/${repo}/actions/runs/${id}/jobs?per_page=20`)).jobs;

/** Starts a workflow on main. With API version 2026-03-10 GitHub answers with the new run's id. */
export async function dispatch(token: string, repo: string, workflow: 'pdp-build.yml' | 'pdp-sync.yml', inputs: Record<string, string>): Promise<number | null> {
  const r = await call<{ workflow_run_id?: number } | null>(token, `/repos/${repo}/actions/workflows/${workflow}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main', inputs }) });
  return typeof r?.workflow_run_id === 'number' ? r.workflow_run_id : null;
}
