// Admin pages: stores, skeletons, team. Read-only for now: each says where the setting lives until it is editable here.
import { useState } from 'react';
import { CheckIcon, MailPlusIcon, PlusIcon, UploadIcon } from 'lucide-react';
import type { Me, Member, SkeletonInfo, StoreSummary } from '../shared/types.ts';
import { useLoad } from './api.ts';
import { Chip, PageHeader, Path, Problem, SkeletonPreview, SkeletonSummary, Soon } from './ui.tsx';
import { Button } from '@/components/ui/button';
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
        <Table className="min-w-[48rem] [&_td]:min-w-32">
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
  return (
    <div className="space-y-8">
      <PageHeader title="Skeletons" description={`The page structures strategists build on: templates in ${store.name}'s staging theme.`}>
        <Soon label="Upload skeleton" why={`Not connected yet: skeletons are listed in stores/${store.key}.json (studio.skeletons)`} icon={<UploadIcon aria-hidden />} />
      </PageHeader>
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
    </div>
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
