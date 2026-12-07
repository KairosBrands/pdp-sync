// New PDP: skeleton → market + angle → brief → Generate (pdp-build.yml) → the build's progress → the staging URL.
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, CopyIcon, ExternalLinkIcon, HistoryIcon, InfoIcon, Loader2Icon, SparklesIcon, UploadIcon } from 'lucide-react';
import type { BuildInput, Library, RunDetail, SkeletonInfo, Started, StepState, StoreSummary } from '../shared/types.ts';
import { ago, api, running, useLoad } from './api.ts';
import { Report } from './Library.tsx';
import { ExtLink, PageHeader, Path, Problem, SkeletonPreview, SkeletonSummary, Steps } from './ui.tsx';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

const TILES = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-3';
const EMPTY: BuildInput = { skeleton: '', market: '', angle: '', who: '', point: '', offer: '', briefUrl: '', handle: '' };
export const DRAFT_PREFIX = 'pdp-studio-draft-';
const draftKey = (store: string): string => DRAFT_PREFIX + store;

/** The New PDP answers saved in this browser, so a reload or a click away loses nothing. Anything unreadable counts as none. */
function readDraft(store: string): { d: BuildInput; step: number } | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(draftKey(store)) ?? 'null');
    if (!v || typeof v !== 'object' || !('d' in v) || !v.d || typeof v.d !== 'object') return null;
    const saved = v.d as Record<string, unknown>;
    const d = Object.fromEntries(Object.keys(EMPTY).map((k) => [k, typeof saved[k] === 'string' ? saved[k] : ''])) as BuildInput;
    const step = 'step' in v && (v.step === 2 || v.step === 3) ? v.step : 1;
    return Object.values(d).some(Boolean) ? { d, step } : null;
  } catch {
    return null; // storage blocked or not JSON: start empty
  }
}

