// Admin pages: stores, skeletons, team. Stores and team are read-only for now: each says where the setting lives until it
// is editable here. Skeletons can be uploaded: from a live page's link or a template file, saved in staging by pdp-sync.yml.
import { useCallback, useEffect, useState } from 'react';
import { CheckIcon, CircleCheckIcon, Loader2Icon, MailPlusIcon, PlusIcon, UploadIcon } from 'lucide-react';
import type { Kind, Me, Member, RunDetail, RunInfo, SkeletonInfo, SkeletonInput, Started, StoreSummary } from '../shared/types.ts';
import { api, running, useLoad } from './api.ts';
import { Chip, ExtLink, PageHeader, Path, Problem, SkeletonPreview, SkeletonSummary, Soon } from './ui.tsx';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const head = 'h-10 first:pl-3 last:pr-3';
const cell = 'px-2 py-3 align-top whitespace-normal first:pl-3 last:pr-3';

export function StoresPage({ me }: { me: Me }) {
  return (
    <div className="space-y-8">
      <PageHeader
        title="Stores"
        description="Each store Claude can build for. pdp-sync keeps one staging theme per store in step with live. Adding a store here is not connected yet: a store is a file in pdp-sync's stores/ folder plus its staging theme repo."
      >
        <Soon label="Add store" why="Not connected yet" icon={<PlusIcon aria-hidden />} />
      </PageHeader>
      <div className="overflow-hidden rounded-xl border bg-card px-1.5">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={head}>Store</TableHead>
              <TableHead className={head}>Checkout</TableHead>
              <TableHead className={head}>Bundles</TableHead>
              <TableHead className={head}>Themes</TableHead>
              <TableHead className={head}>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {me.stores.map((s) => (
              <TableRow key={s.key} className="hover:bg-transparent">
                <TableCell className={cell}>
                  <p className="font-semibold">{s.name}</p>
                  <p className="text-xs text-muted-foreground">{s.domain}</p>
                </TableCell>
                <TableCell className={cell}>{s.checkout}</TableCell>
                <TableCell className={cell}>{s.bundles}</TableCell>
                <TableCell className={cell}>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                    <dt className="text-muted-foreground">Staging</dt>
                    <dd>
                      <Path className="text-xs">{s.stagingThemeId}</Path> <span className="text-muted-foreground">from</span> <Path className="text-xs">{s.stagingRepo}</Path>
                    </dd>
                    <dt className="text-muted-foreground">Live</dt>
                    <dd>{s.liveThemeName}</dd>
                  </dl>
                </TableCell>
                <TableCell className={cell}>
                  <Chip tone="live">In pdp-sync</Chip>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export function SkeletonsPage({ store }: { store: StoreSummary }) {
  const skeletons = useLoad<SkeletonInfo[]>(`/stores/${store.key}/skeletons`);
  const [preview, setPreview] = useState<SkeletonInfo | null>(null);
  const [uploading, setUploading] = useState(false);
  // done: the run ended (or there is no run to follow), so another upload may start.
  const [added, setAdded] = useState<{ name: string; run: RunInfo | null; done: boolean } | null>(null);
  const reload = skeletons.reload;
  const finished = useCallback(() => {
    setAdded((a) => (a && !a.done ? { ...a, done: true } : a));
    reload();
  }, [reload]);
  return (
    <div className="space-y-8">
      <PageHeader title="Skeletons" description={`The page structures strategists build on: templates in ${store.name}'s staging theme. Upload one from a live page's link or a template file.`}>
        <Button type="button" variant="outline" onClick={() => setUploading(true)} disabled={!!added && !added.done}>
          <UploadIcon aria-hidden />
          Upload skeleton
        </Button>
      </PageHeader>
      {added && <UploadProgress key={added.run?.id ?? added.name} name={added.name} run={added.run} onDone={finished} />}
      <Problem text={skeletons.error} />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-3">
        {!skeletons.data && !skeletons.error && (
          <>
            <Skeleton className="h-64 rounded-xl" />
            <Skeleton className="h-64 rounded-xl" />
          </>
        )}
        {skeletons.data?.map((s) => (
          <div key={s.id} className="flex min-w-0 flex-col gap-1 rounded-[12px] border-2 bg-card p-3.5">
            <SkeletonSummary skeleton={s} />
            <Button type="button" variant="link" size="sm" className="h-8 self-start px-0 text-sm text-make" onClick={() => setPreview(s)}>
              Preview
            </Button>
          </div>
        ))}
      </div>
      {preview && <SkeletonPreview skeleton={preview} onClose={() => setPreview(null)} />}
      {uploading && (
        <UploadDialog
          store={store}
          onClose={() => setUploading(false)}
          onStarted={(name, run) => {
            setUploading(false);
            setAdded({ name, run, done: !run });
          }}
        />
      )}
    </div>
  );
}

/** The upload's run, until it has added the skeleton (then the list reloads) or been refused. */
function UploadProgress({ name, run, onDone }: { name: string; run: RunInfo | null; onDone: () => void }) {
  const [poll, setPoll] = useState(5_000);
  const r = useLoad<RunDetail>(run ? `/runs/${run.id}` : null, poll).data ?? run;
  const ended = !!r && !running(r);
  useEffect(() => {
    if (!ended) return;
    setPoll(0);
    onDone();
  }, [ended, onDone]);
  if (!r)
    return (
      <Alert>
        <AlertTitle>Adding “{name}”.</AlertTitle>
        <AlertDescription>Refresh this page in a minute to see it.</AlertDescription>
      </Alert>
    );
  if (r.state === 'succeeded')
    return (
      <Alert>
        <CircleCheckIcon aria-hidden />
        <AlertTitle>“{name}” is added.</AlertTitle>
        <AlertDescription>It is in the list below, and in New PDP for everyone on the team.</AlertDescription>
      </Alert>
    );
  if (ended)
    return (
      <Alert variant="destructive">
        <AlertTitle>“{name}” was not added.</AlertTitle>
        <AlertDescription>
          <p>
            The check refused it or the run stopped. <ExtLink href={r.url}>Open the run</ExtLink> and read the line that starts with REFUSED.
          </p>
        </AlertDescription>
      </Alert>
    );
  return (
    <Alert>
      <Loader2Icon className="animate-spin" aria-hidden />
      <AlertTitle>Adding “{name}” to staging…</AlertTitle>
      <AlertDescription>
        <p>
          About a minute. Nothing changes on live. <ExtLink href={r.url}>Open the run</ExtLink>
        </p>
      </AlertDescription>
    </Alert>
  );
}

const MAX_FILE = 2_000_000;

function UploadDialog({ store, onClose, onStarted }: { store: StoreSummary; onClose: () => void; onStarted: (name: string, run: RunInfo | null) => void }) {
  const [from, setFrom] = useState<'url' | 'file'>('url');
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<Kind>('page');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const pick = (f: File | null): void => {
    setFile(f);
    setError(f && f.size > MAX_FILE ? 'That file is over 2 MB: it is not a template.' : null);
    // A theme's file names say it: product.<name>.json or page.<name>.json.
    if (f?.name.startsWith('product')) setKind('product');
    else if (f?.name.startsWith('page')) setKind('page');
  };
  const send = async (): Promise<void> => {
    setSending(true);
    setError(null);
    try {
      // A theme names its templates product.<name>.json or page.<name>.json: uploaded as the wrong kind, builds would get the wrong page type (a PDP with no buy box).
      const named = from === 'file' ? /^(product|page)\./.exec(file?.name ?? '')?.[1] : undefined;
      if (named && named !== kind) throw new Error(`The file name says it is a ${named === 'product' ? 'product page' : 'page'} template: pick ${named === 'product' ? 'Product page' : 'Page'}.`);
      const body: SkeletonInput = from === 'url' ? { name, for: purpose, url } : { name, for: purpose, kind, file: (await file?.text()) ?? '' };
      const r = await api<Started>(`/stores/${store.key}/skeletons`, { body });
      onStarted(name.trim(), r.run);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSending(false);
    }
  };
  const ready = name.trim() && purpose.trim() && (from === 'url' ? url.trim() : file && file.size <= MAX_FILE);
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
            <DialogTitle>Upload skeleton</DialogTitle>
            <DialogDescription>A page structure the team can build on. It is saved in the staging theme; nothing changes on live.</DialogDescription>
          </DialogHeader>
          <RadioGroup value={from} onValueChange={(v) => setFrom(v === 'file' ? 'file' : 'url')} aria-label="Upload from" className="grid grid-cols-2 gap-2">
            {(
              [
                ['url', 'Live page link'],
                ['file', 'Template file'],
              ] as const
            ).map(([v, label]) => (
              <Label key={v} className="flex cursor-pointer items-center gap-2.5 rounded-lg border-2 px-3 py-2.5 has-data-[state=checked]:border-ring">
                <RadioGroupItem value={v} />
                {label}
              </Label>
            ))}
          </RadioGroup>
          <div className="grid gap-2">
            <Label htmlFor="sk-name">Name</Label>
            <Input id="sk-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Story advertorial" required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="sk-for">What it is for</Label>
            <Input id="sk-for" value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={200} placeholder="Story / listicle page before the PDP" required />
          </div>
          {from === 'url' ? (
            <div className="grid gap-2">
              <Label htmlFor="sk-url">Page link</Label>
              <Input id="sk-url" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={`https://${store.domain}/pages/…`} required />
              <p className="text-xs text-muted-foreground">A product page or page of {store.domain} that shoppers can open now. The skeleton uses that page's template.</p>
            </div>
          ) : (
            <>
              <div className="grid gap-2">
                <Label htmlFor="sk-file">Template file</Label>
                <Input id="sk-file" type="file" accept=".json,application/json" onChange={(e) => pick(e.target.files?.[0] ?? null)} required />
                <p className="text-xs text-muted-foreground">A .json file from a theme's templates folder. Every section it uses must already be in this theme.</p>
              </div>
              <RadioGroup value={kind} onValueChange={(v) => setKind(v === 'product' ? 'product' : 'page')} aria-label="Template for" className="flex flex-wrap gap-x-5 gap-y-2">
                {(
                  [
                    ['product', 'Product page'],
                    ['page', 'Page'],
                  ] as const
                ).map(([v, label]) => (
                  <Label key={v} className="flex cursor-pointer items-center gap-2 font-normal">
                    <RadioGroupItem value={v} />
                    {label}
                  </Label>
                ))}
              </RadioGroup>
            </>
          )}
          <Problem text={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="make" disabled={sending || !ready}>
              {sending ? 'Checking…' : 'Upload'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TeamPage({ me }: { me: Me }) {
  const team = useLoad<Member[]>('/team');
  return (
    <div className="space-y-8">
      <PageHeader
        title="Team"
        description="Who can use the Studio and which stores they see. Admins see every store. Editing the team here is not connected yet: it is the TEAM setting on Vercel, and sign-in is the company Google account."
      >
        <Soon label="Invite by email" why="Not connected yet" icon={<MailPlusIcon aria-hidden />} />
      </PageHeader>
      <Problem text={team.error} />
      <div className="overflow-hidden rounded-xl border bg-card px-1.5">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={head}>Person</TableHead>
              <TableHead className={head}>Role</TableHead>
              <TableHead className={head}>Stores</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!team.data && !team.error && (
              <TableRow>
                <TableCell colSpan={3} className={cell}>
                  <Skeleton className="h-4 w-1/2" />
                </TableCell>
              </TableRow>
            )}
            {team.data?.map((t) => (
              <TableRow key={t.email} className="hover:bg-transparent">
                <TableCell className={cell}>
                  <p className="font-semibold">{t.name}</p>
                  <p className="text-xs text-muted-foreground">{t.email}</p>
                </TableCell>
                <TableCell className={cell}>
                  {t.role === 'admin' ? 'Admin' : 'Strategist'}
                </TableCell>
                <TableCell className={cell}>
                  <ul className="flex flex-wrap gap-x-4 gap-y-1">
                    {me.stores.map((s) => {
                      const has = t.role === 'admin' || t.stores.includes(s.key);
                      return (
                        <li key={s.key} className={has ? 'flex items-center gap-1.5' : 'flex items-center gap-1.5 text-muted-foreground line-through'}>
                          {has && <CheckIcon className="size-3.5 text-live" aria-hidden />}
                          {s.name}
                          <span className="sr-only">{has ? ' (can see)' : ' (cannot see)'}</span>
                        </li>
                      );
                    })}
                  </ul>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
