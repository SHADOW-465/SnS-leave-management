import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

type Toast = { id: number; ok: boolean; text: string };
const ToastContext = createContext<(text: string, ok?: boolean) => void>(() => undefined);

/** Small result messages ("Saved", "Could not save: …") that fade by themselves. */
// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => useContext(ToastContext);

let next = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const dismiss = (id: number) => setItems((all) => all.filter((t) => t.id !== id));
  const show = useCallback((text: string, ok = true) => {
    const id = next++;
    setItems((all) => [...all.slice(-3), { id, ok, text }]);
    setTimeout(() => setItems((all) => all.filter((t) => t.id !== id)), ok ? 5000 : 9000);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        aria-live="polite"
        role="status"
        style={{
          position: 'fixed',
          right: 16,
          bottom: 16,
          zIndex: 2000,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          maxWidth: 'min(420px, calc(100vw - 32px))',
        }}
      >
        {items.map((t) => (
          <div
            key={t.id}
            style={{
              display: 'flex',
              gap: 10,
              justifyContent: 'space-between',
              padding: '10px 14px',
              borderRadius: 10,
              fontSize: 13.5,
              boxShadow: '0 4px 16px rgba(0,0,0,.15)',
              background: t.ok ? '#ecfdf3' : '#fef3f2',
              color: t.ok ? '#05603a' : '#b42318',
              border: `1px solid ${t.ok ? '#abefc6' : '#fecdca'}`,
            }}
          >
            <span>{t.text}</span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => dismiss(t.id)}
              style={{ background: 'none', border: 0, cursor: 'pointer', color: 'inherit' }}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
