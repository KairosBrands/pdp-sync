// New PDP: skeleton → market + angle → brief → Generate (pdp-build.yml) → the build's progress → the staging URL.
import { useState } from 'react';
import type { BuildInput, Library, RunDetail, SkeletonInfo, Started, StoreSummary } from '../shared/types.ts';
import { api, running, useLoad } from './api.ts';
import { Problem, SkeletonPreview, sectionCount, Steps, StorePick, Thumb } from './ui.tsx';

type Draft = Omit<BuildInput, 'skeleton'> & { skeleton: string };
const EMPTY: Draft = { skeleton: '', market: '', angle: '', who: '', point: '', offer: '', briefUrl: '', handle: '' };

export function NewPdp({ stores, store, onStore }: { stores: StoreSummary[]; store: StoreSummary; onStore: (key: string) => void }) {
  const [step, setStep] = useState(1);
  const [d, setD] = useState<Draft>(EMPTY);
  const [preview, setPreview] = useState<SkeletonInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const skeletons = useLoad<SkeletonInfo[]>(`/stores/${store.key}/skeletons`);
  const lib = useLoad<Library>(`/stores/${store.key}/library`);
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));
  const skeleton = skeletons.data?.find((s) => s.id === d.skeleton) ?? null;

  const generate = async (): Promise<void> => {
    setSending(true);
    setError(null);
    try {
      const r = await api<Started>(`/stores/${store.key}/builds`, { body: { ...d, handle: d.handle.trim() } });
      location.hash = r.run ? `#/run/${r.run.id}` : '#/library';
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSending(false);
    }
  };

  if (step === 1)
    return (
      <>
        <div className="top">
          <div>
            <h1>New PDP</h1>
            <p className="sub">Pick the page structure to build on.</p>
          </div>
          {stores.length > 1 && (
            <StorePick
              stores={stores}
              value={store.key}
              onChange={(k) => {
                setD(EMPTY);
                onStore(k);
              }}
            />
          )}
        </div>
        <Steps on={1} />
        <Problem text={skeletons.error} />
        {!skeletons.data && !skeletons.error && <p className="note">Reading the skeletons from staging…</p>}
        <fieldset className="grid" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="sr">Skeleton</legend>
          {skeletons.data?.map((s) => (
            <div key={s.id} className="tile pick">
              <label>
                <input className="sr" type="radio" name="skeleton" value={s.id} checked={d.skeleton === s.id} onChange={set('skeleton')} />
                <Thumb />
                <h3>{s.name}</h3>
                <small>
                  {s.for} · {sectionCount(s)}
                </small>
              </label>
              <button type="button" className="pvb" onClick={() => setPreview(s)}>
                Preview
              </button>
            </div>
          ))}
        </fieldset>
        <div className="row">
          <button type="button" className="btn" disabled={!d.skeleton} onClick={() => setStep(2)}>
            Next
          </button>
        </div>
        {preview && <SkeletonPreview skeleton={preview} onClose={() => setPreview(null)} />}
      </>
    );

  if (step === 2) {
    const m = d.market.trim().toLowerCase();
    const first = d.angle.trim().toLowerCase().split(/\s+/)[0] ?? '';
    const hit = m ? lib.data?.rows.find((r) => r.market.toLowerCase() === m && (!first || r.angle.toLowerCase().includes(first))) : undefined;
    const hitUrl = hit && (hit.live ?? hit.onLiveTheme ?? hit.preview);
    return (
      <>
        <h1>New PDP</h1>
        <Steps on={2} />
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            setStep(3);
          }}
        >
          <div className="two">
            <div>
              <label htmlFor="mk">Market</label>
              <input id="mk" list="mks" value={d.market} onChange={set('market')} placeholder="e.g. Knee pain, Runners, Arthritis" required maxLength={80} />
              <datalist id="mks">
                {[...new Set(lib.data?.rows.filter((r) => r.source === 'studio').map((r) => r.market))].map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </div>
            <div>
              <label htmlFor="an">Angle / avatar</label>
              <input id="an" value={d.angle} onChange={set('angle')} placeholder="e.g. stairs at 60, back to running" maxLength={120} />
            </div>
          </div>
          <div aria-live="polite">
            {hit && (
              <div className="card" style={{ marginTop: 14, borderColor: 'var(--acc)' }}>
                <b>A page like this exists:</b> {hit.angle}
                {hitUrl && (
                  <>
                    {' · '}
                    <a href={hitUrl} target="_blank" rel="noopener">
                      open
                    </a>
                  </>
                )}
                <p className="note">Use it, or continue to make a new angle.</p>
              </div>
            )}
          </div>
          <div className="row">
            <button type="button" className="btn alt" onClick={() => setStep(1)}>
              Back
            </button>
            <button className="btn">Next</button>
          </div>
        </form>
      </>
    );
  }

  return (
    <>
      <h1>New PDP</h1>
      <Steps on={3} />
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          void generate();
        }}
      >
        <p className="sub" style={{ marginTop: 0 }}>
          Tell Claude what you know. It researches the rest.
        </p>
        <label htmlFor="q1">Who is this for, and what moment are they in?</label>
        <textarea id="q1" value={d.who} onChange={set('who')} maxLength={2000} placeholder="Women 55-70 whose knees ache on the stairs; already tried a cheap sleeve that slid down." />
        <label htmlFor="q2">Critical points / the big selling point</label>
        <textarea id="q2" value={d.point} onChange={set('point')} maxLength={2000} placeholder="Stays put all day without pinching. Must be front and center." />
        <div className="two">
          <div>
            <label htmlFor="q3">Product + offer</label>
            <input id="q3" value={d.offer} onChange={set('offer')} maxLength={300} placeholder={`${store.brand}, main offer`} />
          </div>
          <div>
            <label htmlFor="q4">Notion brief or ad link (optional)</label>
            <input id="q4" type="url" value={d.briefUrl} onChange={set('briefUrl')} maxLength={500} placeholder="https://" pattern="https://.*" />
          </div>
        </div>
        {skeleton?.kind === 'product' ? (
          <>
            <label htmlFor="q5">Product it will be shown on</label>
            <select id="q5" value={d.handle || store.products[0]} onChange={set('handle')}>
              {store.products.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </>
        ) : (
          <>
            <label htmlFor="q5">Page handle (optional)</label>
            <input id="q5" value={d.handle} onChange={set('handle')} maxLength={100} pattern="[a-z0-9][a-z0-9\-]*" placeholder="e.g. knee-pain-stairs" />
          </>
        )}
        <label id="docs">Docs (research, reviews, briefs)</label>
        <div className="drop" aria-labelledby="docs" aria-disabled="true">
          Uploading docs is not connected yet. Put the links in the brief above.
        </div>
        <Problem text={error} />
        <div className="row">
          <button type="button" className="btn alt" onClick={() => setStep(2)}>
            Back
          </button>
          <button className="btn acc" disabled={sending}>
            {sending ? 'Starting…' : 'Generate PDP'}
          </button>
        </div>
        <p className="note">Claude builds it in the staging theme; nothing reaches shoppers until an admin publishes it.</p>
      </form>
    </>
  );
}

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

  if (run.error && !r)
    return (
      <>
        <h1>Building your PDP</h1>
        <Problem text={run.error} />
      </>
    );
  if (!r) return <p className="note">Reading the run…</p>;
  if (done && r.what === 'build') {
    const url = row?.preview ?? null;
    return (
      <>
        <h1>Ready to review</h1>
        <Steps on={5} />
        <div className="card">
          <p className="note">In the staging theme, not live. An admin publishes it from the library; a reviewer approves the live write in GitHub.</p>
          {url ? (
            <a className="url" href={url} target="_blank" rel="noopener">
              {url}
            </a>
          ) : (
            <p className="note">{lib.error ?? 'Finding the page in staging…'}</p>
          )}
          <div className="row">
            {url && (
              <button
                type="button"
                className="btn acc"
                onClick={() =>
                  navigator.clipboard.writeText(url).then(
                    () => setCopied('Copied.'),
                    () => setCopied('Select the URL to copy it.'),
                  )
                }
              >
                Copy URL
              </button>
            )}
            <a className="btn alt" href="#/library">
              See it in the library
            </a>
          </div>
          <p className="note" role="status">
            {copied}
          </p>
          {row?.report && (
            <details>
              <summary>What Claude did</summary>
              <p className="report">{row.report}</p>
            </details>
          )}
        </div>
      </>
    );
  }
  const stopped = r.state === 'failed' || r.state === 'cancelled';
  return (
    <>
      <h1>{stopped ? 'The build stopped' : r.what === 'build' ? 'Building your PDP' : 'Running in GitHub'}</h1>
      {r.what === 'build' && <Steps on={4} />}
      <div className="card">
        <p className="note">{r.target}</p>
        <ul className="prog">
          {r.steps.map((s) => (
            <li key={s.name}>
              <span className={`dot ${s.state === 'done' ? 'ok' : s.state === 'running' ? 'run' : s.state === 'failed' ? 'bad' : s.state === 'skipped' ? 'skip' : ''}`} />
              {s.name}
              {s.state === 'running' && <span className="note">running…</span>}
              {s.state === 'failed' && <span className="err">stopped here</span>}
            </li>
          ))}
          {!r.steps.length && <li className="note">Waiting for GitHub to start…</li>}
        </ul>
        {stopped ? (
          <p className="note">
            {savedStep?.state === 'done'
              ? 'The page is in staging, but the check for live found problems. Open the run to see them.'
              : 'Nothing reached staging. Open the run for the log; Generate again when it is fixed.'}
          </p>
        ) : (
          <p className="note">
            {r.state === 'waiting' ? 'Waiting for approval in GitHub. ' : ''}Real builds take 1-3 hours. You can close this page; the page shows up in the library when it is ready.
          </p>
        )}
        <Problem text={run.error} />
        <div className="row">
          <a className="btn alt" href={r.url} target="_blank" rel="noopener">
            Open the run in GitHub
          </a>
          <a className="btn alt" href="#/library">
            Back to the library
          </a>
        </div>
      </div>
    </>
  );
}