/** A label, its control and an optional hint under it. */
function Field({ id, label, hint, children, className }: { id: string; label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('grid content-start gap-2', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function NewPdp({ store }: { store: StoreSummary }) {
  const router = useRouter();
  const [draft] = useState(() => readDraft(store.key));
  const [step, setStep] = useState(draft?.step ?? 1);
  const [d, setD] = useState<BuildInput>(draft?.d ?? EMPTY);
  const [restored, setRestored] = useState(!!draft);
  const [preview, setPreview] = useState<SkeletonInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const skeletons = useLoad<SkeletonInfo[]>(`/stores/${store.key}/skeletons`);
  const lib = useLoad<Library>(`/stores/${store.key}/library`);
  const put = (k: keyof BuildInput, v: string): void => setD((x) => ({ ...x, [k]: v }));
  const set = (k: keyof BuildInput) => (e: { target: { value: string } }) => put(k, e.target.value);
  const skeleton = skeletons.data?.find((s) => s.id === d.skeleton) ?? null;
  // A saved draft whose skeleton is gone starts again at the skeleton step.
  if (step > 1 && skeletons.data && !skeleton) setStep(1);
  useEffect(() => {
    try {
      if (Object.values(d).some(Boolean)) localStorage.setItem(draftKey(store.key), JSON.stringify({ d, step }));
      else localStorage.removeItem(draftKey(store.key));
    } catch {
      // storage blocked: the answers are just not kept
    }
  }, [d, step, store.key]);
  const startOver = (): void => {
    setD(EMPTY);
    setStep(1);
    setRestored(false);
  };

  const generate = async (): Promise<void> => {
    setSending(true);
    setError(null);
    try {
      const r = await api<Started>(`/stores/${store.key}/builds`, { body: { ...d, handle: d.handle.trim() } });
      try {
        localStorage.removeItem(draftKey(store.key));
      } catch {
        // storage blocked: nothing was kept
      }
      router.push(r.run ? `/run/${r.run.id}` : '/');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSending(false);
    }
  };

  const header = (
    <div className="space-y-4">
      <PageHeader title="New PDP" description={`Claude builds it in ${store.name}'s staging theme. Nothing reaches shoppers until an admin publishes it.`} />
      <Steps on={step} />
      {restored && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" role="status">
          <HistoryIcon className="size-4" aria-hidden />
          Picked up where you left off. Your answers stay on this computer until you generate.
          <Button type="button" size="xs" variant="outline" className="h-7 px-2.5" onClick={startOver}>
            Start over
          </Button>
        </p>
      )}
    </div>
  );

  if (step === 1)
    return (
      <div className="space-y-8">
        {header}
        <section className="space-y-4" aria-labelledby="pick">
          <div className="space-y-1">
            <h2 id="pick" className="text-xl font-semibold">
              Pick a skeleton
            </h2>
            <p className="text-sm text-muted-foreground">The page structure Claude writes into. Each one is a template in the staging theme.</p>
          </div>
          <Problem text={skeletons.error} />
          {!skeletons.data && !skeletons.error && (
            <div className={TILES}>
              <Skeleton className="h-64 rounded-xl" />
              <Skeleton className="h-64 rounded-xl" />
            </div>
          )}
          {skeletons.data && (
            <RadioGroup value={d.skeleton} onValueChange={(v) => put('skeleton', v)} aria-label="Skeleton" className={TILES}>
              {skeletons.data.map((s) => (
                // The mock's tile: the whole tile picks it, the picked one gets the orange border.
                <div
                  key={s.id}
                  onClick={() => put('skeleton', s.id)}
                  className="relative flex min-w-0 cursor-pointer flex-col gap-1 rounded-[12px] border-2 bg-card p-3.5 transition-[border-color,box-shadow] hover:border-ring/50 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-data-[state=checked]:border-ring has-data-[state=checked]:ring-3 has-data-[state=checked]:ring-ring/22"
                >
                  <RadioGroupItem value={s.id} aria-labelledby={`sk-${s.id}`} className="sr-only" />
                  <SkeletonSummary skeleton={s} nameId={`sk-${s.id}`} />
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-8 self-start px-0 text-sm text-make"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPreview(s);
                    }}
                  >
                    Preview
                  </Button>
                </div>
              ))}
            </RadioGroup>
          )}
        </section>
        <div className="flex justify-end border-t pt-6">
          <Button disabled={!d.skeleton} onClick={() => setStep(2)}>
            Continue to Market + angle
            <ArrowRightIcon aria-hidden />
          </Button>
        </div>
        {preview && <SkeletonPreview skeleton={preview} onClose={() => setPreview(null)} />}
      </div>
    );

  if (step === 2) {
    const m = d.market.trim().toLowerCase();
    const first = d.angle.trim().toLowerCase().split(/\s+/)[0] ?? '';
    const hit = m ? lib.data?.rows.find((r) => r.market.toLowerCase() === m && (!first || r.angle.toLowerCase().includes(first))) : undefined;
    const hitUrl = hit && (hit.live ?? hit.onLiveTheme ?? hit.preview);
    return (
      <div className="space-y-8">
        {header}
        <Card className="max-w-3xl">
          <form
            className="contents"
            onSubmit={(e) => {
              e.preventDefault();
              setStep(3);
            }}
          >
            <CardHeader>
              <CardTitle className="font-semibold">Market and angle</CardTitle>
              <CardDescription>The market groups pages in the library. The angle is the person and moment this page speaks to.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5 sm:grid-cols-2">
              <Field id="mk" label="Market" hint="Pick one the library already has, or type a new one.">
                <Input id="mk" list="mks" value={d.market} onChange={set('market')} placeholder="Knee pain" required maxLength={80} autoFocus />
                <datalist id="mks">
                  {[...new Set(lib.data?.rows.map((r) => r.market))].map((x) => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
              </Field>
              <Field id="an" label="Angle or avatar" hint="Optional. Leave it empty for the market's main page.">
                <Input id="an" value={d.angle} onChange={set('angle')} placeholder="Stairs at 60" maxLength={120} />
              </Field>
              <div aria-live="polite" className="sm:col-span-2 empty:hidden">
                {hit && (
                  <Alert variant="needs">
                    <InfoIcon aria-hidden />
                    <AlertTitle>A page like this exists: {hit.angle}</AlertTitle>
                    <AlertDescription>
                      <p>
                        Use it, or continue to make a new angle. {hitUrl && <ExtLink href={hitUrl}>Open it</ExtLink>}
                      </p>
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </CardContent>
            <CardFooter className="justify-between border-t">
              <Button type="button" variant="ghost" onClick={() => setStep(1)}>
                <ArrowLeftIcon aria-hidden />
                Back
              </Button>
              <Button type="submit">
                Continue to Brief
                <ArrowRightIcon aria-hidden />
              </Button>
            </CardFooter>
          </form>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {header}
      <Card className="max-w-3xl">
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            void generate();
          }}
        >
          <CardHeader>
            <CardTitle className="font-semibold">Brief</CardTitle>
            <CardDescription>
              Tell Claude what you know about {d.market || 'the market'}
              {d.angle ? `, ${d.angle}` : ''}. It researches the rest.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <Field id="q1" label="Who is this for, and what moment are they in?" className="sm:col-span-2">
              <Textarea id="q1" value={d.who} onChange={set('who')} maxLength={2000} rows={3} placeholder="Women 55-70 whose knees ache on the stairs; already tried a cheap sleeve that slid down." />
            </Field>
            <Field id="q2" label="The big selling point, and anything the page must say" className="sm:col-span-2">
              <Textarea id="q2" value={d.point} onChange={set('point')} maxLength={2000} rows={3} placeholder="Stays put all day without pinching. Must be front and center." />
            </Field>
            <Field id="q3" label="Product and offer">
              <Input id="q3" value={d.offer} onChange={set('offer')} maxLength={300} placeholder={`${store.brand}, main offer`} />
            </Field>
            <Field id="q4" label="Notion brief or ad link" hint="Optional. https links only.">
              <Input id="q4" type="url" value={d.briefUrl} onChange={set('briefUrl')} maxLength={500} placeholder="https://" pattern="https://.*" />
            </Field>
            {skeleton?.kind === 'product' ? (
              <Field id="q5" label="Product it will be shown on">
                <Select value={d.handle || store.products[0] || ''} onValueChange={(v) => put('handle', v)}>
                  <SelectTrigger id="q5" className="w-full font-mono">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {store.products.map((p) => (
                      <SelectItem key={p} value={p} className="font-mono">
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : (
              <Field id="q5" label="Page handle" hint="Optional: the Shopify page it will be turned on for.">
                <Input id="q5" value={d.handle} onChange={set('handle')} maxLength={100} pattern="[a-z0-9][a-z0-9\-]*" placeholder="knee-pain-stairs" className="font-mono" />
              </Field>
            )}
            <div className="grid gap-2 sm:col-span-2">
              <span className="text-sm leading-none font-medium" id="docs">
                Docs: research, reviews, briefs
              </span>
              <div aria-labelledby="docs" aria-disabled="true" className="flex items-center justify-center gap-3 rounded-xl border-2 border-dashed px-4 py-4 text-sm text-muted-foreground">
                <UploadIcon className="size-4 shrink-0" aria-hidden />
                Uploading docs is not connected yet. Put the links in the brief above.
              </div>
            </div>
            <div className="sm:col-span-2 empty:hidden">
              <Problem text={error} />
            </div>
          </CardContent>
          <CardFooter className="flex-wrap justify-between gap-3 border-t">
            <Button type="button" variant="ghost" onClick={() => setStep(2)}>
              <ArrowLeftIcon aria-hidden />
              Back
            </Button>
            <Button type="submit" variant="make" disabled={sending}>
              {sending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
              {sending ? 'Starting…' : 'Generate PDP'}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}

// Progress dots in the Studio's colours: green when done, blue pulsing while running, red where it stopped.
const STEP_DOT: Record<StepState, { dot: string; word: string }> = {
  done: { dot: 'bg-live', word: 'Done' },
  running: { dot: 'bg-busy motion-safe:animate-pulse', word: 'Running…' },
  failed: { dot: 'bg-destructive', word: 'Stopped here' },
  skipped: { dot: 'bg-border', word: 'Skipped' },
  pending: { dot: 'bg-border', word: '' },
};

/** A run's progress: the build's five steps, then the staging URL when it is done. */
export function RunPage({ id }: { id: number }) {
  const [poll, setPoll] = useState(10_000);
  const run = useLoad<RunDetail>(`/runs/${id}`, poll);
  const r = run.data;
  if (r && !running(r) && poll) setPoll(0);
  const done = r?.state === 'succeeded';
  const lib = useLoad<Library>(done && r.what === 'build' ? `/stores/${r.store}/library` : null);
  const row = lib.data?.rows.find((x) => x.template === r?.target);
  const [copied, setCopied] = useState('');
  const savedStep = r?.steps.find((s) => s.name === 'Save the page to staging');

  if (!r)
    return (
      <div className="space-y-8">
        <PageHeader title="Building your PDP" />
        {run.error ? (
          <Problem text={run.error} />
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2Icon className="size-4 animate-spin" aria-hidden />
            Reading the run…
          </p>
        )}
      </div>
    );

  if (done && r.what === 'build') {
    const url = row?.preview ?? null;
    return (
      <div className="space-y-8">
        <div className="space-y-4">
          <PageHeader title="Ready to review" description="In the staging theme, not live. An admin publishes it from the library; a reviewer approves the live write in GitHub." />
          <Steps on={5} />
        </div>
        <Card className="max-w-3xl">
          <CardHeader>
            <CardTitle className="font-semibold">Staging preview</CardTitle>
            <CardDescription>
              <Path className="text-xs">{r.target}</Path>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {url ? (
              <>
                <a href={url} target="_blank" rel="noopener" className="block font-heading text-[clamp(1.125rem,2.6vw,1.625rem)] leading-snug break-all text-live underline-offset-4 hover:underline">
                  {url.replace(/^https:\/\//, '')}
                </a>
                <div className="flex flex-wrap gap-2.5">
                  <Button
                    type="button"
                    variant="make"
                    onClick={() =>
                      navigator.clipboard.writeText(url).then(
                        () => setCopied('Copied.'),
                        () => setCopied('Select the URL to copy it.'),
                      )
                    }
                  >
                    {copied === 'Copied.' ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
                    Copy URL
                  </Button>
                  <Button asChild variant="outline">
                    <a href={url} target="_blank" rel="noopener">
                      Open
                      <ExternalLinkIcon aria-hidden />
                    </a>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href="/">See it in the library</Link>
                  </Button>
                </div>
              </>
            ) : lib.error ? (
              <Problem text={lib.error} />
            ) : (
              <p className="text-sm text-muted-foreground">Finding the page in staging…</p>
            )}
            <p className="text-xs text-muted-foreground empty:hidden" role="status">
              {copied}
            </p>
            {row?.report && <Report text={row.report} />}
          </CardContent>
        </Card>
      </div>
    );
  }

  const stopped = r.state === 'failed' || r.state === 'cancelled';
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <PageHeader
          title={stopped ? (r.what === 'build' ? 'The build stopped' : 'The run stopped') : r.state === 'succeeded' ? 'Done in GitHub' : r.state === 'waiting' ? 'Waiting for approval' : r.what === 'build' ? 'Building your PDP' : 'Running in GitHub'}
          description={<Path>{r.target}</Path>}
        />
        {r.what === 'build' && <Steps on={4} />}
      </div>
      <Card className="max-w-3xl">
        <CardContent>
          <ol>
            {r.steps.map((s) => {
              const { dot, word } = STEP_DOT[s.state];
              return (
                <li key={s.name} className="flex items-center gap-2.5 border-b py-2.5 first:pt-0 last:border-b-0 last:pb-0">
                  <span aria-hidden className={cn('size-3 shrink-0 rounded-full', dot)} />
                  <span className={cn(s.state === 'pending' && 'text-muted-foreground')}>{s.name}</span>
                  {word && <span className={cn('text-[0.8125rem]', s.state === 'failed' ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{word}</span>}
                </li>
              );
            })}
            {!r.steps.length && (
              <li className="flex items-center gap-2.5 text-muted-foreground">
                <span aria-hidden className="size-3 shrink-0 rounded-full bg-busy motion-safe:animate-pulse" />
                Waiting for GitHub to start…
              </li>
            )}
          </ol>
        </CardContent>
        <CardFooter className="flex-col items-start gap-4 border-t">
          <p className="text-sm text-muted-foreground">
            {stopped && r.what !== 'build'
              ? 'It stopped before the end. Open the run to see why.'
              : stopped
              ? savedStep?.state === 'done'
                ? 'The page is in staging, but the check for live found problems. Open the run to see them.'
                : 'Nothing reached staging. Open the run for the log; Generate again when it is fixed.'
              : r.state === 'succeeded'
                ? 'Finished. The library shows where the page stands now.'
                : `${r.state === 'waiting' ? 'A reviewer approves it in GitHub first. ' : ''}Started ${ago(r.at)}. You can close this page: the library shows the page when it is ready.`}
          </p>
          <Problem text={run.error} />
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <a href={r.url} target="_blank" rel="noopener">
                {r.state === 'waiting' ? 'Approve in GitHub' : 'Open the run in GitHub'}
                <ExternalLinkIcon aria-hidden />
              </a>
            </Button>
            <Button asChild variant="ghost">
              <Link href="/">Back to the library</Link>
            </Button>
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}
