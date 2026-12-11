import { readFile } from 'node:fs/promises';
import { EvoSDK } from '@dashevo/evo-sdk';
import init, { CampaignView, addressAt } from '../src/wasm/dashfund_view.js';

const network = process.argv[2] ?? 'mainnet';
const chunk = Number(process.argv[3] ?? 2048);
await init({ module_or_path: await readFile(new URL('../src/wasm/dashfund_view_bg.wasm', import.meta.url)) });

const key = Uint8Array.from(Buffer.from(process.env.VIEW_KEY ?? '', 'hex'));
const address = process.env.ADDRESS ?? addressAt(key, 1, network !== 'mainnet');
const view = new CampaignView(key, address);

const sdk = network === 'mainnet' ? EvoSDK.mainnetTrusted() : EvoSDK.testnetTrusted();
await sdk.connect();

let position = 0n, fetchMs = 0, openMs = 0, hits = 0, total = 0n;
for (;;) {
  let t = performance.now();
  const notes = await sdk.shielded.encryptedNotes(position, chunk);
  fetchMs += performance.now() - t;
  t = performance.now();
  for (const note of notes) {
    const donation = view.open(note.cmx, note.nullifier, note.encryptedNote);
    if (donation) { hits++; total += donation.credits; console.log(position, donation.credits, donation.text ?? donation.reference ?? ''); }
  }
  openMs += performance.now() - t;
  position += BigInt(notes.length);
  if (notes.length < chunk) break;
}
console.log(JSON.stringify({ network, notes: Number(position), hits, credits: total.toString(), fetchMs: Math.round(fetchMs), openMs: Math.round(openMs) }));
process.exit(0);
