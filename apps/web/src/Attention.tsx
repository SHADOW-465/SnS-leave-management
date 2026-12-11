import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@sns/ui';
import { Dialog } from './Dialog.js';

export type AttentionItem = {
  key: string;
  text: ReactNode;
  action?: { label: string; onClick: () => void } | { label: string; to: string };
};

/**
 * Things that need doing, shown once per browser session when a page opens. Each item has
 * its own quick action or link, so nobody has to hunt for where to fix it.
 */
export function AttentionDialog({
  storageKey,
  items,
}: {
  storageKey: string;
  items: AttentionItem[];
}) {
  const key = `attention:${storageKey}`;
  const [open, setOpen] = useState(() => sessionStorage.getItem(key) !== 'seen');
  if (!open || items.length === 0) return null;
  const close = () => {
    sessionStorage.setItem(key, 'seen');
    setOpen(false);
  };
  return (
    <Dialog
      title="Needs your attention"
      onClose={close}
      footer={
        <Button variant="primary" onClick={close}>
          Got it
        </Button>
      }
    >
      <ul className="attention-list">
        {items.map((i) => (
          <li key={i.key}>
            <span>{i.text}</span>
            {i.action ? (
              'to' in i.action ? (
                <Link className="btn btn-secondary btn-sm" to={i.action.to} onClick={close}>
                  {i.action.label}
                </Link>
              ) : (
                <Button
                  size="sm"
                  onClick={() => {
                    close();
                    (i.action as { onClick: () => void }).onClick();
                  }}
                >
                  {i.action.label}
                </Button>
              )
            ) : null}
          </li>
        ))}
      </ul>
      <style>{`
        .attention-list { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:10px; }
        .attention-list li { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:10px 12px; border:1px solid var(--status-pending-border, #fedf89); background:var(--status-pending-bg, #fffaeb); border-radius:10px; font-size:13.5px; }
        .attention-list li .btn { flex-shrink:0; text-decoration:none; }
        @media (max-width: 520px) { .attention-list li { flex-direction:column; align-items:stretch; } }
      `}</style>
    </Dialog>
  );
}
