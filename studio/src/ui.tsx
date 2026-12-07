// Pieces more than one page uses: page header, errors, links, the wizard's steps, a page's stage, skeleton summaries.
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { CheckIcon, CircleAlertIcon, CopyIcon, ExternalLinkIcon } from 'lucide-react';
import type { Row, RunInfo, SkeletonInfo } from '../shared/types.ts';
import { ago, running } from './api.ts';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export function PageHeader({ title, description, children }: { title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      {/* The tab says which screen this is (and on a run, how the build stands). React puts it in the head. */}
      <title>{`${title} · PDP Studio`}</title>
      <div className="min-w-0 flex-[1_1_20rem] space-y-1.5">
        <h1 className="text-[clamp(1.625rem,3vw,2.125rem)] leading-[1.1] font-semibold">{title}</h1>
        {description && <div className="text-pretty text-muted-foreground">{typeof description === 'string' ? <p className="max-w-[70ch]">{description}</p> : description}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export const Problem = ({ text }: { text: string | null }) =>
  text ? (
    <Alert variant="destructive">
      <CircleAlertIcon aria-hidden />
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  ) : null;

/** A link that opens outside the Studio (the store, GitHub). */
export const ExtLink = ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
  <a href={href} target="_blank" rel="noopener" className={cn('inline-flex items-baseline gap-1 font-semibold text-make underline-offset-4 hover:underline', className)}>
    <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    <ExternalLinkIcon className="size-3 shrink-0 translate-y-px opacity-60" aria-hidden />
  </a>
);

// How times read, per person (Settings): 'exact' for the date and time, anything else for how long ago.
export const TIMES_KEY = 'pdp-studio-times';
export const exactTime = (iso: string): string => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** "3 hours ago" with the date and time on hover, or the other way round when Settings says so. */
export const When = ({ iso }: { iso: string }) => {
  const words = ago(iso);
  if (!words) return null;
  let exact = false;
  try {
    exact = localStorage.getItem(TIMES_KEY) === 'exact';
  } catch {
    // storage blocked (or no browser): how long ago
  }
  return (
    <time dateTime={iso} title={exact ? words : exactTime(iso)}>
      {exact ? exactTime(iso) : words}
    </time>
  );
};

/** Copies a link; says "Copied" for a moment, or how to copy it by hand when the browser refuses. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [said, setSaid] = useState('');
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(''), 2500);
    return () => clearTimeout(t);
  }, [said]);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="size-7 text-muted-foreground hover:text-foreground"
        aria-label={label}
        title={said || label}
        onClick={() =>
          Promise.resolve()
            .then(() => navigator.clipboard.writeText(text))
            .then(
              () => setSaid('Copied'),
              () => setSaid('The browser blocked copying: open the link and copy it from the address bar.'),
            )
        }
      >
        {said === 'Copied' ? <CheckIcon className="text-live" aria-hidden /> : <CopyIcon aria-hidden />}
      </Button>
      <span role="status" className="sr-only">
        {said}
      </span>
    </>
  );
}

/** A file name, handle or path. */
export const Path = ({ children, className }: { children: ReactNode; className?: string }) => (
  <code className={cn('font-mono text-[0.8125rem] [overflow-wrap:anywhere] text-muted-foreground', className)}>{children}</code>
);

/** A button for a feature that is not built yet: shown, so the page keeps Kyle's layout, but it does nothing. */
export function Soon({ label, why, icon }: { label: string; why: string; icon?: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="inline-flex rounded-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
          <Button variant="outline" disabled>
            {icon}
            {label}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{why}</TooltipContent>
    </Tooltip>
  );
}

const WIZARD = ['Skeleton', 'Market + angle', 'Brief', 'Build', 'URL'] as const;
/** The New PDP steps as the mock's pills, in order; `on` is 1-based. */
export function Steps({ on }: { on: number }) {
  return (
    <nav aria-label="New PDP steps">
      <ol className="flex flex-wrap gap-2">
        {WIZARD.map((t, i) => (
          <li
            key={t}
            aria-current={i + 1 === on ? 'step' : undefined}
            className={cn('rounded-full border px-3 py-1.5 text-[0.8125rem]', i + 1 === on ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground')}
          >
            {i + 1}. {t}
            {i + 1 < on && <span className="sr-only"> (done)</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

// --- a page's stage: staging → live theme → live -------------------------------------------------------------------

export const RUN_WORD: Record<RunInfo['what'], string> = { build: 'build', push: 'publish', publish: 'turn on', rollback: 'undo', pull: 'copy of live', status: 'status check', skeleton: 'skeleton upload' };

/** One colour per meaning (the library's legend says it): green = live / working, amber = needs you, blue = on its way,
 *  red = a problem. Plain is a label, not a state. Solid tints, so a chip reads the same on white and on navy. */
const CHIP = {
  live: 'bg-good-soft text-live',
  draft: 'bg-needs-soft text-warn',
  bad: 'bg-bad-soft text-destructive',
  theme: 'bg-busy-soft text-busy',
  plain: 'bg-secondary text-secondary-foreground',
} as const;

export const Chip = ({ tone, children, className }: { tone: keyof typeof CHIP; children: ReactNode; className?: string }) => (
  <span className={cn('inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', CHIP[tone], className)}>{children}</span>
);

/** The four colours and what they mean, as chips. */
export const Legend = () => (
  <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[0.8125rem]">
    <span>Colours:</span>
    <Chip tone="live">Green: live, working</Chip>
    <Chip tone="draft">Amber: needs you</Chip>
    <Chip tone="theme">Blue: on its way</Chip>
    <Chip tone="bad">Red: a problem</Chip>
  </p>
);

function stageOf(r: Row): { word: string; tone: keyof typeof CHIP } {
  switch (r.status) {
    case 'building':
      return { word: 'Draft / building', tone: 'theme' };
    case 'build-failed':
      return { word: 'Build failed', tone: 'bad' };
    case 'ready':
      return { word: 'Ready to review', tone: 'draft' };
    case 'publishing': {
      const what = r.run?.what;
      if (r.run?.state === 'waiting') return { word: 'Waiting for approval', tone: 'draft' };
      return { word: what === 'publish' ? 'Turning on' : what === 'rollback' ? 'Undoing' : 'Publishing', tone: 'theme' };
    }
    case 'on-live-theme':
      return { word: 'On live theme', tone: 'theme' };
    case 'live':
      return { word: 'Live', tone: 'live' };
    case 'push-unverified':
      return { word: 'Check needed', tone: 'bad' };
  }
}

/** The page's status as a chip, then where its run is. */
export function Stage({ row: r }: { row: Row }) {
  const { word, tone } = stageOf(r);
  const run = r.run;
  return (
    <div className="space-y-1.5">
      <Chip tone={tone} className="px-3 py-1 text-[0.8125rem]">
        {word}
      </Chip>
      {run && (
        <p className="text-xs">
          {r.status === 'building' ? (
            <Link className="font-semibold text-make underline-offset-4 hover:underline" href={`/run/${run.id}`}>
              See progress
            </Link>
          ) : run.state === 'waiting' ? (
            // The live write waits for a reviewer: this opens the run, where GitHub shows Review deployments.
            <Button size="xs" className="h-7 px-2.5" asChild>
              <a href={run.url} target="_blank" rel="noopener">
                Approve in GitHub
                <ExternalLinkIcon aria-hidden />
              </a>
            </Button>
          ) : (
            <ExtLink href={run.url}>
              {running(run) ? 'Open in GitHub' : `Last ${RUN_WORD[run.what]} ${run.state === 'cancelled' ? 'was cancelled' : 'failed'}: see the run`}
            </ExtLink>
          )}
        </p>
      )}
    </div>
  );
}

// --- skeletons --------------------------------------------------------------------------------------------------------

function Outline({ sections, max = Infinity }: { sections: string[]; max?: number }) {
  if (!sections.length) return <p className="text-sm text-warn">Not in the staging theme yet, so its sections cannot be listed.</p>;
  return (
    <ol className="min-h-[7.5rem] space-y-1 rounded-lg bg-secondary px-3 py-2.5 text-[0.8125rem] text-muted-foreground">
      {sections.slice(0, max).map((x, i) => (
        <li key={i} className="flex gap-2.5">
          <span className="w-4 shrink-0 text-right tabular-nums opacity-70">{i + 1}</span>
          <span className="min-w-0 truncate">{x}</span>
        </li>
      ))}
      {sections.length > max && <li className="pl-6.5">and {sections.length - max} more</li>}
    </ol>
  );
}

/** A skeleton tile's body, as in the mock: its sections where the mock has a picture, the name, who it is for. */
export function SkeletonSummary({ skeleton: s, nameId }: { skeleton: SkeletonInfo; nameId?: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2.5">
      <Outline sections={s.sections} max={5} />
      <div className="flex items-start justify-between gap-3 pt-1">
        <h3 id={nameId} className="text-base leading-snug font-semibold">
          {s.name}
        </h3>
        <Chip tone="plain">{s.kind === 'product' ? 'Product page' : 'Page'}</Chip>
      </div>
      <p className="-mt-1.5 text-[0.8125rem] text-pretty text-muted-foreground">
        {s.for}
        {s.sections.length > 0 && ` · ${s.sections.length} sections`}
      </p>
      <Path className="text-xs">{s.template}</Path>
    </div>
  );
}

export function SkeletonPreview({ skeleton: s, onClose }: { skeleton: SkeletonInfo; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{s.name}</DialogTitle>
          <DialogDescription>
            {s.for}. {s.sections.length ? `${s.sections.length} sections, in page order.` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[55vh] space-y-3 overflow-y-auto">
          <Outline sections={s.sections} />
          <Path className="block text-xs">{s.template}</Path>
        </div>
        <DialogFooter>
          <Button variant="outline" asChild>
            <a href={s.example} target="_blank" rel="noopener">
              Open live example
              <ExternalLinkIcon aria-hidden />
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
