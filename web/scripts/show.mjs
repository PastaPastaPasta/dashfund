/**
 * Lists the fundraisers of the registered contract with what their viewing keys open, read
 * straight from the chain: node scripts/show.mjs
 */
import { readFileSync } from 'node:fs';
import init, { CampaignView, addressFromBytes } from '../src/wasm/dashfund_view.js';
import { NETWORK, connect, describeError, readState } from './lib.mjs';

const CHUNK = 2048;
const bytes = (value) => (value instanceof Uint8Array ? value : Array.isArray(value) ? Uint8Array.from(value) : null);
const dash = (credits) => (Number(credits) / 1e11).toFixed(4);

try {
  await init({ module_or_path: readFileSync(new URL('../src/wasm/dashfund_view_bg.wasm', import.meta.url)) });
  const contractId = process.env.CONTRACT_ID ?? readState('contract')?.contractId;
  const curatorId = process.env.CURATOR_ID ?? readState('deployer')?.identityId;
  if (!contractId) throw new Error('no contract registered; set CONTRACT_ID');
  const sdk = await connect();
  const testnet = NETWORK !== 'mainnet';
  const documents = [...(await sdk.documents.query({ dataContractId: contractId, documentTypeName: 'campaign', limit: 100 })).values()].filter(Boolean);
  const approvals = curatorId
    ? [...(await sdk.documents.query({ dataContractId: contractId, documentTypeName: 'approval', where: [['$ownerId', '==', curatorId]], orderBy: [['campaignId', 'asc']], limit: 100 })).values()].filter(Boolean)
    : [];
  const approved = new Map(approvals.map((document) => [Buffer.from(bytes(document.toObject().campaignId)).toString('hex'), Number(document.toObject().revision)]));

  const campaigns = documents.map((document) => {
    const object = document.toObject();
    const address = addressFromBytes(bytes(object.address), testnet);
    const key = bytes(object.viewingKey);
    let view = null;
    try {
      view = key ? new CampaignView(key, address) : null;
    } catch {}
    return { id: document.id.toBase58(), title: object.title, address, view, donations: [], review: approved.get(document.id.toHex()), revision: Number(document.revision ?? 1) };
  });

  let position = 0n;
  for (;;) {
    const notes = await sdk.shielded.encryptedNotes(position, CHUNK);
    notes.forEach((note, offset) => {
      for (const campaign of campaigns) {
        const donation = campaign.view?.open(note.cmx, note.nullifier, note.encryptedNote);
        if (donation) campaign.donations.push({ position: position + BigInt(offset), credits: donation.credits, text: donation.text });
      }
    });
    position += BigInt(notes.length);
    if (notes.length < CHUNK) break;
  }

  for (const campaign of campaigns) {
    const total = campaign.donations.reduce((sum, donation) => sum + donation.credits, 0n);
    const review = campaign.review === undefined ? 'not reviewed' : campaign.review === campaign.revision ? 'reviewed' : 'review out of date';
    console.log(`${campaign.id}  ${campaign.title}  [${review}]`);
    console.log(campaign.view ? `  ${dash(total)} DASH in ${campaign.donations.length} donation(s)` : '  no usable viewing key');
    if (process.argv.includes('--donations')) for (const donation of campaign.donations) console.log(`    #${donation.position}  ${dash(donation.credits)}  ${donation.text ?? ''}`);
  }
  console.log(`${campaigns.length} fundraisers, ${position} notes in the pool`);
  process.exit(0);
} catch (error) {
  console.error('ERROR:', describeError(error));
  process.exit(1);
}
