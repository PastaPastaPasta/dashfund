/**
 * Sends the sample donations to the sample fundraisers on the test network, each funded from
 * Core through its own asset lock. Resumable: every step is recorded before it is taken.
 *
 *   node scripts/seed-donations.mjs                         # prints the address to fund and how much
 *   node scripts/seed-donations.mjs --funded <txid>:<vout>  # splits, locks, proves and sends
 *
 * SCALE (default 0.1) multiplies the sample amounts. ONLY (comma-separated slugs) limits the run.
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import dashcore from '@dashevo/dashcore-lib';
import { StateTransition } from '@dashevo/evo-sdk';
import { broadcastAssetLock, newKey, privateKeyHex, waitForChainLock } from './asset-lock.mjs';
import { INSIGHT_URL, NETWORK, arg, connect, describeError, readState, sleep, writeState } from './lib.mjs';

const { PrivateKey, Transaction } = dashcore;
const run = promisify(execFile);
const tool = new URL('../../target/release/dashfund-donate', import.meta.url).pathname;
const STATE = 'seed-donations';
const SCALE = Number(process.env.SCALE ?? 0.1);
/** What Platform takes from an asset lock that shields to one address, and the lock transaction's own fee. */
const SHIELD_FEE_DUFFS = 164_140;
const LOCK_FEE_DUFFS = 500;
const PROVERS = 3;

const source = readFileSync(new URL('../src/data/samples.ts', import.meta.url), 'utf8');
const samples = JSON.parse(source.slice(source.indexOf('= [') + 2, source.lastIndexOf(']') + 1));
const only = process.env.ONLY?.split(',');

function plan() {
  const donations = [];
  for (const sample of samples) {
    if (only && !only.includes(sample.slug)) continue;
    for (const [amount, text] of sample.donations) {
      donations.push({ slug: sample.slug, address: sample.address, duffs: Math.round(amount * SCALE * 1e8), text, lock: newKey() });
    }
  }
  return donations;
}

async function insight(path, init) {
  const response = await fetch(`${INSIGHT_URL}${path}`, init);
  const body = await response.text();
  if (!response.ok) throw new Error(`insight ${path} failed (${response.status}): ${body.slice(0, 200)}`);
  return body;
}

try {
  let state = readState(STATE);
  if (!state) {
    state = { treasury: newKey(), donations: plan() };
    writeState(STATE, state);
  }
  const save = () => writeState(STATE, state);
  const need = state.donations.reduce((sum, donation) => sum + donation.duffs + SHIELD_FEE_DUFFS + LOCK_FEE_DUFFS, 0) + 100_000;

  if (!state.splitTxid) {
    const funded = arg('--funded');
    if (!funded) {
      console.log(JSON.stringify({ fund: state.treasury.address, dash: Math.ceil(need / 1e6) / 100, donations: state.donations.length }));
      process.exit(0);
    }
    const [txid, vout] = funded.split(':');
    const key = PrivateKey.fromWIF(state.treasury.wif);
    const utxos = JSON.parse(await insight(`/addr/${state.treasury.address}/utxo`));
    const utxo = utxos.find((candidate) => candidate.txid === txid && candidate.vout === Number(vout));
    if (!utxo) throw new Error(`outpoint ${funded} is not an unspent output of the treasury address`);
    const tx = new Transaction()
      .from([{ txId: txid, outputIndex: Number(vout), script: utxo.scriptPubKey, satoshis: utxo.satoshis, address: state.treasury.address }])
      .feePerKb(2000);
    for (const donation of state.donations) tx.to(donation.lock.address, donation.duffs + SHIELD_FEE_DUFFS + LOCK_FEE_DUFFS);
    tx.change(state.treasury.address).sign(key);
    if (utxo.satoshis < need) throw new Error(`the funded output holds ${utxo.satoshis} duffs; ${need} are needed`);
    state.splitTxid = tx.id;
    state.splitRawtx = tx.uncheckedSerialize();
    save();
  }
  // Recorded before sending so a crash cannot split twice; sent again here if it never arrived.
  if (!(await fetch(`${INSIGHT_URL}/tx/${state.splitTxid}`)).ok) {
    if (!state.splitRawtx) throw new Error(`the split ${state.splitTxid} is not on the network and was not kept; fund a new run`);
    await insight('/tx/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rawtx: state.splitRawtx }) });
    console.log(`split broadcast: ${state.splitTxid}`);
    await sleep(4000);
  }

  for (const [index, donation] of state.donations.entries()) {
    // A lock that was accepted can still be dropped before it is mined, so each pending one is looked up again.
    if (donation.done) continue;
    for (;;) {
      try {
        await broadcastAssetLock(donation.lock, `${state.splitTxid}:${index}`, save);
        break;
      } catch (error) {
        // Core relays at most 25 unconfirmed descendants of one transaction: wait for a block.
        if (!/too-long-mempool-chain/.test(describeError(error))) throw error;
        await sleep(30_000);
      }
    }
    await sleep(600);
  }

  const sdk = await connect();
  const protocol = Number((await sdk.system.status())?.version?.protocol?.drive?.current);
  const pending = state.donations.filter((donation) => !donation.done);
  console.log(`${pending.length} donations to send`);

  const send = async (donation) => {
    const height = await waitForChainLock(sdk, donation.lock.txid);
    const args = ['--address', donation.address, '--lock-txid', donation.lock.txid, '--lock-height', String(height), '--lock-duffs', String(donation.lock.creditDuffs), '--protocol', String(protocol)];
    if (donation.text) args.push('--text', donation.text);
    const { stdout } = await run(tool, args, { env: { ...process.env, DASHFUND_LOCK_KEY: privateKeyHex(donation.lock.wif) }, maxBuffer: 16 * 1024 * 1024 });
    const transition = StateTransition.fromHex(stdout.trim());
    let landedEarlier = false;
    try {
      await sdk.stateTransitions.broadcastStateTransition(transition);
    } catch (error) {
      // A re-run after a lost response finds the asset lock used: the first send landed.
      // This run's transition is a different one (fresh randomness), so there is nothing to wait for.
      if (!/already (been )?(consumed|used|completely used)|AssetLock.*Consumed/i.test(describeError(error))) throw error;
      landedEarlier = true;
    }
    if (!landedEarlier) await sdk.stateTransitions.waitForAffectedState(transition);
    donation.done = true;
    save();
    console.log(`sent ${donation.duffs / 1e8} DASH to ${donation.slug}${donation.text ? ` "${donation.text}"` : ''}`);
  };

  const queue = [...pending];
  const failures = [];
  await Promise.all(
    Array.from({ length: PROVERS }, async () => {
      for (let donation = queue.shift(); donation; donation = queue.shift()) {
        await send(donation).catch((error) => failures.push(`${donation.slug}: ${describeError(error)}`));
      }
    }),
  );
  console.log(JSON.stringify({ network: NETWORK, sent: state.donations.filter((donation) => donation.done).length, of: state.donations.length, failures }));
  process.exit(failures.length ? 1 : 0);
} catch (error) {
  console.error('ERROR:', describeError(error));
  process.exit(1);
}
