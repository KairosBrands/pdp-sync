// Admin pages: stores, skeletons, team. Read-only for now: each says where the setting lives until it is editable here.
import { useState } from 'react';
import type { Me, Member, SkeletonInfo, StoreSummary } from '../shared/types.ts';
import { useLoad } from './api.ts';
import { Problem, SkeletonPreview, sectionCount, StorePick, Thumb } from './ui.tsx';

/** A button for a feature that is not built yet: shown, so the page keeps Kyle's layout, but it does nothing. */
const Soon = ({ label, why }: { label: string; why: string }) => (
  <button type="button" className="btn acc" disabled title={why}>
    {label}
  </button>
);

export function StoresPage({ me }: { me: Me }) {
  return (
    <>
      <div className="top">
        <div>
          <h1>Stores</h1>
          <p className="sub">Each store Claude can build for. pdp-sync keeps one staging theme per store in step with live; keys are never shown or typed here.</p>
        </div>
        <Soon label="Add store" why="Not connected yet" />
      </div>
      <p className="note">Adding a store here is not connected yet: a store is a file in pdp-sync's stores/ folder plus its staging theme repo.</p>
      <div className="card" style={{ padding: '4px 14px' }}>
        <table className="stack">
          <thead>
            <tr>
              <th>Store</th>
              <th>Domain</th>
              <th>Checkout</th>
              <th>Bundles</th>
              <th>Mode</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {me.stores.map((s) => (
              <tr key={s.key}>
                <td>
                  <b>{s.name}</b>
                  <div className="note">{s.brand}</div>
                </td>
                <td>{s.domain}</td>
                <td>{s.checkout}</td>
                <td>{s.bundles}</td>
                <td>
                  Staging theme, published by pdp-sync
                  <div className="note">
                    Staging {s.stagingThemeId} ({s.stagingRepo}) · live {s.liveThemeName}
                  </div>
                </td>
                <td>
                  <span className="chip live" style={{ whiteSpace: 'nowrap' }}>
                    In pdp-sync
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function SkeletonsPage({ stores, store, onStore }: { stores: StoreSummary[]; store: StoreSummary; onStore: (key: string) => void }) {
  const skeletons = useLoad<SkeletonInfo[]>(`/stores/${store.key}/skeletons`);
  const [preview, setPreview] = useState<SkeletonInfo | null>(null);
  return (
    <>
      <div className="top">
        <div>
          <h1>Skeletons</h1>
          <p className="sub">The page structures strategists build on: templates in the store's staging theme.</p>
        </div>
        {stores.length > 1 && <StorePick stores={stores} value={store.key} onChange={onStore} />}
      </div>
      <Problem text={skeletons.error} />
      {!skeletons.data && !skeletons.error && <p className="note">Reading the skeletons from staging…</p>}
      <div className="grid">
        {skeletons.data?.map((s) => (
          <div key={s.id} className="tile">
            <Thumb />
            <h3>{s.name}</h3>
            <small>
              {s.for} · {sectionCount(s)}
            </small>
            <button type="button" className="pvb" onClick={() => setPreview(s)}>
              Preview
            </button>
          </div>
        ))}
        <div className="tile drop" aria-disabled="true" style={{ display: 'grid', placeItems: 'center' }}>
          + Upload skeleton
          <small>Not connected yet: skeletons are listed in stores/{store.key}.json (studio.skeletons)</small>
        </div>
      </div>
      {preview && <SkeletonPreview skeleton={preview} onClose={() => setPreview(null)} />}
    </>
  );
}

export function TeamPage({ me }: { me: Me }) {
  const team = useLoad<Member[]>('/team');
  return (
    <>
      <div className="top">
        <div>
          <h1>Team</h1>
          <p className="sub">Who can use the Studio and which stores they see. Admins see every store.</p>
        </div>
        <Soon label="Invite by email" why="Not connected yet" />
      </div>
      <p className="note">Editing the team here is not connected yet: it is the TEAM secret of the Studio's Worker, and sign-in is the company Google account.</p>
      <Problem text={team.error} />
      <div className="card" style={{ padding: '4px 14px' }}>
        <table className="stack">
          <thead>
            <tr>
              <th>Person</th>
              <th>Role</th>
              <th>Stores</th>
            </tr>
          </thead>
          <tbody>
            {team.data?.map((t) => (
              <tr key={t.email}>
                <td>
                  <b>{t.name}</b>
                  <div className="note">{t.email}</div>
                </td>
                <td>{t.role === 'admin' ? 'Admin' : 'Strategist'}</td>
                <td>
                  {me.stores.map((s) => (
                    <label key={s.key} style={{ display: 'inline-flex', gap: 6, margin: '0 12px 0 0', fontWeight: 500 }}>
                      <input type="checkbox" style={{ width: 'auto' }} checked={t.role === 'admin' || t.stores.includes(s.key)} disabled readOnly />
                      {s.name}
                    </label>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
