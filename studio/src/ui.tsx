// Pieces more than one page uses: the store picker, the dialog, the skeleton tile and its preview, the wizard's step bar.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { SkeletonInfo, StoreSummary } from '../shared/types.ts';

export function StorePick({ stores, value, onChange }: { stores: StoreSummary[]; value: string; onChange: (key: string) => void }) {
  return (
    <select aria-label="Store" style={{ width: 'auto' }} value={value} onChange={(e) => onChange(e.target.value)}>
      {stores.map((s) => (
        <option key={s.key} value={s.key}>
          {s.name}
        </option>
      ))}
    </select>
  );
}

/** A native modal dialog: Esc and a click outside close it, focus stays inside while open. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // No close() on cleanup: it fires onClose, and React's dev double-run would shut the dialog as it opens. Unmounting
  // removes the element, which closes it.
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="card">
        <div className="row" style={{ margin: 0, justifyContent: 'space-between' }}>
          <h2 id={id}>{title}</h2>
          <button type="button" className="btn alt" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export const Thumb = () => (
  <div className="thumb" aria-hidden="true">
    {[14, 30, 46, 62, 78].map((t) => (
      <i key={t} style={{ top: `${t}%`, width: `${50 + (t % 30)}%` }} />
    ))}
  </div>
);

export const sectionCount = (s: SkeletonInfo): string => (s.sections.length ? `${s.sections.length} sections` : 'not in staging yet');

export function SkeletonPreview({ skeleton, onClose }: { skeleton: SkeletonInfo; onClose: () => void }) {
  return (
    <Modal title={`${skeleton.name} skeleton`} onClose={onClose}>
      <p className="note">
        {skeleton.for} · {skeleton.template}
      </p>
      {skeleton.sections.length ? (
        <ol style={{ paddingLeft: 20 }}>
          {skeleton.sections.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      ) : (
        <p className="warn">This template is not in the staging theme, so its sections cannot be listed.</p>
      )}
      <div className="row">
        <a className="btn acc" href={skeleton.example} target="_blank" rel="noopener">
          Open live example
        </a>
      </div>
    </Modal>
  );
}

const WIZARD = ['Skeleton', 'Market + angle', 'Brief', 'Build', 'URL'] as const;
export function Steps({ on }: { on: number }) {
  return (
    <ol className="steps" style={{ padding: 0, listStyle: 'none' }}>
      {WIZARD.map((t, i) => (
        <li key={t} style={{ display: 'contents' }}>
          <span className={on === i + 1 ? 'on' : ''} aria-current={on === i + 1 ? 'step' : undefined}>
            {i + 1}. {t}
          </span>
        </li>
      ))}
    </ol>
  );
}

export const Problem = ({ text }: { text: string | null }) => (text ? <p className="err" role="alert">{text}</p> : null);
