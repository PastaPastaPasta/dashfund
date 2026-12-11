/**
 * Donates to a shielded address straight from Core funds, through an asset lock. The amount
 * and the funding transaction are public, so this is the non-private way to give; it exists
 * to exercise a campaign end to end without a shielded wallet.
 *
 *   node scripts/donate-from-core.mjs <name> <address> [--text <memo>]   # prints the address to fund
 *   node scripts/donate-from-core.mjs <name> <address> [--text <memo>] --funded <txid>:<vout>
 */
import { execFileSync } from 'node:child_process';
import { StateTransition } from '@dashevo/evo-sdk';
import { broadcastAssetLock, newKey, privateKeyHex, waitForChainLock } from './asset-lock.mjs';
import { arg, connect, describeError, readState, statePath, writeState } from './lib.mjs';

const [name, address] = process.argv.slice(2);
if (!name || !address || name.startsWith('--') || address.startsWith('--')) {
  console.error('usage: donate-from-core.mjs <name> <address> [--text <memo>] [--funded <txid>:<vout>]');
  process.exit(2);
}
const role = `donation-${name}`;
const tool = new URL('../../target/release/dashfund-donate', import.meta.url).pathname;

try {
  let state = readState(role);
  if (!state) {
    state = { role, address, text: arg('--text') ?? null, assetLock: newKey() };
    writeState(role, state);
    console.log(`created ${statePath(role)}`);
  }
  if (state.done) throw new Error(`donation ${name} was already sent`);
  if (state.address !== address || (arg('--text') ?? null) !== (state.text ?? null)) {
    throw new Error(`donation ${name} was started for another address or message; use a new name`);
  }
  const save = () => writeState(role, state);
  const funded = arg('--funded');
  if (!state.assetLock.broadcast) {
    if (!funded) {
      console.log(`fund this address, then re-run with --funded <txid>:<vout>:\n${state.assetLock.address}`);
      process.exit(0);
    }
    await broadcastAssetLock(state.assetLock, funded, save);
  }
  const sdk = await connect();
  const height = await waitForChainLock(sdk, state.assetLock.txid);
  const protocol = Number((await sdk.system.status())?.version?.protocol?.drive?.current);
  const args = [
    '--address', state.address,
    '--lock-txid', state.assetLock.txid,
    '--lock-height', String(height),
    '--lock-duffs', String(state.assetLock.creditDuffs),
    '--protocol', String(protocol),
  ];
  if (state.text) args.push('--text', state.text);
  const transitionHex = execFileSync(tool, args, {
    env: { ...process.env, DASHFUND_LOCK_KEY: privateKeyHex(state.assetLock.wif) },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 16 * 1024 * 1024,
  }).trim();
  console.log(`broadcasting a ${transitionHex.length / 2} byte transition`);
  const transition = StateTransition.fromHex(transitionHex);
  let landedEarlier = false;
  try {
    await sdk.stateTransitions.broadcastStateTransition(transition);
  } catch (error) {
    // A re-run after a lost response finds the asset lock consumed: the first broadcast landed.
    // This run's transition is a different one (fresh randomness), so there is nothing to wait for.
    if (!/already (been )?(consumed|used|completely used)|AssetLock.*Consumed/i.test(describeError(error))) throw error;
    landedEarlier = true;
  }
  if (!landedEarlier) await sdk.stateTransitions.waitForAffectedState(transition);
  state.done = true;
  save();
  console.log(JSON.stringify({ donated: true, address: state.address }));
  process.exit(0);
} catch (error) {
  console.error('ERROR:', describeError(error));
  process.exit(1);
}
