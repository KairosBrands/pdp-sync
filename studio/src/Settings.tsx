'use client';
// Settings: who is signed in, and choices that change the Studio for this person only, kept in their browser.
import { useState, type ReactNode } from 'react';
import { LogOutIcon } from 'lucide-react';
import { signOutAction } from './app/actions.ts';
import { useStudio, type Page } from './App.tsx';
import { DRAFT_PREFIX } from './NewPdp.tsx';
import { PageHeader, TIMES_KEY, exactTime } from './ui.tsx';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

type Times = 'ago' | 'exact';
const BACKGROUNDS: readonly (readonly [Page, string, string | null])[] = [
  ['navy', 'Navy', 'Default'],
  ['white', 'White', null],
];
// A tile or row picks its option when clicked anywhere, like the skeleton tiles in New PDP.
const PICK =
  'cursor-pointer rounded-[12px] border-2 transition-[border-color,box-shadow] hover:border-ring/50 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-data-[state=checked]:border-ring has-data-[state=checked]:ring-3 has-data-[state=checked]:ring-ring/22';

/** Read from this browser; blocked storage reads as nothing saved. */
function stored<T>(read: (s: Storage) => T, fallback: T): T {
  try {
    return read(localStorage);
  } catch {
    return fallback;
  }
}

export function SettingsPage() {
  const { me, page, setPage } = useStudio();
  const [times, setTimesState] = useState<Times>(() => (stored((s) => s.getItem(TIMES_KEY), null) === 'exact' ? 'exact' : 'ago'));
  const [drafts, setDrafts] = useState<string[]>(() => stored((s) => Object.keys(s).filter((k) => k.startsWith(DRAFT_PREFIX)), []));
  const [cleared, setCleared] = useState(false);
  const setTimes = (t: Times): void => {
    stored((s) => s.setItem(TIMES_KEY, t), undefined);
    setTimesState(t);
  };
  const clearDrafts = (): void => {
    stored((s) => drafts.forEach((k) => s.removeItem(k)), undefined);
    setDrafts([]);
    setCleared(true);
  };
  const sample = new Date(Date.now() - 5 * 60_000).toISOString();

  return (
    <div className="space-y-8">
      <PageHeader title="Settings" description="For you only. Everything but your account is kept in this browser." />
      <div className="divide-y rounded-xl border bg-card text-card-foreground">
        <Section id="set-account" title="Account" text="The Google account you signed in with. An admin changes roles and stores.">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5 text-sm">
            <dt className="text-muted-foreground">Name</dt>
            <dd className="font-medium">{me.name}</dd>
            <dt className="text-muted-foreground">Email</dt>
            <dd className="break-all">{me.email}</dd>
            <dt className="text-muted-foreground">Role</dt>
            <dd>{me.role === 'admin' ? 'Admin: builds pages and publishes them to live' : 'Strategist: builds pages'}</dd>
            <dt className="text-muted-foreground">Stores</dt>
            <dd>{me.stores.map((s) => s.name).join(', ')}</dd>
          </dl>
          <form action={signOutAction} className="mt-5">
            <Button type="submit" variant="outline" size="sm">
              <LogOutIcon aria-hidden />
              Sign out
            </Button>
          </form>
        </Section>

        <Section id="set-bg" title="Background" text="Behind every page. Tables and cards stay white on both.">
          <RadioGroup value={page} onValueChange={(v) => setPage(v === 'white' ? 'white' : 'navy')} aria-labelledby="set-bg" className="grid max-w-[30rem] grid-cols-2 gap-3">
            {BACKGROUNDS.map(([value, name, tag]) => (
              <div key={value} onClick={() => setPage(value)} className={`space-y-2.5 p-2.5 ${PICK}`}>
                <RadioGroupItem value={value} aria-labelledby={`bg-${value}`} className="sr-only" />
                {/* A small picture of the Studio: the sidebar, the page behind and one white card. */}
                <div aria-hidden className="flex aspect-[16/10] overflow-hidden rounded-md border">
                  <div className="w-1/4 bg-sidebar" />
                  <div className={`flex-1 p-[9%] ${value === 'navy' ? 'bg-sidebar' : 'bg-white'}`}>
                    <div className={`mb-[8%] h-[9%] w-1/2 rounded-full ${value === 'navy' ? 'bg-white/80' : 'bg-sidebar/80'}`} />
                    <div className="h-[62%] rounded-[3px] border border-black/10 bg-white" />
                  </div>
                </div>
                <p className="flex items-center gap-2 px-0.5 text-sm font-semibold">
                  <span id={`bg-${value}`}>{name}</span>
                  {tag && <span className="text-xs font-normal text-muted-foreground">{tag}</span>}
                </p>
              </div>
            ))}
          </RadioGroup>
        </Section>

        <Section id="set-times" title="Times" text="How the library and runs say when something happened. Hover a time to see the other way.">
          <RadioGroup value={times} onValueChange={(v) => setTimes(v === 'exact' ? 'exact' : 'ago')} aria-labelledby="set-times" className="grid max-w-[30rem] gap-2.5 sm:grid-cols-2">
            {(
              [
                ['ago', 'How long ago', '5 min ago'],
                ['exact', 'Date and time', exactTime(sample)],
              ] as const
            ).map(([value, name, example]) => (
              <Label key={value} htmlFor={`times-${value}`} className={`flex items-start gap-3 px-3.5 py-3 ${PICK}`}>
                <RadioGroupItem id={`times-${value}`} value={value} className="mt-0.5" />
                <span className="grid gap-0.5">
                  <span className="text-sm font-semibold">{name}</span>
                  <span className="text-xs font-normal text-muted-foreground">{example}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </Section>

        <Section id="set-drafts" title="Saved answers" text="New PDP keeps the answers you have not built yet, so a reload loses nothing.">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button type="button" variant="outline" size="sm" disabled={!drafts.length} onClick={clearDrafts}>
              Clear saved answers
            </Button>
            <p role="status" className="text-sm text-muted-foreground">
              {drafts.length ? 'A New PDP you started is saved here.' : cleared ? 'Cleared. New PDP starts empty.' : 'Nothing saved.'}
            </p>
          </div>
        </Section>
      </div>
    </div>
  );
}

function Section({ id, title, text, children }: { id: string; title: string; text: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-4 p-5 sm:p-6 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:gap-10">
      <div className="space-y-1">
        <h2 id={id} className="font-heading text-base font-semibold">
          {title}
        </h2>
        <p className="text-sm text-pretty text-muted-foreground">{text}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
