// The PDP library: every page of the store, grouped by market, with where it stands and what an admin can do next.
import { useState } from 'react';
import Link from 'next/link';
import { CircleCheckIcon, InfoIcon, MegaphoneIcon, PlusIcon, PowerIcon, RefreshCwIcon, SearchIcon, ShoppingCartIcon, TriangleAlertIcon, Undo2Icon, UploadIcon } from 'lucide-react';
import type { Library, Me, Row, RunInfo, Started, StoreSummary } from '../shared/types.ts';
import { api, running, useLoad } from './api.ts';
import { Chip, CopyButton, ExtLink, Legend, PageHeader, Path, Problem, RUN_WORD, Stage, When } from './ui.tsx';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

type Action = { kind: 'publish' | 'turn-on' | 'undo'; row: Row } | { kind: 'pull' };

export function LibraryPage({ me, store }: { me: Me; store: StoreSummary }) {
  const [poll, setPoll] = useState(0);
  const lib = useLoad<Library>(`/stores/${store.key}/library`, poll);
  const [action, setAction] = useState<Action | null>(null);
  const [startedRun, setStartedRun] = useState<RunInfo | null>(null);
  const [find, setFind] = useState('');
  const data = lib.data;
  const busy = !!data && (running(data.pull) || data.rows.some((r) => running(r.run)));
  if (poll !== (busy ? 20_000 : 0)) setPoll(busy ? 20_000 : 0);

  const admin = me.role === 'admin';
  const all = data?.rows ?? [];
  // Find: every word must appear in the page's name, market, template or URL.
  const words = find.toLowerCase().split(/s+/).filter(Boolean);
  const rows = all.filter((r) => words.every((w) => [r.angle, r.market, r.template, r.live ?? r.onLiveTheme ?? r.preview ?? ''].join(' ').toLowerCase().includes(w)));
  const markets = [...new Set(rows.map((r) => r.market))];
  const liveRows = all.filter((r) => r.status === 'live');
  const copying = running(data?.pull ?? null);
  return (
    <div className="space-y-8">
      <PageHeader
        title="PDP library"
        description={
          <>
            <p>{data ? `${all.length} ${all.length === 1 ? 'page' : 'pages'} across ${new Set(all.map((r) => r.market)).size} ${new Set(all.map((r) => r.market)).size === 1 ? 'market' : 'markets'}. Check here before making a new one.` : `Reading ${store.name}'s staging theme…`}</p>
            {/* The mock's sync bar. */}
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2.5 text-[0.8125rem] text-foreground">
              <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-2">
                <span className="inline-flex items-center gap-1.5">
                  <RefreshCwIcon className={cn('size-3.5', copying && 'motion-safe:animate-spin')} aria-hidden />
                  {copying ? (
                    'Copying live into staging now'
                  ) : data?.liveCopiedAt ? (
                    <span>
                      Live copied into staging <When iso={data.liveCopiedAt} />
                    </span>
                  ) : data ? (
                    'Live not copied into staging yet'
                  ) : (
                    '…'
                  )}
                </span>
                {admin && (
                  <Button size="xs" className="h-7 px-2.5" disabled={!data || copying} onClick={() => setAction({ kind: 'pull' })}>
                    Bring live into staging
                  </Button>
                )}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShoppingCartIcon className="size-3.5" aria-hidden />
                <b className="text-[0.9375rem] tabular-nums">{data ? `${liveRows.filter((r) => r.checkout === 'pass').length}/${liveRows.length}` : '…'}</b> live pages firing to checkout
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MegaphoneIcon className="size-3.5" aria-hidden />
                <b className="text-[0.9375rem] opacity-40">–</b> ads running <span className="text-muted-foreground">(not connected)</span>
              </span>
            </div>
            <p className="mt-2 max-w-[70ch] text-[0.8125rem] text-muted-foreground">Every build copies live into staging first. Checkout is tested when a page is turned on.</p>
            <div className="mt-3 text-foreground">
              <Legend />
            </div>
          </>
        }
      >
        <Button variant="make" asChild>
          <Link href="/new">
            <PlusIcon aria-hidden />
            New PDP
          </Link>
        </Button>
      </PageHeader>

      {(startedRun || lib.error || data?.problems.length || (data && !data.liveCopiedAt)) && (
        <div className="space-y-3">
          {startedRun && (
            <Alert variant="good">
              <CircleCheckIcon aria-hidden />
              <AlertTitle>The {RUN_WORD[startedRun.what]} has started in GitHub.</AlertTitle>
              <AlertDescription>
                <p>
                  {startedRun.what === 'pull' ? 'Nothing is written to live.' : 'In about a minute the row shows Approve in GitHub: a reviewer approves the live write there. Nothing changes for shoppers before that.'}{' '}
                  <ExtLink href={startedRun.url}>Open the run</ExtLink>
                </p>
              </AlertDescription>
            </Alert>
          )}
          <Problem text={lib.error} />
          {data?.problems.length ? (
            <Alert variant="needs">
              <TriangleAlertIcon aria-hidden />
              <AlertTitle>Some records could not be read</AlertTitle>
              <AlertDescription>
                <ul className="list-disc space-y-1 pl-4">
                  {data.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
          {data && !data.liveCopiedAt && (
            <Alert>
              <InfoIcon aria-hidden />
              <AlertTitle>Live has not been copied into staging yet</AlertTitle>
              <AlertDescription>Until it is, the library lists only pages made in the Studio. The first build copies it; an admin can also use Bring live into staging.</AlertDescription>
            </Alert>
          )}
        </div>
      )}

      {!data && !lib.error && <Loading />}

      {all.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="relative w-full max-w-md">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#5b6283]" aria-hidden />
            <Input
              type="search"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setFind('')}
              aria-label="Find a page"
              placeholder="Find a page by name, market or URL"
              className="border-input bg-white pl-9 text-sidebar placeholder:text-[#5b6283]"
            />
          </div>
          {words.length > 0 && (
            <p className="text-sm" role="status">
              {rows.length} of {all.length} pages
            </p>
          )}
        </div>
      )}

      {words.length > 0 && !rows.length && (
        <div className="grid place-items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center">
          <p className="font-medium">No page matches “{find.trim()}”</p>
          <Button variant="outline" onClick={() => setFind('')}>
            Clear the search
          </Button>
        </div>
      )}

      {markets.map((m) => {
        const inMarket = rows.filter((r) => r.market === m);
        const id = `m-${m.replace(/\W+/g, '-')}`;
        return (
          <section key={m} aria-labelledby={id} className="space-y-3">
            <div className="flex items-center gap-2">
              <h2 id={id} className="text-xl font-semibold">
                {m}
              </h2>
              <span className="text-[0.8125rem] text-muted-foreground tabular-nums">
                {inMarket.length} {inMarket.length === 1 ? 'page' : 'pages'}
              </span>
            </div>
            <div className="@container overflow-hidden rounded-xl border bg-card px-1.5">
              <Table className="table-fixed">
                {/* The short columns get fixed widths that fit their header and content; page and URL share the rest. */}
                <TableHeader className="@max-4xl:hidden">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-[24%] pl-3">Angle / page</TableHead>
                    <TableHead>URL</TableHead>
                    <TableHead className="w-40">Status</TableHead>
                    <TableHead className="w-24">Ads running</TableHead>
                    <TableHead className="w-36">Checkout</TableHead>
                    {admin && (
                      <TableHead className="w-42 pr-3 @5xl:w-56">
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {inMarket.map((r) => (
                    <PageRow key={r.template} row={r} admin={admin} onAction={setAction} />
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>
        );
      })}

      {data && !all.length && (
        <div className="grid place-items-center gap-4 rounded-xl border border-dashed px-6 py-14 text-center">
          <div className="space-y-1">
            <p className="font-medium">No pages yet for {store.name}</p>
            <p className="text-sm text-muted-foreground">Pick a skeleton, a market and an angle, and Claude builds the first one in staging.</p>
          </div>
          <Button variant="make" asChild>
            <Link href="/new">
              <PlusIcon aria-hidden />
              New PDP
            </Link>
          </Button>
        </div>
      )}

      {action && (
        <ActionDialog
          action={action}
          store={store}
          onClose={() => setAction(null)}
          onStarted={(run) => {
            setAction(null);
            setStartedRun(run);
            lib.reload();
          }}
        />
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="space-y-3" role="status" aria-label="Loading the library">
      <Skeleton className="h-5 w-40" />
      <div className="space-y-4 rounded-xl border bg-card p-5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid grid-cols-[2fr_1fr_2fr] gap-6">
            <Skeleton className="h-4" />
            <Skeleton className="h-4" />
            <Skeleton className="h-4" />
          </div>
        ))}
      </div>
    </div>
  );
}

// The mock's checkout marks: a filled dot only when the test passed.
const CHECKOUT = {
  pass: { mark: '●', word: 'Firing', tone: 'text-live' },
  fail: { mark: '○', word: 'Broken', tone: 'text-destructive' },
  unconfirmed: { mark: '○', word: 'Unconfirmed', tone: 'text-warn' },
  none: { mark: '○', word: 'Not tested', tone: 'text-muted-foreground' },
} as const;

// Under 56rem of table width the row stacks: one column, the header row hidden.
const cell = 'px-2 py-3.5 align-top whitespace-normal @max-4xl:px-3.5 @max-4xl:py-1';

function PageRow({ row: r, admin, onAction }: { row: Row; admin: boolean; onAction: (a: Action) => void }) {
  const url = r.live ?? r.onLiveTheme ?? r.preview;
  const where = r.live ? 'Live page' : r.onLiveTheme ? 'Live theme preview' : 'Staging preview';
  // The page column already names the template, so the link shows where it opens and the path without ?view=.
  const path = url?.replace(/^https:\/\/[^/]+/, '').replace(/\?.*$/, '');
  const c = CHECKOUT[r.checkout ?? 'none'];
  const type = r.kind === 'product' ? 'PDP' : 'Page';
  const actions = admin && (r.status === 'ready' || ((r.status === 'on-live-theme' || r.status === 'live') && r.pushId));
  return (
    <TableRow className="hover:bg-transparent @max-4xl:grid @max-4xl:py-3">
      <TableCell className={cn(cell, 'pl-3')}>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {/* A theme page is named after its template ("membership cancellation"): capitalised, as Shopify lists pages. */}
            <span className="font-heading text-[1.0625rem] leading-snug font-semibold">{r.source === 'theme' ? r.angle.charAt(0).toUpperCase() + r.angle.slice(1) : r.angle}</span>
            <Chip tone="plain" className="px-2 py-px text-[0.6875rem]">
              {type}
            </Chip>
          </div>
          {(r.by || r.at) && (
            <p className="text-xs text-muted-foreground">
              {r.by}
              {r.by && r.at && ' · '}
              <When iso={r.at} />
            </p>
          )}
          {/* The template as Shopify's theme editor and code editor name it. */}
          <Path className="block text-xs">{`${r.kind}.${r.suffix}`}</Path>
          {r.problems.map((p) => (
            <p key={p} className="text-xs text-warn">
              {p}
            </p>
          ))}
          {r.report && <Report text={r.report} />}
        </div>
      </TableCell>
      <TableCell className={cell}>
        {url ? (
          <div className="space-y-1">
            <span className="flex items-center gap-0.5">
              <ExtLink href={url} className="text-sm font-medium">
                {where}
              </ExtLink>
              <CopyButton text={url} label={`Copy the ${where.toLowerCase()} link`} />
            </span>
            <Path className="block truncate text-xs">{path}</Path>
          </div>
        ) : (
          <span className="text-sm text-muted-foreground">No URL yet</span>
        )}
      </TableCell>
      <TableCell className={cell}>
        <Stage row={r} />
      </TableCell>
      <TableCell className={cn(cell, '@max-4xl:hidden')}>
        <b className="text-[0.9375rem] opacity-40" title="Meta ads are not connected yet">
          –<span className="sr-only">not connected</span>
        </b>
      </TableCell>
      <TableCell className={cell}>
        <div className="space-y-0.5">
          <p className={cn('text-xs font-bold whitespace-nowrap', c.tone)} title={r.checkoutWhy || undefined}>
            <span aria-hidden>{c.mark} </span>
            {c.word}
          </p>
          {/* Only a test result gets a second line; "when" is said once, under the sync bar. */}
          {r.checkout && (
            <p className="line-clamp-2 text-[0.8125rem] text-muted-foreground" title={r.checkoutWhy || undefined}>
              {r.checkout === 'pass' ? 'Add to cart reached checkout' : r.checkoutWhy}
            </p>
          )}
        </div>
      </TableCell>
      {admin && (
        <TableCell className={cn(cell, 'pr-3', !actions && '@max-4xl:hidden')}>
          <div className="flex flex-wrap justify-end gap-2 @max-4xl:justify-start @max-4xl:pt-2">
            {r.status === 'ready' && (
              <Button size="sm" variant="make" onClick={() => onAction({ kind: 'publish', row: r })}>
                <UploadIcon aria-hidden />
                Publish
              </Button>
            )}
            {r.status === 'on-live-theme' && r.pushId && (
              <Button size="sm" onClick={() => onAction({ kind: 'turn-on', row: r })}>
                <PowerIcon aria-hidden />
                Turn on
              </Button>
            )}
            {(r.status === 'on-live-theme' || r.status === 'live') && r.pushId && (
              <Button size="sm" variant="outline" onClick={() => onAction({ kind: 'undo', row: r })}>
                <Undo2Icon aria-hidden />
                Undo
              </Button>
            )}
          </div>
        </TableCell>
      )}
    </TableRow>
  );
}

export function Report({ text }: { text: string }) {
  return (
    <Collapsible className="pt-1">
      <CollapsibleTrigger className="text-xs font-semibold text-muted-foreground underline underline-offset-4 hover:text-foreground data-[state=open]:text-foreground">What Claude did</CollapsibleTrigger>
      <CollapsibleContent>
        <p className="mt-2 max-h-96 overflow-auto rounded-lg border bg-muted/40 p-3 text-[0.8125rem] leading-relaxed whitespace-pre-wrap">{text}</p>
      </CollapsibleContent>
    </Collapsible>
  );
}

const COPY = {
  publish: { title: 'Publish to the live theme?', button: 'Publish' },
  'turn-on': { title: 'Turn the page on?', button: 'Turn on' },
  undo: { title: 'Undo this page on live?', button: 'Undo' },
  pull: { title: 'Bring live into staging?', button: 'Bring live into staging' },
} as const;

function ActionDialog({ action, store, onClose, onStarted }: { action: Action; store: StoreSummary; onClose: () => void; onStarted: (run: RunInfo | null) => void }) {
  const row = action.kind === 'pull' ? null : action.row;
  const [handle, setHandle] = useState(row?.handle ?? '');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const what = row?.kind === 'page' ? 'page' : 'product';
  const send = async (): Promise<void> => {
    setSending(true);
    setError(null);
    try {
      const body = action.kind === 'publish' ? { template: action.row.template } : action.kind === 'turn-on' ? { pushId: action.row.pushId, handle } : action.kind === 'undo' ? { pushId: action.row.pushId } : {};
      const r = await api<Started>(`/stores/${store.key}/${action.kind}`, { body });
      onStarted(r.run);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSending(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <DialogHeader>
            <DialogTitle>{COPY[action.kind].title}</DialogTitle>
            <DialogDescription>
              {action.kind === 'publish' && `pdp-sync copies this page and the new files it uses to the live theme (${store.liveThemeName}). Shoppers see nothing yet: turning it on is the next step. A reviewer approves the live write in GitHub first.`}
              {action.kind === 'turn-on' && `Points the ${what} at this page and makes it visible, then tests add to cart → checkout. A reviewer approves it in GitHub first.`}
              {action.kind === 'undo' && `Takes this page's files off the live theme and puts the ${what} back as it was before. A reviewer approves it in GitHub first.`}
              {action.kind === 'pull' && `Copies the live theme (${store.liveThemeName}) into the staging theme, so new pages start from what shoppers see. Pages that are only in staging stay. Nothing is written to live.`}
            </DialogDescription>
          </DialogHeader>
          {row && <Path className="rounded-md bg-muted px-2.5 py-1.5 text-xs">{row.template}</Path>}
          {action.kind === 'turn-on' &&
            (what === 'product' ? (
              <div className="grid gap-2">
                <Label htmlFor="handle">Product</Label>
                <Select value={handle} onValueChange={setHandle}>
                  <SelectTrigger id="handle" className="w-full">
                    <SelectValue placeholder="Pick a product" />
                  </SelectTrigger>
                  <SelectContent>
                    {store.products.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="grid gap-2">
                <Label htmlFor="handle">Page handle</Label>
                <Input id="handle" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="knee-pain-stairs" required pattern="[a-z0-9][a-z0-9\-]*" className="font-mono" />
                <p className="text-xs text-muted-foreground">The page must already exist in Shopify admin (Online Store › Pages). Create it hidden first.</p>
              </div>
            ))}
          <Problem text={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant={action.kind === 'publish' ? 'make' : 'default'} disabled={sending || (action.kind === 'turn-on' && !handle.trim())}>
              {sending ? 'Starting…' : COPY[action.kind].button}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
