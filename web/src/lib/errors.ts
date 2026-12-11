/** What went wrong, in words a person can act on. Platform's own messages are kept out of the page. */
export function describeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : (() => {
    try {
      return JSON.stringify(error);
    } catch {
      return '';
    }
  })();
  const message = raw.toLowerCase();
  if (/budget|remaining budget|40218/.test(message)) return 'The key your wallet granted has used up its allowance. Sign out, sign in again and approve a new one.';
  if (/insufficient|not enough|balance/.test(message)) return 'Your identity does not hold enough credit for this. Top it up in your wallet and try again.';
  if (/expired|disabled|no longer on your identity|key .*not found/.test(message)) return 'The key you signed in with no longer works. Sign out and sign in again.';
  if (/duplicate|unique|already exists/.test(message)) return 'That was already saved. Reload the page to see it.';
  if (/revision|nonce/.test(message)) return 'This changed somewhere else in the meantime. Reload the page and try again.';
  if (/timeout|timed out|unavailable|transport|network|fetch|connect/.test(message)) return 'Dash Platform did not answer. Check your connection and try again.';
  if (error instanceof Error && /^[A-Z][^{}[\]]{8,140}[.!]$/.test(error.message)) return error.message;
  return 'That did not go through. Try again in a moment.';
}
