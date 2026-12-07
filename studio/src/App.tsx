'use client';
// The shell: who is signed in, the sidebar, and the store being worked on. Pages read the last two from useStudio().
import { createContext, use, useState, type ComponentType, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutListIcon, LayoutTemplateIcon, Loader2Icon, LogOutIcon, PlusIcon, SettingsIcon, ShieldCheckIcon, StoreIcon, UserIcon, UsersIcon } from 'lucide-react';
import type { Me, StoreSummary } from '../shared/types.ts';
import { signOutAction } from './app/actions.ts';
import { useLoad } from './api.ts';
import { Problem } from './ui.tsx';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';

type Item = readonly [href: string, title: string, icon: ComponentType<{ 'aria-hidden'?: boolean }>];
const PAGES: readonly Item[] = [
  ['/', 'PDP library', LayoutListIcon],
  ['/new', 'New PDP', PlusIcon],
];
const ADMIN: readonly Item[] = [
  ['/stores', 'Stores', StoreIcon],
  ['/skeletons', 'Skeletons', LayoutTemplateIcon],
  ['/team', 'Team', UsersIcon],
];
const STORE_KEY = 'pdp-studio-store';
// The page background, per person: kept in their browser (src/app/layout.tsx reads it before the first paint).
const PAGE_KEY = 'pdp-studio-page';
export type Page = 'white' | 'navy';

type Studio = { me: Me; store: StoreSummary; page: Page; setPage: (p: Page) => void };
const StudioContext = createContext<Studio | null>(null);

/** The signed-in person, the store they are working on and their page background. Only inside the shell. */
export function useStudio(): Studio {
  const s = use(StudioContext);
  if (!s) throw new Error('useStudio is only for pages inside the Studio shell');
  return s;
}

/** A page only admins see; the API refuses members anyway. */
export function AdminOnly({ children }: { children: ReactNode }) {
  return useStudio().me.role === 'admin' ? children : (
    <>
      <title>PDP Studio</title>
      <Problem text="Only an admin can see this page." />
    </>
  );
}

const SignOut = ({ children, className }: { children: ReactNode; className?: string }) => (
  <form action={signOutAction} className={className}>
    {children}
  </form>
);

