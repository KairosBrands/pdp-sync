import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { auth, signIn } from '../../auth.ts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = { title: 'Sign in · PDP Studio' };

// Auth.js sends errors here as ?error=<type>.
const WHY: Record<string, string> = {
  AccessDenied: 'That Google account is not on the Studio team. Use your company account, or ask Kyle for access.',
  Configuration: 'Sign-in is not set up yet (AUTH_SECRET, AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET). See docs/STUDIO.md.',
};

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (await auth()) redirect('/');
  return (
    <main className="grid min-h-svh place-items-center bg-sidebar p-4">
      <Card className="w-full max-w-[420px]">
        <CardHeader>
          <CardTitle>
            <h1 className="text-[1.75rem] leading-tight font-bold">PDP Studio</h1>
          </CardTitle>
          <CardDescription className="text-base">Company Google accounts only.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
              {WHY[error] ?? 'Sign-in did not work. Try again.'}
            </p>
          )}
          <form
            action={async () => {
              'use server';
              await signIn('google', { redirectTo: '/' });
            }}
          >
            <Button type="submit" className="w-full">
              Continue with Google
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
