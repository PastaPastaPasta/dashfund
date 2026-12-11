/** Lists the campaigns of the registered contract with the donations their viewing keys open. */
import { readFileSync } from 'node:fs';
import init from '../src/wasm/dashfund_view.js';
import { formatDash, listCampaigns, openView, scanDonations } from '../src/lib/dashfund.js';
import { NETWORK, connect, describeError, readState } from './lib.mjs';

try {
  await init({ module_or_path: readFileSync(new URL('../src/wasm/dashfund_view_bg.wasm', import.meta.url)) });
  const contractId = process.env.CONTRACT_ID ?? readState('contract')?.contractId;
  if (!contractId) throw new Error('no contract registered; set CONTRACT_ID');
  const sdk = await connect();
  const campaigns = await listCampaigns(sdk, contractId, { testnet: NETWORK !== 'mainnet' });
  const views = new Map();
  for (const campaign of campaigns) {
    const view = openView(campaign);
    if (view) views.set(campaign.id, view);
  }
  const started = performance.now();
  const { donations, next } = await scanDonations(sdk, views);
  for (const campaign of campaigns) {
    const list = donations.get(campaign.id);
    const raised = (list ?? []).reduce((sum, donation) => sum + donation.credits, 0n);
    console.log(`${campaign.id}  ${campaign.title}`);
    console.log(`  ${campaign.address}`);
    console.log(list ? `  verified: ${formatDash(raised)} DASH in ${list.length} donation(s)` : '  not verified (no usable viewing key)');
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
