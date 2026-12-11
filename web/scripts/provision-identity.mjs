/**
 * Creates a Platform identity for the named role, in resumable steps:
 *
 *   node scripts/provision-identity.mjs <role>            # prints the address to fund, or continues
 *   node scripts/provision-identity.mjs <role> --funded <txid>:<vout>
 *
 * State (keys included) lives in $DASHFUND_STATE_DIR/<network>-<role>.json, mode 0600.
 * Never prints a private key.
 */
import { AssetLockProof, Identity, IdentityPublicKey, IdentitySigner, OutPoint, PrivateKey } from '@dashevo/evo-sdk';
import { broadcastAssetLock, newKey, waitForChainLock } from './asset-lock.mjs';
import { NETWORK, arg, connect, describeError, readState, statePath, writeState } from './lib.mjs';

const KEY_ROLES = [
  { id: 0, purpose: 'authentication', securityLevel: 'master' },
  { id: 1, purpose: 'authentication', securityLevel: 'critical' },
  { id: 2, purpose: 'authentication', securityLevel: 'high' },
  { id: 3, purpose: 'transfer', securityLevel: 'critical' },
];

const role = process.argv[2];
if (!role || role.startsWith('--')) {
  console.error('usage: provision-identity.mjs <role> [--funded <txid>:<vout>]');
  process.exit(2);
}

async function register(sdk, state) {
  if (state.identityId && (await sdk.identities.fetch(state.identityId).catch(() => null))) {
    state.registered = true;
    writeState(role, state);
    return;
  }
  const height = await waitForChainLock(sdk, state.assetLock.txid);
  const proof = AssetLockProof.createChainAssetLockProof(height, new OutPoint(state.assetLock.txid, 0));
  const identityId = proof.createIdentityId();
  const identity = new Identity(identityId);
  const signer = new IdentitySigner();
  for (const key of state.keys) {
    identity.addPublicKey(new IdentityPublicKey({
      keyId: key.id,
      purpose: key.purpose,
      securityLevel: key.securityLevel,
      keyType: 'ecdsa_secp256k1',
      isReadOnly: false,
      data: Uint8Array.from(Buffer.from(key.publicKeyHex, 'hex')),
    }));
    signer.addKeyFromWif(key.wif);
  }
  state.identityId = identityId.toBase58();
  writeState(role, state);
  console.log(`registering identity ${state.identityId}`);
  await sdk.identities.create({
    identity,
    assetLockProof: proof,
    assetLockPrivateKey: PrivateKey.fromWIF(state.assetLock.wif),
    signer,
  });
  state.registered = true;
  writeState(role, state);
}

try {
  let state = readState(role);
  if (!state) {
    state = { role, network: NETWORK, assetLock: newKey(), keys: KEY_ROLES.map((keyRole) => ({ ...keyRole, ...newKey() })) };
    writeState(role, state);
    console.log(`created ${statePath(role)}`);
  }
  const funded = arg('--funded');
  if (!state.assetLock.broadcast) {
    if (!funded) {
      console.log(`fund this address, then re-run with --funded <txid>:<vout>:\n${state.assetLock.address}`);
      process.exit(0);
    }
    await broadcastAssetLock(state.assetLock, funded, () => writeState(role, state));
  }
  const sdk = await connect();
  if (!state.registered) await register(sdk, state);
  const balance = await sdk.identities.balance(state.identityId);
  console.log(JSON.stringify({ role, identityId: state.identityId, balance: String(balance) }));
  process.exit(0);
} catch (error) {
  console.error('ERROR:', describeError(error));
  process.exit(1);
}
