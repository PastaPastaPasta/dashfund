import init, {
  CampaignView,
  addressFromBytes,
  addressToBytes,
  formatViewingKey,
  isShieldedAddress,
  parseViewingKey,
} from '@/wasm/dashfund_view.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { useSyncExternalStore } from 'react';
import { TESTNET } from '@/config';
import { toHex } from './bytes';

let ready: Promise<void> | null = null;
let loaded = false;
const listeners = new Set<() => void>();

/** Loads the decryption module once. Everything else in this file needs it loaded. */
export function loadViewer(): Promise<void> {
  ready ??= init().then(
    () => {
      loaded = true;
      for (const listener of listeners) listener();
    },
    (error: unknown) => {
      // A failed download must not be remembered: the next caller tries again.
      ready = null;
      throw error;
    },
  );
  return ready;
}

/** True once the decryption module is loaded; starts loading it when it is not. */
export function useViewerReady(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      void loadViewer();
      return () => listeners.delete(listener);
    },
    () => loaded,
  );
}

export { CampaignView };

export function encodeAddress(raw: Uint8Array): string {
  return addressFromBytes(raw, TESTNET);
}

export function decodeAddress(text: string): Uint8Array {
  return addressToBytes(text);
}

export function isAddress(text: string): boolean {
  return isShieldedAddress(text, TESTNET);
}

/** The incoming viewing key a pasted key stands for, or the reason it is not one. */
export function readViewingKey(text: string): { key: Uint8Array } | { error: string } {
  try {
    return { key: parseViewingKey(text, TESTNET) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'not a valid viewing key' };
  }
}

export function viewingKeyText(key: Uint8Array): string {
  return formatViewingKey(key, TESTNET);
}

/** Opens a view of `address` under `key`, or says why the pair cannot be used. */
export function openView(key: Uint8Array, address: string): { view: CampaignView } | { error: string } {
  try {
    return { view: new CampaignView(key, address) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'the address and the viewing key do not match' };
  }
}

/** Null when `key` reads `address`, or the reason the pair cannot be used. */
export function checkView(key: Uint8Array, address: string): string | null {
  const opened = openView(key, address);
  if ('error' in opened) return opened.error;
  opened.view.free();
  return null;
}

/** Four groups of four hex digits that identify a viewing key to a person comparing two pages. */
export function keyFingerprint(key: Uint8Array): string {
  return (toHex(sha256(key).slice(0, 8)).toUpperCase().match(/.{4}/g) ?? []).join(' ');
}
