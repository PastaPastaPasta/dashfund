import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type Tone = 'plain' | 'error';
const ToastContext = createContext<(message: string, tone?: Tone) => void>(() => undefined);

/** One short message at the bottom of the screen: the outcome of what the person just did. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string; tone: Tone; shown: boolean; turn: number }>({ message: '', tone: 'plain', shown: false, turn: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const node = useRef<HTMLDivElement>(null);
  const show = useCallback((message: string, tone: Tone = 'plain') => {
    setToast((current) => ({ message, tone, shown: true, turn: current.turn + 1 }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast((current) => ({ ...current, shown: false })), tone === 'error' ? 6000 : 2600);
  }, []);

  // Shown as a popover so that it sits above an open dialog instead of behind it.
  useEffect(() => {
    const element = node.current;
    if (!element || !toast.shown) return;
    try {
      if (element.matches(':popover-open')) element.hidePopover();
      element.showPopover();
    } catch {
      // No popover support: the toast still shows, though a dialog may cover it.
    }
  }, [toast.shown, toast.turn]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div ref={node} className="toast" data-shown={toast.shown} data-tone={toast.tone} role="status" aria-live="polite" popover="manual">
        {toast.message}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
