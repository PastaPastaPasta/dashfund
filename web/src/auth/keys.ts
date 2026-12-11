import * as secp256k1 from '@noble/secp256k1';
import { sha256 } from '@noble/hashes/sha2.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import bs58 from 'bs58';
import { fromHex } from '@/lib/bytes';

export function hash160(data: Uint8Array): Uint8Array {
  return ripemd160(sha256(data));
}

export function publicKeyOf(privateKey: Uint8Array): Uint8Array {
  return secp256k1.getPublicKey(privateKey, true);
}

/** Reads a private key a person pasted: WIF, or 64 hex digits. Null when it is neither. */
export function readPrivateKey(text: string): Uint8Array | null {
  const trimmed = text.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return fromHex(trimmed);
  let decoded: Uint8Array;
  try {
    decoded = bs58.decode(trimmed);
  } catch {
    return null;
  }
  if (decoded.length !== 37 && decoded.length !== 38) return null;
  const body = decoded.slice(0, -4);
  const checksum = sha256(sha256(body)).slice(0, 4);
  if (!decoded.slice(-4).every((byte, index) => byte === checksum[index])) return null;
  if (body.length === 34 && body[33] !== 1) return null;
  return body.slice(1, 33);
}

export function isValidPrivateKey(key: Uint8Array): boolean {
  return secp256k1.utils.isValidSecretKey(key);
}
