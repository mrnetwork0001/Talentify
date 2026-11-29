"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

type Toast = { id: number; kind: "success" | "error" | "info"; title: string; detail?: string };
const Ctx = createContext<{ push: (t: Omit<Toast, "id">) => void }>({ push: () => {} });

export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { ...t, id }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), t.kind === "error" ? 9000 : 5000);
  }, []);

  return (
    <Ctx.Provider value={{ push }}>
      {children}
      <div className="fixed bottom-5 right-5 z-[110] flex w-[360px] max-w-[calc(100vw-2.5rem)] flex-col gap-2 max-md:bottom-[calc(5.5rem+env(safe-area-inset-bottom))] max-md:right-4" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            className={`rise rounded-xl border px-4 py-3 shadow-[var(--shadow-card)] ${
              t.kind === "error"
                ? "border-rose/30 bg-rose-soft text-rose"
                : t.kind === "success"
                  ? "border-brand/25 bg-surface text-ink"
                  : "border-line bg-surface text-ink"
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span className={`h-2 w-2 rounded-full ${t.kind === "error" ? "bg-rose" : "bg-brand-2"}`} />
              {t.title}
            </div>
            {t.detail && <div className="mt-1 break-all text-xs opacity-80 num">{t.detail}</div>}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
