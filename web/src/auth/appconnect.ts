import * as secp256k1 from '@noble/secp256k1';
import bs58 from 'bs58';
import { APP_NAME, CONTRACT_ID, NETWORK } from '@/config';
import { connect } from '@/data/platform';
import { fromHex, toBytes, toHex } from '@/lib/bytes';
import {
  appConnectCandidateKey,
  appConnectPollDelayMs,
  appConnectRequestHash,
  encodeAppConnectRequest,
  listAppConnectCandidates,
  verifyAppConnectCandidate,
  KeySecurityLevel,
  type AppConnectCandidate,
  type AppConnectIdentityKey,
  type AppConnectIdentityPort,
  type AppConnectKeyBounds,
  type AppConnectRequest,
  type AppConnectResponsePort,
} from '@/vendor/platform-auth/app-connect';
import type { Session } from './session';

/** Where wallets publish their answer to a sign-in request, on every network. */
const RESPONSE_CONTRACT_ID = 'H8F9mP1BM55TE1ShsxPZHzhyinaMdY9bMmP85mkDhcJJ';
const RESPONSE_DOCUMENT_TYPE = 'loginKeyResponse';
/** What the granted key may spend over its life, and how long it lasts. */
const KEY_BUDGET_CREDITS = 50_000_000_000n;
const KEY_LIFETIME_MS = 30 * 24 * 3_600_000;
const CONNECTION_KEY = `dashfund:${NETWORK}:connection`;

interface WasmKeyLike {
  keyId: number;
  keyTypeNumber: number;
  purposeNumber: number;
  securityLevelNumber: number;
  data: unknown;
  disabledAt?: bigint | number | null;
  totalBudget?: bigint | null;
  expiresAt?: bigint | number | null;
  contractBounds?: { toJSON(): { $type: string; id: string; documentTypeName?: string } } | null;
}

function boundsOf(bounds: WasmKeyLike['contractBounds']): AppConnectKeyBounds | undefined | null {
  if (!bounds) return undefined;
  const json = bounds.toJSON();
  if (json.$type === 'singleContract') return { kind: 'singleContract', contractId: json.id };
  if (json.$type === 'documentType') return json.documentTypeName ? { kind: 'documentType', contractId: json.id, documentTypeName: json.documentTypeName } : null;
  if (json.$type === 'contractGroup') return { kind: 'contractGroup', groupId: json.id };
  return null;
}

/** The SDK hands a key's data over as hex. */
function keyData(value: unknown): Uint8Array | null {
  if (typeof value === 'string' && /^(?:[0-9a-fA-F]{2})+$/.test(value)) return fromHex(value);
  return toBytes(value);
}

const numberOf = (value: bigint | number | null | undefined) => (value == null ? undefined : Number(value));

export function identityKeys(keys: readonly WasmKeyLike[]): AppConnectIdentityKey[] {
  return keys.flatMap((key) => {
    const data = keyData(key.data);
    const bounds = boundsOf(key.contractBounds);
    if (!data || bounds === null) return [];
    const mapped: AppConnectIdentityKey = { id: key.keyId, type: key.keyTypeNumber, purpose: key.purposeNumber, securityLevel: key.securityLevelNumber, data };
    if (key.disabledAt != null) mapped.disabledAt = numberOf(key.disabledAt);
    if (bounds) mapped.bounds = bounds;
    if (key.totalBudget != null) mapped.totalBudget = key.totalBudget;
    if (key.expiresAt != null) mapped.expiresAt = numberOf(key.expiresAt);
    return [mapped];
  });
}

function compareIds(a: string, b: string): number {
  const [left, right] = [bs58.decode(a), bs58.decode(b)];
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    if (left[index] !== right[index]) return left[index]! - right[index]!;
  }
  return left.length - right.length;
}

const port: AppConnectIdentityPort & AppConnectResponsePort = {
  async getIdentityFresh(identityId) {
    const { sdk } = await connect();
    const identity = await sdk.identities.fetch(identityId);
    if (!identity) return null;
    return { id: identity.id.toBase58(), publicKeys: identityKeys(identity.publicKeys as unknown as WasmKeyLike[]) };
  },
  async remainingBudgets(identityId, keyIds) {
    const { sdk } = await connect();
    const budgets = await sdk.identities.keysRemainingBudgets(identityId, keyIds);
    const result = new Map<number, bigint | undefined>();
    for (const [keyId, remaining] of budgets) result.set(Number(keyId), remaining ?? undefined);
    return result;
  },
  async contractKeys(identityId, contractId, purpose) {
    const { sdk } = await connect();
    const entries = await sdk.identities.contractKeys({ identityIds: [identityId], contractId, purposes: [purpose] } as never);
    const entry = entries.find((candidate) => candidate.identityId.toBase58() === identityId);
    return entry ? identityKeys(entry.keys as unknown as WasmKeyLike[]) : [];
  },
  async groupInfo() {
    return null;
  },
  async listCandidates(requestHash, hint, startAfter, limit) {
    const { sdk } = await connect();
    const where: unknown[] = [['appEphemeralPubKeyHash', '==', btoa(String.fromCharCode(...requestHash))]];
    if (hint) where.push(['$ownerId', '==', hint]);
    else if (startAfter) where.push(['$ownerId', '>', startAfter]);
    const response = await sdk.documents.query({
      dataContractId: RESPONSE_CONTRACT_ID,
      documentTypeName: RESPONSE_DOCUMENT_TYPE,
      where,
      orderBy: [['$ownerId', 'asc']],
      limit,
    } as never);
    const candidates: AppConnectCandidate[] = [];
    for (const document of response.values()) {
      if (!document) continue;
      const object = document.toObject() as Record<string, unknown>;
      const walletEphemeralPubKey = toBytes(object.walletEphemeralPubKey);
      const encryptedPayload = toBytes(object.encryptedPayload);
      if (walletEphemeralPubKey && encryptedPayload) candidates.push({ ownerId: document.ownerId.toBase58(), walletEphemeralPubKey, encryptedPayload });
    }
    return candidates.sort((a, b) => compareIds(a.ownerId, b.ownerId));
  },
};

