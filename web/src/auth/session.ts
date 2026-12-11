import { CONTRACT_ID, NETWORK } from '@/config';
import type { Signer } from '@/data/source';
import { fromHex, toHex } from '@/lib/bytes';

/** A signed-in organizer: an identity and a key that may write this site's documents for it. */
export interface Session {
  /** `wallet`: a key a wallet granted for this site. `key`: a key the person pasted. */
  kind: 'wallet' | 'key';
  identityId: string;
  keyId: number;
  privateKey: Uint8Array;
  /** Block time in milliseconds after which the key stops signing, when it has an expiry. */
  expiresAt: number | null;
}

const STORAGE_KEY = `dashfund:${NETWORK}:${CONTRACT_ID ?? 'none'}:session:v1`;

export function signerOf(session: Session): Signer {
  return { identityId: session.identityId, keyId: session.keyId, privateKey: session.privateKey };
}

export function saveSession(session: Session | null): void {
  try {
    if (!session) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...session, privateKey: toHex(session.privateKey) }));
  } catch {
    // Without storage the session lasts until the tab closes.
  }
}

export function loadSession(now = Date.now()): Session | null {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Record<string, unknown> | null;
    if (!stored) return null;
    const { kind, identityId, keyId, privateKey, expiresAt } = stored;
    if (kind !== 'wallet' && kind !== 'key') return null;
    if (typeof identityId !== 'string' || typeof keyId !== 'number' || typeof privateKey !== 'string' || !/^[0-9a-f]{64}$/.test(privateKey)) return null;
    const expiry = typeof expiresAt === 'number' ? expiresAt : null;
    if (expiry !== null && expiry <= now) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return { kind, identityId, keyId, privateKey: fromHex(privateKey), expiresAt: expiry };
  } catch {
    return null;
  }
}
