// The TEAM setting: who may use the Studio, their role and their stores.
import { HTTPException } from 'hono/http-exception';
import type { Member } from '../shared/types.ts';

/** The TEAM setting: [{"email","name","role":"admin"|"member","stores":["ripping"]}]. Admins see every store. */
export function parseTeam(json: string | undefined): Member[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json || '[]');
  } catch {
    throw new HTTPException(500, { message: 'The TEAM setting is not JSON.' });
  }
  if (!Array.isArray(raw)) throw new HTTPException(500, { message: 'The TEAM setting must be a list.' });
  return raw.map((m: unknown, i): Member => {
    const o = m && typeof m === 'object' ? (m as Record<string, unknown>) : {};
    const { email, name, role, stores } = o;
    if (typeof email !== 'string' || !email.includes('@') || typeof name !== 'string' || (role !== 'admin' && role !== 'member') || !Array.isArray(stores) || !stores.every((s) => typeof s === 'string'))
      throw new HTTPException(500, { message: `TEAM[${i}] needs email, name, role (admin or member) and stores (a list).` });
    return { email: email.toLowerCase(), name, role, stores };
  });
}
