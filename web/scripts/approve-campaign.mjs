/**
 * Records that <role>'s identity, the curator, reviewed a campaign as it is now: its address
 * and revision. Editing the campaign afterwards voids the approval.
 *
 *   node scripts/approve-campaign.mjs <role> <campaignId> [--ownership-checked]
 */
import bs58 from 'bs58';
import { Document, PlatformVersion } from '@dashevo/evo-sdk';
import { connect, describeError, readState, signerFor } from './lib.mjs';

const HIGH_KEY_ID = 2;
const [role, campaignId] = process.argv.slice(2);
if (!role || !campaignId) {
  console.error('usage: approve-campaign.mjs <role> <campaignId> [--ownership-checked]');
  process.exit(2);
}

try {
  const contract = readState('contract');
  const state = readState(role);
  if (!contract?.contractId || !state?.identityId) throw new Error('register the identity and the contract first');
  const sdk = await connect();
  const campaign = await sdk.documents.get(contract.contractId, 'campaign', campaignId);
  if (!campaign) throw new Error(`campaign ${campaignId} not found`);
  const address = campaign.toObject().address;
  const { identityKey, signer } = await signerFor(sdk, state, HIGH_KEY_ID);
  const document = Document.fromObject(
    {
      $formatVersion: '0',
      $id: crypto.getRandomValues(new Uint8Array(32)),
      $ownerId: bs58.decode(state.identityId),
      $dataContractId: bs58.decode(contract.contractId),
      $type: 'approval',
      $revision: 1n,
      $entropy: crypto.getRandomValues(new Uint8Array(32)),
      campaignId: bs58.decode(campaignId),
      address: address instanceof Uint8Array ? address : Uint8Array.from(address),
      revision: BigInt(campaign.revision ?? 1),
      ownershipChecked: process.argv.includes('--ownership-checked'),
    },
    PlatformVersion.current(),
  );
  await sdk.documents.create({ document, identityKey, signer });
  console.log(JSON.stringify({ approved: campaignId, revision: Number(campaign.revision ?? 1) }));
  process.exit(0);
} catch (error) {
  console.error('ERROR:', describeError(error));
  process.exit(1);
}
