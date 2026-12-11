import React, { createContext, useCallback, useContext, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

export type ToastKind = "ok" | "err" | "warn" | "info";

export interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  desc?: string;
}

interface ToastContextValue {
  notify: (kind: ToastKind, title: string, desc?: string) => void;
}

const ToastContext = createContext<ToastContextValue>({
  notify: () => undefined,
});

export const useToast = (): ToastContextValue => useContext(ToastContext);

const ICONS: Record<ToastKind, React.ReactNode> = {
  ok: <CheckCircle2 size={16} />,
  err: <XCircle size={16} />,
  warn: <AlertTriangle size={16} />,
  info: <Info size={16} />,
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (kind: ToastKind, title: string, desc?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setItems((prev) => [...prev.slice(-3), { id, kind, title, desc }]);
      window.setTimeout(() => dismiss(id), 4200);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="toast-stack" role="region" aria-label="通知">
        {items.map((t) => (
          <div key={t.id} className={`toast toast--${t.kind}`}>
            <span className="toast__icon">{ICONS[t.kind]}</span>
            <div className="grow">
              <div className="toast__title">{t.title}</div>
              {t.desc && <div className="toast__desc">{t.desc}</div>}
            </div>
            <button
              className="btn btn--ghost btn--xs btn--icon"
              onClick={() => dismiss(t.id)}
              aria-label="关闭通知"
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
