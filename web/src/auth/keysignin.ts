import { CONTRACT_ID, FIXTURE } from '@/config';
import { connect } from '@/data/platform';
import { bytesEqual } from '@/lib/bytes';
import { KeyPurpose, KeySecurityLevel, KeyType } from '@/vendor/platform-auth/app-connect';
import { identityKeys } from './appconnect';
import { hash160, isValidPrivateKey, publicKeyOf, readPrivateKey } from './keys';
import type { Session } from './session';

/**
 * Signs in with a key the person pasted. It must be an authentication key of the identity
 * that may write documents: high or critical level, enabled, and either unbound or bound to
 * this site's contract. The reason is returned when it is not.
 */
export async function signInWithKey(identityId: string, keyText: string): Promise<{ session: Session } | { error: string }> {
  const privateKey = readPrivateKey(keyText);
  if (!privateKey || !isValidPrivateKey(privateKey)) return { error: 'That is not a private key. Paste the key in WIF or as 64 hex digits.' };
  if (FIXTURE) return { session: { kind: 'key', identityId: identityId.trim(), keyId: 1, privateKey, expiresAt: null } };
  const { sdk } = await connect();
  const identity = await sdk.identities.fetch(identityId.trim()).catch(() => null);
  if (!identity) return { error: 'No identity with that ID was found on this network.' };
  const publicKey = publicKeyOf(privateKey);
  const fingerprint = hash160(publicKey);
  const keys = identityKeys(identity.publicKeys as never);
  const match = keys.find((key) => (key.type === KeyType.ECDSA_HASH160 ? bytesEqual(key.data, fingerprint) : bytesEqual(key.data, publicKey)));
  if (!match) return { error: 'That key does not belong to this identity.' };
  if (match.disabledAt != null) return { error: 'That key has been disabled.' };
  if (match.purpose !== KeyPurpose.AUTHENTICATION) return { error: 'That key cannot sign documents. Use an authentication key.' };
  if (match.securityLevel !== KeySecurityLevel.HIGH && match.securityLevel !== KeySecurityLevel.CRITICAL) {
    return { error: 'Use a high-level authentication key. Master and medium keys cannot create a fundraiser.' };
  }
  if (match.bounds && !(match.bounds.kind === 'singleContract' && match.bounds.contractId === CONTRACT_ID)) {
    return { error: 'That key is limited to another app.' };
  }
  if (match.expiresAt != null && match.expiresAt <= Date.now()) return { error: 'That key has expired.' };
  return { session: { kind: 'key', identityId: identity.id.toBase58(), keyId: match.id, privateKey, expiresAt: match.expiresAt ?? null } };
}