/** Canonical base64url without padding, as the connect link carries the request. */
function base64urlEncode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** One id per browser and network, so that a wallet can replace this browser's earlier sign-in. */
function connectionId(): Uint8Array {
  try {
    const stored = localStorage.getItem(CONNECTION_KEY);
    if (stored && /^[0-9a-f]{32}$/.test(stored)) return Uint8Array.from(stored.match(/../g)!, (pair) => parseInt(pair, 16));
    const fresh = crypto.getRandomValues(new Uint8Array(16));
    localStorage.setItem(CONNECTION_KEY, toHex(fresh));
    return fresh;
  } catch {
    return crypto.getRandomValues(new Uint8Array(16));
  }
}

export interface LoginRequest {
  /** The `dashpay://connect` link a wallet opens or scans. */
  uri: string;
  createdAt: number;
  privateKey: Uint8Array;
  request: AppConnectRequest;
  hash: Uint8Array;
}

/** A fresh request for one key that may write this site's documents, and nothing else. */
export function createLoginRequest(now = Date.now()): LoginRequest {
  if (!CONTRACT_ID) throw new Error('This site is not set up for this network yet.');
  const privateKey = secp256k1.utils.randomSecretKey();
  const contract = bs58.decode(CONTRACT_ID);
  const request: AppConnectRequest = {
    appEphemeralPubKey: secp256k1.getPublicKey(privateKey, true),
    appId: contract,
    label: APP_NAME,
    authBindings: [{ kind: 'singleContract', id: contract, securityLevel: KeySecurityLevel.HIGH, totalBudget: KEY_BUDGET_CREDITS, expiresAt: now + KEY_LIFETIME_MS }],
    encBindings: [],
    createdAt: now,
    connectionId: connectionId(),
  };
  const body = base64urlEncode(encodeAppConnectRequest(request));
  const uri = `dashpay://connect?v=2&n=${NETWORK === 'mainnet' ? 'm' : 't'}&r=${body}`;
  return { uri, createdAt: now, privateKey, request, hash: appConnectRequestHash(request) };
}

export type LoginOutcome = { kind: 'granted'; sessions: Session[] } | { kind: 'expired' } | { kind: 'too-many' };

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
  });

/**
 * Waits for a wallet to answer `login`. Anyone who saw the request could answer it with an
 * identity of their own, so every answer that checks out is returned and the person picks
 * the identity they meant. Resolves null when `signal` aborts.
 */
export async function awaitLogin(login: LoginRequest, signal: AbortSignal): Promise<LoginOutcome | null> {
  const settled = new Set<string>();
  const sessions: Session[] = [];
  while (!signal.aborted) {
    const delay = appConnectPollDelayMs(Date.now() - login.createdAt);
    if (delay === null) return { kind: 'expired' };
    try {
      const { candidates, truncated } = await listAppConnectCandidates(port, login.hash);
      if (truncated) return { kind: 'too-many' };
      for (const candidate of candidates) {
        const key = appConnectCandidateKey(candidate);
        if (settled.has(key)) continue;
        const verification = await verifyAppConnectCandidate({ request: login.request, appEphemeralPrivateKey: login.privateKey, candidate, identity: port, now: Date.now() });
        if (verification.ok) {
          settled.add(key);
          const granted = verification.grant.authKeys[0];
          if (granted) {
            sessions.push({
              kind: 'wallet',
              identityId: verification.grant.identityId,
              keyId: granted.key.id,
              privateKey: granted.privateKey,
              expiresAt: granted.key.expiresAt ?? null,
            });
          }
        } else if (!verification.retryable) {
          settled.add(key);
        }
      }
      if (sessions.length > 0) return { kind: 'granted', sessions };
    } catch {
      // A failed read is tried again on the next round.
    }
    await sleep(delay, signal);
  }
  return null;
}
