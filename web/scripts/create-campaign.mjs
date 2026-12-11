/**
 * Creates a campaign document owned by <role>'s identity.
 *
 *   node scripts/create-campaign.mjs <role> <campaign.json>
 *
 * campaign.json: { title, summary, story, kind, address, viewingKey?, messageKey?, goal?, imageUrl?, link? }
 * with `address` as a dash1z/tdash1z string and the keys as hex.
 */
import { readFileSync } from 'node:fs';
import bs58 from 'bs58';
import { Document, PlatformVersion } from '@dashevo/evo-sdk';
import init, { CampaignView, addressToBytes, toIncomingViewingKey } from '../src/wasm/dashfund_view.js';
import { connect, describeError, readState, signerFor, unhex } from './lib.mjs';

const HIGH_KEY_ID = 2;
const [role, file] = process.argv.slice(2);
if (!role || !file) {
  console.error('usage: create-campaign.mjs <role> <campaign.json>');
  process.exit(2);
}

try {
  await init({ module_or_path: readFileSync(new URL('../src/wasm/dashfund_view_bg.wasm', import.meta.url)) });
  const input = JSON.parse(readFileSync(file, 'utf8'));
  const contract = readState('contract');
  const state = readState(role);
  if (!contract?.contractId || !state?.identityId) throw new Error('register the identity and the contract first');

  const data = { title: input.title, summary: input.summary, story: input.story, kind: input.kind, address: addressToBytes(input.address) };
  if (input.viewingKey) {
    data.viewingKey = toIncomingViewingKey(unhex(input.viewingKey));
    new CampaignView(data.viewingKey, input.address).free();
  }
  if (input.messageKey) data.messageKey = unhex(input.messageKey);
  for (const field of ['goal', 'imageUrl', 'link']) if (input[field] !== undefined) data[field] = input[field];
  if (data.goal !== undefined) data.goal = BigInt(data.goal);

  const sdk = await connect();
  const { identityKey, signer } = await signerFor(sdk, state, HIGH_KEY_ID);
  const document = Document.fromObject(
    {
      $formatVersion: '0',
      $id: crypto.getRandomValues(new Uint8Array(32)),
      $ownerId: bs58.decode(state.identityId),
      $dataContractId: bs58.decode(contract.contractId),
      $type: 'campaign',
      $revision: 1n,
      $entropy: crypto.getRandomValues(new Uint8Array(32)),
      ...data,
    },
    PlatformVersion.current(),
  );
  const created = await sdk.documents.create({ document, identityKey, signer });
  const id = (created?.document ?? created)?.id?.toBase58?.() ?? null;
  console.log(JSON.stringify({ campaignId: id }));
  process.exit(0);
} catch (error) {
  console.error('ERROR:', describeError(error));
  process.exit(1);
}
