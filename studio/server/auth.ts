// Who is asking. Google sign-in (Auth.js, src/auth.ts) gives a session only to people on the TEAM list; every API
// request reads that session again here, and the TEAM list (server/team.ts) says what the person may see and do.
import { HTTPException } from 'hono/http-exception';
import { auth } from '../src/auth.ts';

export type Env = {
  GITHUB_TOKEN: string;
  TEAM: string;
  /** Local runs only: honoured on localhost, never on Vercel. */
  DEV_USER?: string | undefined;
  PDP_SYNC_REPO: string;
};

/** The settings: Vercel's Environment Variables, or .env.local on a local run. */
export const envOf = (e: NodeJS.ProcessEnv): Env => ({
  GITHUB_TOKEN: e.GITHUB_TOKEN ?? '',
  TEAM: e.TEAM ?? '[]',
  DEV_USER: e.DEV_USER,
  PDP_SYNC_REPO: e.PDP_SYNC_REPO || 'KairosBrands/pdp-sync',
});

/**
 * Under `next dev` on this computer with DEV_USER set, that email: the page and the API then skip Google sign-in.
 * Never in a production build (Next fixes NODE_ENV to "production" there), never on Vercel.
 */
export const devUser = (host: string, e: { DEV_USER?: string | undefined; VERCEL?: string | undefined }): string | null =>
  process.env.NODE_ENV === 'development' && e.DEV_USER && !e.VERCEL && (host === 'localhost' || host === '127.0.0.1') ? e.DEV_USER.trim().toLowerCase() : null;

/** The signed-in person's email, lower case. */
export async function identify(req: Request, env: Env): Promise<string> {
  const dev = devUser(new URL(req.url).hostname, { DEV_USER: env.DEV_USER, VERCEL: process.env.VERCEL });
  if (dev) return dev;
  const email = (await auth())?.user?.email;
  if (!email) throw new HTTPException(401, { message: 'Your sign-in has expired. Reload the page to sign in again.' });
  return email.toLowerCase();
}
