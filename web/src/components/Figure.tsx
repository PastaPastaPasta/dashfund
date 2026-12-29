import type { ReactNode } from 'react';

/**
 * A number on screen. Until it is known it is a placeholder of the same size, which assistive
 * technology skips for a short note instead, so no uncounted zero is ever read out.
 */
export function Figure({ known, children, note = 'not counted yet' }: { known: boolean; children: ReactNode; note?: string }) {
  if (known) return <span>{children}</span>;
  return (
    <>
      <span className="skeleton" aria-hidden="true">{children}</span>
      <span className="sr-only">{note}</span>
    </>
  );
}
