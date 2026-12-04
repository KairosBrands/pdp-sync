// Pages need a session; without one the browser goes to /signin. The API checks the session itself (server/auth.ts).
import { NextResponse } from 'next/server';
import { devUser } from '../server/auth.ts';
import { auth } from './auth.ts';

export const proxy = auth((req) => {
  if (!req.auth && !devUser(req.nextUrl.hostname, { DEV_USER: process.env.DEV_USER, VERCEL: process.env.VERCEL })) return NextResponse.redirect(new URL('/signin', req.nextUrl.origin));
});

export const config = { matcher: ['/((?!api|signin|_next/static|_next/image|favicon.ico).*)'] };
