import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { useToast } from './Toast';

/** Copies `value` and says so in place: the label becomes "Copied" for a moment. */
export function CopyButton({ value, children, copied = 'Copied', className = 'btn btn-secondary', icon = true }: { value: string; children: ReactNode; copied?: string; className?: string; icon?: boolean }) {
  const empty = !value;
  const [done, setDone] = useState(false);
  const toast = useToast();
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 2000);
    return () => clearTimeout(timer);
  }, [done]);
  return (
    <button
      type="button"
      className={className}
      disabled={empty}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
        } catch {
          toast('Copying is blocked here. Select the text and copy it.', 'error');
        }
      }}
    >
      {icon ? <Icon name={done ? 'check' : 'copy'} size={18} /> : null}
      <span className="copy-label" data-done={done}>
        <span>{children}</span>
        <span aria-hidden={!done}>{copied}</span>
      </span>
    </button>
  );
}
