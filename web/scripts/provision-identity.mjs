/**
 * Creates a Platform identity for the named role, in resumable steps:
 *
 *   node scripts/provision-identity.mjs <role>            # prints the address to fund, or continues
 *   node scripts/provision-identity.mjs <role> --funded <txid>:<vout>
 *
 * State (keys included) lives in $DASHFUND_STATE_DIR/<network>-<role>.json, mode 0600.
 * Never prints a private key.
 */
import dashcore from '@dashevo/dashcore-lib';
import { AssetLockProof, Identity, IdentityPublicKey, IdentitySigner, OutPoint, PrivateKey } from '@dashevo/evo-sdk';
import { INSIGHT_URL, NETWORK, arg, connect, describeError, readState, sleep, statePath, writeState } from './lib.mjs';

const { PrivateKey: CorePrivateKey, Transaction, Script, Opcode } = dashcore;
const ASSET_LOCK_FEE_DUFFS = 500;
const CHAIN_LOCK_TIMEOUT_MS = 900_000;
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

function newKey() {
  const key = new CorePrivateKey(undefined, NETWORK);
  return { wif: key.toWIF(), publicKeyHex: key.toPublicKey().toString(), address: key.toAddress(NETWORK).toString() };
}

async function insight(path, init) {
  const response = await fetch(`${INSIGHT_URL}${path}`, init);
  const text = await response.text();
  if (!response.ok) throw new Error(`insight ${path} failed (${response.status}): ${text.slice(0, 300)}`);
  return text;
}

async function buildAssetLock(state, outpoint) {
  const [txid, voutText] = outpoint.split(':');
  const vout = Number(voutText);
  const privateKey = CorePrivateKey.fromWIF(state.assetLock.wif);
  const address = privateKey.toAddress(NETWORK);
  const utxos = JSON.parse(await insight(`/addr/${address}/utxo`));
  const utxo = utxos.find((candidate) => candidate.txid === txid && candidate.vout === vout);
  if (!utxo) throw new Error(`outpoint ${outpoint} is not an unspent output of ${address}`);
  const creditDuffs = utxo.satoshis - ASSET_LOCK_FEE_DUFFS;
  if (creditDuffs <= 0) throw new Error(`funding output too small: ${utxo.satoshis} duffs`);

  const payload = Transaction.Payload.AssetLockPayload.fromJSON({
    version: 1,
    creditOutputs: [{ satoshis: creditDuffs, script: Script.buildPublicKeyHashOut(address).toString() }],
  });
  const tx = new Transaction()
    .setType(Transaction.TYPES.TRANSACTION_ASSET_LOCK)
    .from([{ txId: txid, outputIndex: vout, script: utxo.scriptPubKey, satoshis: utxo.satoshis, address: address.toString() }])
    .addOutput(new Transaction.Output({ satoshis: creditDuffs, script: new Script().add(Opcode.OP_RETURN).add(Buffer.alloc(0)) }))
    .setExtraPayload(payload)
    .sign(privateKey);

  state.assetLock.txid = tx.id;
  state.assetLock.creditDuffs = creditDuffs;
  writeState(role, state);
  await insight('/tx/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ rawtx: tx.uncheckedSerialize() }),
  });
  state.assetLock.broadcast = true;
  writeState(role, state);
  console.log(`asset lock broadcast: ${tx.id} (${creditDuffs} duffs)`);
}

async function waitForChainLock(sdk, txid) {
  const deadline = Date.now() + CHAIN_LOCK_TIMEOUT_MS;
  let height = null;
  while (Date.now() < deadline) {
    if (height === null) {
      try {
        const tx = JSON.parse(await insight(`/tx/${txid}`));
        if (typeof tx.blockheight === 'number' && tx.blockheight > 0) height = tx.blockheight;
      } catch {}
    }
    if (height !== null) {
      const chain = (await sdk.system.status())?.chain;
      const locked = Number(chain?.coreChainLockedHeight ?? chain?.core_chain_locked_height ?? 0);
      if (locked >= height) return height;
      console.log(`waiting for chain lock: locked=${locked}, need ${height}`);
    } else {
      console.log('waiting for the asset lock to be mined');
    }
    await sleep(15_000);
  }
  throw new Error(`timed out waiting for ${txid} to be chain locked; re-run to continue`);
}

async function register(sdk, state) {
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
      data: key.publicKeyHex,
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
    await buildAssetLock(state, funded);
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