export function Shell({ children }: { children: ReactNode }) {
  const me = useLoad<Me>('/me');
  const path = usePathname();
  const [storeKey, setStoreKey] = useState(() => (typeof window === 'undefined' ? '' : (localStorage.getItem(STORE_KEY) ?? '')));
  const pick = (key: string): void => {
    localStorage.setItem(STORE_KEY, key);
    setStoreKey(key);
  };
  const [page, setPage] = useState<Page>(() => (typeof document !== 'undefined' && document.documentElement.dataset.page === 'white' ? 'white' : 'navy'));
  const paint = (p: Page): void => {
    document.documentElement.dataset.page = p;
    try {
      localStorage.setItem(PAGE_KEY, p);
    } catch {
      // storage blocked: the choice lasts until the tab closes
    }
    setPage(p);
  };

  if (!me.data)
    return (
      <div className="grid min-h-svh place-items-center bg-sidebar p-4">
        <title>PDP Studio</title>
        <Card className="w-full max-w-[420px]">
          <CardHeader>
            <CardTitle>
              <h1 className="text-[1.75rem] leading-tight font-bold">PDP Studio</h1>
            </CardTitle>
            <CardDescription className="text-base">Company Google accounts only.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {me.error ? (
              <>
                <Problem text={me.error} />
                <SignOut>
                  <Button type="submit" className="w-full">
                    Sign in with another account
                  </Button>
                </SignOut>
              </>
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2Icon className="size-4 animate-spin" aria-hidden />
                Signing you in…
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    );

  const m = me.data;
  const store = m.stores.find((s) => s.key === storeKey) ?? m.stores[0];
  const admin = m.role === 'admin';
  const current = path.startsWith('/run/') ? '/new' : path;

  return (
    <TooltipProvider>
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarHeader className="gap-3 px-3.5 pt-5 pb-2 group-data-[collapsible=icon]:px-2">
            <span aria-hidden className="hidden size-8 place-items-center rounded-lg bg-sidebar-primary font-heading text-sm font-bold text-sidebar-primary-foreground group-data-[collapsible=icon]:grid">
              P
            </span>
            <div className="grid min-w-0 gap-0.5 px-2 group-data-[collapsible=icon]:hidden">
              <span className="font-heading text-xl leading-tight font-bold text-sidebar-accent-foreground">PDP Studio</span>
              {store && <span className="truncate text-xs">{store.domain}</span>}
            </div>
            {m.stores.length > 1 && store && <StorePick stores={m.stores} value={store.key} onChange={pick} />}
          </SidebarHeader>
          <SidebarContent>
            <Nav items={PAGES} current={current} />
            {admin && <Nav label="Admin" items={ADMIN} current={current} />}
          </SidebarContent>
          <SidebarFooter className="px-3.5 pb-5 group-data-[collapsible=icon]:px-2">
            <div className="space-y-1 border-t border-sidebar-border pt-3 text-sm group-data-[collapsible=icon]:hidden">
              <div className="flex items-center gap-2.5 px-2 py-1">
                <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-primary font-heading text-[0.8125rem] font-semibold text-sidebar-primary-foreground">
                  {m.name.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="truncate font-medium text-white">{m.name}</p>
                  <p className="flex items-center gap-1 truncate text-xs">
                    {admin ? <ShieldCheckIcon className="size-3" aria-hidden /> : <UserIcon className="size-3" aria-hidden />}
                    {admin ? 'Admin' : 'Strategist'}
                  </p>
                </div>
                <SettingsLink active={current === '/settings'} />
              </div>
              <SignOut>
                <button type="submit" className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 font-semibold text-[#ffb39b] hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none">
                  <LogOutIcon className="size-4" aria-hidden />
                  Sign out
                </button>
              </SignOut>
            </div>
            <SidebarMenuButton asChild isActive={current === '/settings'} tooltip="Settings" className="hidden size-8 justify-center p-0 group-data-[collapsible=icon]:flex">
              <Link href="/settings" aria-label="Settings">
                <SettingsIcon aria-hidden />
              </Link>
            </SidebarMenuButton>
            <SignOut className="hidden group-data-[collapsible=icon]:block">
              <SidebarMenuButton type="submit" tooltip="Sign out" aria-label="Sign out" className="size-8 justify-center p-0">
                <LogOutIcon aria-hidden />
              </SidebarMenuButton>
            </SignOut>
          </SidebarFooter>
          <SidebarRail />
        </Sidebar>
        <SidebarInset className={page === 'navy' ? 'navy-page' : undefined}>
          <header className="sticky top-0 z-10 flex h-14 items-center gap-2 bg-sidebar px-3 text-sidebar-foreground md:hidden">
            <SidebarTrigger className="size-10 text-white hover:bg-sidebar-accent hover:text-white" />
            <span className="font-heading text-lg font-bold text-white">PDP Studio</span>
          </header>
          <div className="w-full max-w-[1180px] px-4 pt-6 pb-16 sm:px-6 md:px-10 md:pt-8">
            {store ? <StudioContext value={{ me: m, store, page, setPage: paint }}>{children}</StudioContext> : (
              <>
                <title>PDP Studio</title>
                <Problem text="No store is shared with you yet. Ask Kyle for access." />
              </>
            )}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

function Nav({ label, items, current }: { label?: string; items: readonly Item[]; current: string }) {
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarGroup className="px-3.5 group-data-[collapsible=icon]:px-2">
      {label && <SidebarGroupLabel className="text-sidebar-foreground/70">{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map(([href, title, Icon]) => (
            <SidebarMenuItem key={href}>
              <SidebarMenuButton asChild isActive={current === href} tooltip={title} className="h-11 rounded-lg px-3 text-[0.9375rem] font-medium">
                <Link href={href} aria-current={current === href ? 'page' : undefined} onClick={() => setOpenMobile(false)}>
                  <Icon aria-hidden />
                  <span>{title}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/** The way to Settings: a quiet gear beside the account name. */
function SettingsLink({ active }: { active: boolean }) {
  const { setOpenMobile } = useSidebar();
  return (
    <Link
      href="/settings"
      aria-label="Settings"
      title="Settings"
      aria-current={active ? 'page' : undefined}
      onClick={() => setOpenMobile(false)}
      className="grid size-8 shrink-0 place-items-center rounded-md text-sidebar-foreground/55 hover:bg-sidebar-accent hover:text-white focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none aria-[current=page]:text-white"
    >
      <SettingsIcon className="size-4" aria-hidden />
    </Link>
  );
}

function StorePick({ stores, value, onChange }: { stores: StoreSummary[]; value: string; onChange: (key: string) => void }) {
  return (
    <div className="group-data-[collapsible=icon]:hidden">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label="Store" className="w-full border-sidebar-border bg-sidebar-accent text-sidebar-accent-foreground">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {stores.map((s) => (
            <SelectItem key={s.key} value={s.key}>
              {s.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
