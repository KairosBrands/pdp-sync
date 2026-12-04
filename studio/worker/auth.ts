// Who is asking. Cloudflare Access (Google sign-in) sits in front of the Worker and signs every request; the Worker checks
// that signature itself, so a request that skipped Access (workers.dev, a copied URL) is refused too. Then the TEAM list
// says what the person may see and do.
import { HTTPException } from 'hono/http-exception';
import { verifyWithJwks } from 'hono/jwt';
import type { Member } from '../shared/types.ts';

export type Env = {
  GITHUB_TOKEN: string;
  TEAM: string;
  /** Local runs only: honoured on localhost, never behind Access. */
  DEV_USER?: string;
  PDP_SYNC_REPO: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
};

type Keys = NonNullable<Parameters<typeof verifyWithJwks>[1]['keys']>;
let certs: { url: string; keys: Keys; at: number } | null = null;
// ponytail: Access publishes the next key before it rotates, so 10 minutes of cache never misses a live key.
async function accessKeys(url: string): Promise<Keys> {
  if (certs?.url === url && Date.now() - certs.at < 600_000) return certs.keys;
  const res = await fetch(url);
  const body: unknown = res.ok ? await res.json() : null;
  if (!body || typeof body !== 'object' || !('keys' in body) || !Array.isArray(body.keys)) throw new HTTPException(503, { message: 'Could not read Cloudflare Access keys. Try again in a minute.' });
  certs = { url, keys: body.keys as Keys, at: Date.now() };
  return certs.keys;
}

/** The signed-in person's email, lower case. */
export async function identify(req: Request, env: Env): Promise<string> {
  const host = new URL(req.url).hostname;
  if (env.DEV_USER && (host === 'localhost' || host === '127.0.0.1')) return env.DEV_USER.trim().toLowerCase();
  const team = env.ACCESS_TEAM_DOMAIN?.replace(/\/+$/, '');
  if (!team || !env.ACCESS_AUD) throw new HTTPException(500, { message: 'Cloudflare Access is not set up for the Studio (ACCESS_TEAM_DOMAIN, ACCESS_AUD).' });
  const token = req.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) throw new HTTPException(401, { message: 'Sign in through the company Google account.' });
  let payload: Record<string, unknown>;
  try {
    payload = await verifyWithJwks(token, { keys: await accessKeys(`${team}/cdn-cgi/access/certs`), verification: { aud: env.ACCESS_AUD, iss: team }, allowedAlgorithms: ['RS256'] });
  } catch (e) {
    if (e instanceof HTTPException) throw e;
    throw new HTTPException(401, { message: 'Your sign-in has expired. Reload the page.' });
  }
  if (typeof payload.email !== 'string' || !payload.email.includes('@')) throw new HTTPException(401, { message: 'Your sign-in has no email.' });
  return payload.email.toLowerCase();
}

/** The TEAM secret: [{"email","name","role":"admin"|"member","stores":["ripping"]}]. Admins see every store. */
export function parseTeam(json: string | undefined): Member[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json || '[]');
  } catch {
    throw new HTTPException(500, { message: 'The TEAM secret is not JSON.' });
  }
  if (!Array.isArray(raw)) throw new HTTPException(500, { message: 'The TEAM secret must be a list.' });
  return raw.map((m: unknown, i): Member => {
    const o = m && typeof m === 'object' ? (m as Record<string, unknown>) : {};
    const { email, name, role, stores } = o;
    if (typeof email !== 'string' || !email.includes('@') || typeof name !== 'string' || (role !== 'admin' && role !== 'member') || !Array.isArray(stores) || !stores.every((s) => typeof s === 'string'))
      throw new HTTPException(500, { message: `TEAM[${i}] needs email, name, role (admin or member) and stores (a list).` });
    return { email: email.toLowerCase(), name, role, stores };
  });
}
