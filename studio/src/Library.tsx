// The PDP library: every page of the store, grouped by market, with where it stands and what an admin can do next.
import { useState } from 'react';
import type { Library, Me, Row, RunInfo, Started, StoreSummary } from '../shared/types.ts';
import { ago, api, running, useLoad } from './api.ts';
import { Modal, Problem, StorePick } from './ui.tsx';

const RUN_WORD: Record<RunInfo['what'], string> = { build: 'build', push: 'publish', publish: 'turn on', rollback: 'undo', pull: 'copy of live', status: 'status check' };

type Action = { kind: 'publish' | 'turn-on' | 'undo'; row: Row } | { kind: 'pull' };

export function LibraryPage({ me, store, onStore }: { me: Me; store: StoreSummary; onStore: (key: string) => void }) {
  const [poll, setPoll] = useState(0);
  const lib = useLoad<Library>(`/stores/${store.key}/library`, poll);
  const [action, setAction] = useState<Action | null>(null);
  const [startedRun, setStartedRun] = useState<RunInfo | null>(null);
  const data = lib.data;
  const busy = !!data && (running(data.pull) || data.rows.some((r) => running(r.run)));
  if (poll !== (busy ? 20_000 : 0)) setPoll(busy ? 20_000 : 0);

  const admin = me.role === 'admin';
  const rows = data?.rows ?? [];
  const markets = [...new Set(rows.map((r) => r.market))];
  const liveRows = rows.filter((r) => r.status === 'live');
  return (
    <>
      <div className="top">
        <div>
          <h1>PDP library</h1>
          <p className="sub">
            {data ? `${rows.length} pages across ${markets.length} markets. Check here before making a new one.` : 'Reading the staging theme…'}
          </p>
          <div className="syncbar">
            <span>
              ⟳ {data?.liveCopiedAt ? `Live copied into staging ${ago(data.liveCopiedAt)}` : 'Live not copied into staging yet'}
              {running(data?.pull ?? null) ? ' · copying again now' : ''}
            </span>
            <span title="Needs Meta ads connected: not built yet">
              <b className="adsn zero">—</b> ads running
            </span>
            <span>
              <b>
                {liveRows.filter((r) => r.checkout === 'pass').length}/{liveRows.length}
              </b>{' '}
              live pages firing to checkout
            </span>
            {admin && (
              <button type="button" className="btn" disabled={!data || running(data.pull)} onClick={() => setAction({ kind: 'pull' })}>
                Bring live into staging
              </button>
            )}
            <span className="note">
              Ads running needs Meta ads connected (not built yet). Checkout is the add to cart → checkout test pdp-sync runs when a page is turned on.
            </span>
          </div>
        </div>
        <div className="row">
          {me.stores.length > 1 && <StorePick stores={me.stores} value={store.key} onChange={onStore} />}
          <a className="btn acc" href="#/new">
            New PDP
          </a>
        </div>
      </div>

      {startedRun && (
        <div className="card" role="status" style={{ borderColor: 'var(--acc)' }}>
          <b>Started.</b> The {RUN_WORD[startedRun.what]} runs in GitHub
          {startedRun.what === 'pull' ? '' : '; a reviewer approves the live write there'}.{' '}
          <a href={startedRun.url} target="_blank" rel="noopener">
            Open the run
          </a>
        </div>
      )}
      <Problem text={lib.error} />
      {data?.problems.length ? (
        <div className="card">
          <b>Some records could not be read</b>
          {data.problems.map((p) => (
            <p key={p} className="note">
              {p}
            </p>
          ))}
        </div>
      ) : null}
      {data && !data.liveCopiedAt && (
        <div className="card">
          <b>Live has not been copied into staging yet.</b>
          <p className="note">
            Until it is, the library lists only pages made in the Studio. The first build copies it; an admin can also use “Bring live into staging”.
          </p>
        </div>
      )}

      {markets.map((m) => {
        const inMarket = rows.filter((r) => r.market === m);
        return (
          <section key={m} aria-labelledby={`m-${m}`}>
            <div className="mkt">
              <h2 id={`m-${m}`}>{m}</h2>
              <span className="note">
                {inMarket.length} {inMarket.length === 1 ? 'page' : 'pages'}
              </span>
            </div>
            <div className="card" style={{ padding: '4px 14px' }}>
              <table className="stack">
                <thead>
                  <tr>
                    <th>Angle / page</th>
                    <th>Type</th>
                    <th>URL</th>
                    <th>Status</th>
                    <th>Ads running</th>
                    <th>Checkout</th>
                    {admin && <th>Next</th>}
                  </tr>
                </thead>
                <tbody>
                  {inMarket.map((r) => (
                    <PageRow key={r.template} row={r} admin={admin} onAction={setAction} />
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      {data && !rows.length && <div className="card">No pages yet for this store. Make the first one with New PDP.</div>}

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
    </>
  );
}

function PageRow({ row: r, admin, onAction }: { row: Row; admin: boolean; onAction: (a: Action) => void }) {
  const url = r.live ?? r.onLiveTheme ?? r.preview;
  const where = r.live ? 'Live' : r.onLiveTheme ? 'On the live theme, not turned on' : r.preview ? 'Staging preview' : '';
  const checkout = r.checkout === 'pass' ? { k: 'ok', t: '● Firing' } : r.checkout === 'fail' ? { k: 'bad', t: '● Broken' } : r.checkout === 'unconfirmed' ? { k: 'none', t: '○ Unconfirmed' } : { k: 'none', t: '○ Not tested' };
  return (
    <tr>
      <td>
        {r.angle}
        <div className="note">
          {[r.by, ago(r.at)].filter(Boolean).join(' · ')}
          {r.source === 'theme' ? `${r.by || r.at ? ' · ' : ''}${r.suffix}` : ''}
        </div>
        {r.problems.map((p) => (
          <div key={p} className="warn">
            {p}
          </div>
        ))}
        {r.report && (
          <details>
            <summary>What Claude did</summary>
            <p className="report">{r.report}</p>
          </details>
        )}
      </td>
      <td>{r.kind === 'product' ? 'PDP' : 'Page'}</td>
      <td>
        {url ? (
          <a href={url} target="_blank" rel="noopener">
            {url.replace(/^https:\/\/[^/]+/, '').replace(/[?&]preview_theme_id=\d+/, '')}
          </a>
        ) : (
          <span className="note">No URL yet</span>
        )}
        {where && <div className="note">{where}</div>}
      </td>
      <td>
        <StatusChip row={r} />
      </td>
      <td className="ads">
        <b className="adsn zero" title="Meta ads not connected yet">
          —
        </b>
      </td>
      <td>
        <span className={`fire ${checkout.k}`} title={r.checkoutWhy}>
          {checkout.t}
        </span>
        <div className="note">{r.checkout ? r.checkoutWhy : r.status === 'live' ? 'no test on record' : 'tested when turned on'}</div>
      </td>
      {admin && (
        <td>
          {r.status === 'ready' && (
            <button type="button" className="btn acc sm" onClick={() => onAction({ kind: 'publish', row: r })}>
              Publish
            </button>
          )}
          {r.status === 'on-live-theme' && r.pushId && (
            <button type="button" className="btn sm" onClick={() => onAction({ kind: 'turn-on', row: r })}>
              Turn on
            </button>
          )}
          {(r.status === 'on-live-theme' || r.status === 'live') && r.pushId && (
            <button type="button" className="btn alt sm" onClick={() => onAction({ kind: 'undo', row: r })}>
              Undo
            </button>
          )}
        </td>
      )}
    </tr>
  );
}

function StatusChip({ row: r }: { row: Row }) {
  const run = r.run;
  const chip = (cls: string, text: string) => <span className={`chip ${cls}`}>{text}</span>;
  const link = run && (
    <div className="note">
      {r.status === 'building' ? (
        <a href={`#/run/${run.id}`}>See progress</a>
      ) : (
        <a href={run.url} target="_blank" rel="noopener">
          {run.state === 'waiting' ? 'Approve it in GitHub' : running(run) ? 'Open in GitHub' : `Last ${RUN_WORD[run.what]} ${run.state === 'cancelled' ? 'was cancelled' : 'failed'}: see the run`}
        </a>
      )}
    </div>
  );
  const label = {
    building: chip('draft', 'Building'),
    'build-failed': chip('bad', 'Build failed'),
    ready: chip('draft', 'Ready to review'),
    publishing: chip('draft', run?.state === 'waiting' ? 'Waiting for approval' : run?.what === 'publish' ? 'Turning on' : run?.what === 'rollback' ? 'Undoing' : 'Publishing'),
    'on-live-theme': chip('theme', 'On live theme'),
    live: chip('live', 'Live'),
    'push-unverified': chip('bad', 'Check needed'),
  }[r.status];
  return (
    <>
      {label}
      {link}
    </>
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
    <Modal title={COPY[action.kind].title} onClose={onClose}>
      {row && <p className="note">{row.template}</p>}
      {action.kind === 'publish' && (
        <p>
          pdp-sync copies this page and the new files it uses to the live theme ({store.liveThemeName}). Shoppers see nothing yet: turning it on is the next step. A reviewer approves the live write in GitHub first.
        </p>
      )}
      {action.kind === 'turn-on' && (
        <>
          <p>
            Points the {what} at this page and makes it visible, then tests add to cart → checkout. A reviewer approves it in GitHub first.
          </p>
          {what === 'product' ? (
            <>
              <label htmlFor="handle">Product</label>
              <select id="handle" value={handle} onChange={(e) => setHandle(e.target.value)}>
                {store.products.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </>
          ) : (
            <>
              <label htmlFor="handle">Page handle</label>
              <input id="handle" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="e.g. knee-pain-stairs" required pattern="[a-z0-9][a-z0-9\-]*" />
              <p className="note">The page must already exist in Shopify admin (Online Store › Pages). Create it hidden first.</p>
            </>
          )}
        </>
      )}
      {action.kind === 'undo' && <p>Takes this page's files off the live theme and puts the {what} back as it was before. A reviewer approves it in GitHub first.</p>}
      {action.kind === 'pull' && (
        <p>
          Copies the live theme ({store.liveThemeName}) into the staging theme, so new pages start from what shoppers see. Pages that are only in staging stay. Nothing is written to live.
        </p>
      )}
      <Problem text={error} />
      <div className="row">
        <button type="button" className="btn acc" disabled={sending || (action.kind === 'turn-on' && !handle.trim())} onClick={() => void send()}>
          {sending ? 'Starting…' : COPY[action.kind].button}
        </button>
        <button type="button" className="btn alt" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
