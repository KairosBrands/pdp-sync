// The shell: who is signed in (Cloudflare Access), the sidebar, and which page the address names (#/library, ...).
import { useEffect, useState } from 'react';
import type { Me } from '../shared/types.ts';
import { useLoad } from './api.ts';
import { SkeletonsPage, StoresPage, TeamPage } from './Admin.tsx';
import { LibraryPage } from './Library.tsx';
import { NewPdp, RunPage } from './NewPdp.tsx';

const PAGES = [
  ['library', 'PDP library'],
  ['new', 'New PDP'],
] as const;
const ADMIN = [
  ['stores', 'Stores'],
  ['skeletons', 'Skeletons'],
  ['team', 'Team'],
] as const;

function useHash(): string {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = (): void => setHash(location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export function App() {
  const me = useLoad<Me>('/me');
  const hash = useHash();
  const [storeKey, setStoreKey] = useState(() => localStorage.getItem('pdp-studio-store') ?? '');
  const pick = (key: string): void => {
    localStorage.setItem('pdp-studio-store', key);
    setStoreKey(key);
  };
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [hash]);

  if (!me.data)
    return (
      <div className="login">
        <div className="card">
          <h1>PDP Studio</h1>
          {me.error ? (
            <>
              <p className="err" role="alert">
                {me.error}
              </p>
              <a className="btn" style={{ width: '100%', marginTop: 16 }} href="/cdn-cgi/access/logout">
                Sign in with another account
              </a>
            </>
          ) : (
            <p className="sub">Signing you in…</p>
          )}
          <p className="note" style={{ marginTop: 14 }}>
            Company Google accounts only.
          </p>
        </div>
      </div>
    );

  const m = me.data;
  const store = m.stores.find((s) => s.key === storeKey) ?? m.stores[0];
  const [, page = 'library', arg] = /^#\/([a-z]+)(?:\/(\d+))?/.exec(hash) ?? [];
  const admin = m.role === 'admin';
  const items = admin ? [...PAGES, ...ADMIN] : PAGES;
  const current = items.some(([k]) => k === page) || (page === 'run' && arg) ? page : 'library';

  let view;
  if (!store) view = <div className="card">No store is shared with you yet. Ask Kyle for access.</div>;
  else if (current === 'new') view = <NewPdp key={store.key} stores={m.stores} store={store} onStore={pick} />;
  else if (current === 'run') view = <RunPage key={arg} id={Number(arg)} />;
  else if (current === 'stores') view = <StoresPage me={m} />;
  else if (current === 'skeletons') view = <SkeletonsPage stores={m.stores} store={store} onStore={pick} />;
  else if (current === 'team') view = <TeamPage me={m} />;
  else view = <LibraryPage me={m} store={store} onStore={pick} />;

  return (
    <div className="app">
      <aside>
        <div className="logo">PDP Studio</div>
        <nav aria-label="Studio" style={{ display: 'contents' }}>
          {items.map(([k, t]) => (
            <a key={k} href={`#/${k}`} className={current === k || (k === 'new' && current === 'run') ? 'on' : ''} aria-current={current === k ? 'page' : undefined}>
              {t}
            </a>
          ))}
        </nav>
        <div className="who">
          {m.name} · {admin ? 'Admin' : 'Strategist'}
          <br />
          <a href="/cdn-cgi/access/logout" className="out">
            Sign out
          </a>
        </div>
      </aside>
      <main>{view}</main>
    </div>
  );
}
