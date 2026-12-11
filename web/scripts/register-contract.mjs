/**
 * Registers contract/dashfund.contract.json, owned by the identity of <role>.
 *
 *   node scripts/register-contract.mjs <role> [--dry-run | --update]
 *
 * --dry-run builds and checks the contract locally and sends nothing.
 * --update publishes the file as the next version of the contract already registered.
 */
import { readFileSync } from 'node:fs';
import { DataContract, PlatformVersion } from '@dashevo/evo-sdk';
import { connect, describeError, readState, signerFor, writeState } from './lib.mjs';

const CRITICAL_KEY_ID = 1;
const source = JSON.parse(readFileSync(new URL('../../contract/dashfund.contract.json', import.meta.url), 'utf8'));
const role = process.argv[2];
const dryRun = process.argv.includes('--dry-run');
const update = process.argv.includes('--update');
if (!role || role.startsWith('--')) {
  console.error('usage: register-contract.mjs <role> [--dry-run | --update]');
  process.exit(2);
}

function build(ownerId, nonce, platformVersion) {
  const id = DataContract.generateId(ownerId, nonce).toBase58();
  return DataContract.fromJSON(
    { $formatVersion: '1', id, ownerId, version: 1, config: source.config, documentSchemas: source.documentSchemas },
    true,
    platformVersion,
  );
}

try {
  const sdk = await connect();
  const networkVersion = Number((await sdk.system.status())?.version?.protocol?.drive?.current ?? 0);
  const protocolVersion = Math.max(sdk.version(), networkVersion);
  const platformVersion = new PlatformVersion(protocolVersion);
  console.log(`protocol version ${protocolVersion}`);
  const state = readState(role);

  if (dryRun) {
    const contract = build(state?.identityId ?? '11111111111111111111111111111111', 1n, platformVersion);
    console.log(`contract builds: ${Object.keys(source.documentSchemas).join(', ')} (id would be ${contract.id.toBase58()} at nonce 1)`);
    process.exit(0);
  }

  if (!state?.identityId) throw new Error(`no registered identity for role ${role}`);
  const { identityKey, signer } = await signerFor(sdk, state, CRITICAL_KEY_ID);
  if (update) {
    const registered = readState('contract');
    if (!registered?.contractId) throw new Error('no contract registered to update');
    const current = await sdk.contracts.fetch(registered.contractId);
    if (!current) throw new Error(`contract ${registered.contractId} not found`);
    const version = Number(current.version) + 1;
    const dataContract = DataContract.fromJSON(
      { $formatVersion: '1', id: registered.contractId, ownerId: state.identityId, version, config: source.config, documentSchemas: source.documentSchemas },
      true,
      platformVersion,
    );
    await sdk.contracts.update({ dataContract, identityKey, signer });
    writeState('contract', { ...registered, version, protocolVersion });
    console.log(JSON.stringify({ contractId: registered.contractId, version }));
    process.exit(0);
  }
  const nonce = ((await sdk.identities.nonce(state.identityId)) ?? 0n) + 1n;
  const dataContract = build(state.identityId, nonce, platformVersion);
  const published = await sdk.contracts.publish({ dataContract, identityKey, signer });
  const contractId = published.id.toBase58();
  writeState('contract', { contractId, ownerId: state.identityId, protocolVersion });
  console.log(JSON.stringify({ contractId }));
  process.exit(0);
} catch (error) {
  console.error('ERROR:', describeError(error));
  process.exit(1);
}
