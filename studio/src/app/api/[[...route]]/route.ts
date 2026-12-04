// The Studio's API (server/index.ts, a Hono app) under /api, with the settings from the environment.
import { envOf } from '../../../../server/auth.ts';
import app from '../../../../server/index.ts';

const handle = (req: Request): Response | Promise<Response> => app.fetch(req, envOf(process.env));

export { handle as GET, handle as POST };
