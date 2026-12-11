import dashcore from '@dashevo/dashcore-lib';
import { INSIGHT_URL, NETWORK, sleep } from './lib.mjs';

const { PrivateKey, Transaction, Script, Opcode } = dashcore;
const ASSET_LOCK_FEE_DUFFS = 500;
const CHAIN_LOCK_TIMEOUT_MS = 900_000;

export function newKey() {
  const key = new PrivateKey(undefined, NETWORK);
  return { wif: key.toWIF(), publicKeyHex: key.toPublicKey().toString(), address: key.toAddress(NETWORK).toString() };
}

export function privateKeyHex(wif) {
  return PrivateKey.fromWIF(wif).toBuffer().toString('hex').padStart(64, '0');
}

async function insight(path, init) {
  const response = await fetch(`${INSIGHT_URL}${path}`, init);
  const text = await response.text();
  if (!response.ok) throw new Error(`insight ${path} failed (${response.status}): ${text.slice(0, 300)}`);
  return text;
}

/**
 * Spends `outpoint` (an output paying `lock.address`) into an asset lock whose credit output
 * the same key controls. Records the txid in `lock` through `save` before broadcasting.
 */
export async function broadcastAssetLock(lock, outpoint, save) {
  if (lock.txid) {
    const known = await fetch(`${INSIGHT_URL}/tx/${lock.txid}`);
    if (known.ok) {
      lock.broadcast = true;
      save();
      console.log(`asset lock already broadcast: ${lock.txid}`);
      return;
    }
    if (lock.outpoint && lock.outpoint !== outpoint) {
      throw new Error(`this asset lock was built from ${lock.outpoint}; re-run with that outpoint`);
    }
  }
  const [txid, voutText] = outpoint.split(':');
  const vout = Number(voutText);
  const privateKey = PrivateKey.fromWIF(lock.wif);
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

  lock.txid = tx.id;
  lock.outpoint = outpoint;
  lock.creditDuffs = creditDuffs;
  save();
  await insight('/tx/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ rawtx: tx.uncheckedSerialize() }),
  });
  lock.broadcast = true;
  save();
  console.log(`asset lock broadcast: ${tx.id} (${creditDuffs} duffs)`);
}

/** The core height of the block holding `txid`, once a chain lock covers it. */
export async function waitForChainLock(sdk, txid) {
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
