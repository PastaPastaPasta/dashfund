/** Lists the campaigns of the registered contract with the donations their viewing keys open. */
import { readFileSync } from 'node:fs';
import init from '../src/wasm/dashfund_view.js';
import { formatDash, loadCampaigns, openView, scanDonations } from '../src/lib/dashfund.js';
import { raised, settleSharedAddresses } from '../src/lib/tally.js';
import { NETWORK, connect, describeError, readState } from './lib.mjs';

try {
  await init({ module_or_path: readFileSync(new URL('../src/wasm/dashfund_view_bg.wasm', import.meta.url)) });
  const contractId = process.env.CONTRACT_ID ?? readState('contract')?.contractId;
  if (!contractId) throw new Error('no contract registered; set CONTRACT_ID');
  const sdk = await connect();
  const campaigns = settleSharedAddresses(
    await loadCampaigns(sdk, contractId, { testnet: NETWORK !== 'mainnet', curatorId: process.env.CURATOR_ID ?? null }),
  );
  const views = new Map();
  for (const campaign of campaigns) {
    const view = campaign.duplicate ? null : openView(campaign);
    if (view) views.set(campaign.id, view);
  }
  const started = performance.now();
  const { donations, next } = await scanDonations(sdk, views);
  for (const campaign of campaigns) {
    const list = donations.get(campaign.id);
    console.log(`${campaign.id}  ${campaign.title}`);
    console.log(`  ${campaign.address}`);
    console.log(list ? `  verified: ${formatDash(raised(list))} DASH in ${list.length} donation(s)` : campaign.duplicate ? '  not shown: the address belongs to an earlier fundraiser' : '  not verified (no usable viewing key)');
    for (const donation of list ?? []) {
      const note = donation.text ?? (donation.reference ? `ref ${Buffer.from(donation.reference).toString('hex')}` : '');
      console.log(`    #${donation.position}  ${formatDash(donation.credits)} DASH  ${note}`);
    }
  }
  console.log(`scanned to note ${next} in ${Math.round(performance.now() - started)} ms`);
  process.exit(0);
} catch (error) {
  console.error('ERROR:', describeError(error));
  process.exit(1);
}
