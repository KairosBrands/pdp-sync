import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

// Any address the Studio does not have, in the Studio's own look.
export default function NotFound() {
  return (
    <main className="grid min-h-svh place-items-center bg-sidebar p-4">
      <title>Page not found · PDP Studio</title>
      <Card className="w-full max-w-[420px]">
        <CardHeader>
          <CardTitle>
            <h1 className="text-[1.75rem] leading-tight font-bold">Page not found</h1>
          </CardTitle>
          <CardDescription className="text-base">PDP Studio has no page at this address.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild className="w-full">
            <Link href="/">Go to the PDP library</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
