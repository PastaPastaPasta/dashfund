import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import QRCode from 'qrcode';
import { EvoSDK } from '@dashevo/evo-sdk';
import init from './wasm/dashfund_view.js';
import { CONTRACT_ID, CURATOR_ID, NETWORK, TESTNET } from './config.js';
import { formatDash, loadCampaigns, openView, scanDonations } from './lib/dashfund.js';
import { decodeCache, encodeCache, mergeDonations, raised, settleSharedAddresses, toHex } from './lib/tally.js';

const app = document.getElementById('app');
const toastElement = document.getElementById('toast');
const CACHE_KEY = `dashfund:${NETWORK}:${CONTRACT_ID}:donations:v1`;
const KIND_LABEL = { project: 'Project', cause: 'Cause' };

const state = {
  phase: 'loading',
  campaigns: [],
  tallies: new Map(),
};

function h(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value == null || value === false) continue;
    if (name === 'class') element.className = value;
    else if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
    else element.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return element;
}

let toastTimer;
function toast(message) {
  toastElement.textContent = message;
  toastElement.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastElement.classList.remove('show'), 2200);
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function linkedId() {
  return /^#\/f\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(location.hash)?.[1] ?? null;
}

function readCache() {
  try {
    return decodeCache(localStorage.getItem(CACHE_KEY));
  } catch {
    return decodeCache(null);
  }
}

function writeCache(next, fingerprints) {
  const entries = [];
  for (const [id, tally] of state.tallies) {
    if (tally.status === 'ready') entries.push({ id, fingerprint: fingerprints.get(id), donations: tally.donations });
  }
  try {
    localStorage.setItem(CACHE_KEY, encodeCache(next, entries));
  } catch {}
}

async function load() {
  if (!CONTRACT_ID) throw new Error('no contract configured');
  await init();
  const sdk = TESTNET ? EvoSDK.testnetTrusted() : EvoSDK.mainnetTrusted();
  await sdk.connect();

  state.campaigns = settleSharedAddresses(
    await loadCampaigns(sdk, CONTRACT_ID, { testnet: TESTNET, curatorId: CURATOR_ID, linkedId: linkedId() }),
  );

  const cache = readCache();
  const views = new Map();
  const fresh = new Map();
  const fingerprints = new Map();
  for (const campaign of state.campaigns) {
    const view = campaign.duplicate ? null : openView(campaign);
    if (!view) {
      state.tallies.set(campaign.id, { status: 'unverified', donations: [] });
      continue;
    }
    const fingerprint = `${campaign.address}:${toHex(campaign.viewingKey)}`;
    fingerprints.set(campaign.id, fingerprint);
    views.set(campaign.id, view);
    const cached = cache.campaigns.get(campaign.id);
    if (cached?.fingerprint === fingerprint) {
      state.tallies.set(campaign.id, { status: 'pending', donations: cached.donations });
    } else {
      fresh.set(campaign.id, view);
      state.tallies.set(campaign.id, { status: 'pending', donations: [] });
    }
  }
  state.phase = 'ready';
  render();

  try {
    if (fresh.size > 0 && cache.next > 0n) {
      const { donations } = await scanDonations(sdk, fresh, { from: 0n, to: cache.next });
      for (const [id, list] of donations) {
        state.tallies.get(id).donations = mergeDonations(state.tallies.get(id).donations, list);
      }
    }
    const { donations, next } = await scanDonations(sdk, views, { from: cache.next });
    for (const [id, list] of donations) {
      const tally = state.tallies.get(id);
      tally.donations = mergeDonations(tally.donations, list);
      tally.status = 'ready';
    }
    writeCache(next, fingerprints);
  } catch {
    for (const tally of state.tallies.values()) if (tally.status === 'pending') tally.status = 'failed';
  }
  render();
}

function tallyBlock(campaign, { large = false } = {}) {
  const tally = state.tallies.get(campaign.id);
  const amount = h('div', { class: 'tally-amount' });
  const meta = h('div', { class: 'tally-meta' });
  const fill = h('span');
  const block = h('div', { class: 'tally' }, amount, campaign.goal && tally.status !== 'unverified' ? h('div', { class: 'bar' }, fill) : null, meta);

  if (tally.status === 'pending' && tally.donations.length === 0) {
    amount.append(h('span', { class: 'skeleton' }, '0.00 DASH'));
    meta.append(h('span', { class: 'skeleton' }, 'Checking donations'));
    return block;
  }
  if (tally.status === 'unverified') {
    amount.append(h('small', {}, campaign.duplicate ? 'Total not shown' : 'Total not published'));
    meta.append(h('span', { class: 'chip chip-plain' }, 'Not verified'));
    return block;
  }
  if (tally.status === 'failed' && tally.donations.length === 0) {
    amount.append(h('small', {}, 'Could not load donations'));
    meta.append(h('button', { class: 'chip chip-plain', type: 'button', onclick: () => location.reload() }, 'Try again'));
    return block;
  }

  const total = raised(tally.donations);
  amount.append(formatDash(total), ' ', h('small', {}, campaign.goal ? `of ${formatDash(campaign.goal)} DASH` : 'DASH raised'));
  if (campaign.goal) fill.style.width = `${Math.min(100, Number((total * 1000n) / campaign.goal) / 10)}%`;
  const count = tally.donations.length;
  meta.append(
    tally.status === 'failed'
      ? h('span', { class: 'chip chip-caution', title: 'The latest donations could not be loaded' }, 'May be out of date')
      : h('span', { class: 'chip chip-verified', title: 'Anyone can check this total with the published viewing key' }, 'Verified'),
    h('span', {}, count === 1 ? '1 donation' : `${count} donations`),
  );
  if (large && tally.status === 'pending') meta.append(h('span', {}, 'Checking for new ones'));
  return block;
}

function renderHome() {
  const list = h('div', { class: 'list' });
  if (state.phase === 'loading') {
    for (let index = 0; index < 3; index++) {
      list.append(
        h('div', { class: 'row' },
          h('div', {}, h('div', { class: 'row-title' }, h('span', { class: 'skeleton' }, 'Loading fundraiser title')),
            h('p', { class: 'row-summary' }, h('span', { class: 'skeleton' }, 'A short line about what this fundraiser is for.')),
            h('p', { class: 'row-kind' }, h('span', { class: 'skeleton' }, 'Project'))),
          h('div', { class: 'tally' }, h('div', { class: 'tally-amount' }, h('span', { class: 'skeleton' }, '0.00 DASH')),
            h('div', { class: 'tally-meta' }, h('span', { class: 'skeleton' }, 'Checking donations')))),
      );
    }
  } else if (state.phase === 'failed') {
    list.append(h('div', { class: 'notice' }, h('strong', {}, 'Could not reach Dash Platform'),
      'Check your connection and reload the page.'));
  } else {
    const listed = state.campaigns.filter((campaign) => campaign.reviewed !== false && !campaign.duplicate && !campaign.closed);
    if (listed.length === 0) {
      list.append(h('div', { class: 'notice' }, h('strong', {}, 'No fundraisers yet'), 'The first one will appear here.'));
    }
    for (const campaign of listed) {
      list.append(
        h('a', { class: 'row', href: `#/f/${campaign.id}` },
          h('div', {},
            h('div', { class: 'row-title' }, campaign.title),
            h('p', { class: 'row-summary' }, campaign.summary),
            h('p', { class: 'row-kind' }, KIND_LABEL[campaign.kind] ?? 'Fundraiser')),
          tallyBlock(campaign)),
      );
    }
  }
  app.replaceChildren(
    h('section', { class: 'hero' },
      h('h1', {}, 'Private gifts, public totals.'),
      h('p', {}, 'Raise DASH for a project or a cause. Donors stay anonymous, the money goes straight to the organizer, and anyone can check what was raised.')),
    h('h2', { class: 'section-title' }, 'Fundraisers'),
    list,
  );
}

function donateDialog(campaign) {
  const dialog = h('dialog', { 'aria-labelledby': 'donate-title' });
  const qr = h('div', { class: 'qr', role: 'img', 'aria-label': 'QR code of the donation address' });
  QRCode.toString(campaign.address, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).then((svg) => {
    qr.innerHTML = svg;
  });
  const copy = h('button', { class: 'button', type: 'button', autofocus: true, onclick: async () => {
    try {
      await navigator.clipboard.writeText(campaign.address);
      copy.textContent = 'Address copied';
      toast('Address copied');
    } catch {
      toast('Select the address and copy it');
    }
  } }, 'Copy address');
  dialog.append(
    h('div', { class: 'sheet' },
      h('h2', { id: 'donate-title' }, 'Donate privately'),
      h('p', {}, 'Send any amount of DASH to this shielded address from your wallet.'),
      qr,
      h('div', { class: 'address' }, campaign.address),
      h('ol', { class: 'steps' },
        h('li', {}, 'Pay from your shielded balance, so nothing links the gift to you.'),
        h('li', {}, 'Add a short message if you like, up to 32 letters. It is shown on this page.'),
        h('li', {}, 'Your donation appears here about a minute after you send it.')),
      copy,
      h('button', { class: 'button button-quiet', type: 'button', onclick: () => dialog.close() }, 'Close')),
  );
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  document.body.append(dialog);
  dialog.showModal();
}

function ledger(campaign) {
  const tally = state.tallies.get(campaign.id);
  const rows = h('div', { class: 'ledger-rows' });
  if (tally.status === 'unverified') {
    rows.append(h('div', { class: 'ledger-empty' }, campaign.duplicate
      ? 'This address already belongs to another fundraiser, so its donations are not shown here.'
      : 'The organizer has not published a viewing key, so donations to this fundraiser cannot be shown or checked.'));
  } else if (tally.donations.length === 0) {
    rows.append(h('div', { class: 'ledger-empty' },
      tally.status === 'pending' ? h('span', { class: 'skeleton' }, 'Checking donations on Dash Platform')
        : tally.status === 'failed' ? 'Could not load donations. Reload the page to try again.'
          : 'No donations yet. Yours can be the first.'));
  } else {
    for (const donation of tally.donations) {
      const width = 52 + Number(donation.position % 5n) * 12;
      rows.append(
        h('div', { class: 'gift' },
          h('span', { class: 'redacted', style: `width:${width}%`, role: 'img', 'aria-label': 'Anonymous donor' }),
          h('span', { class: donation.text ? 'gift-message' : 'gift-message empty' }, donation.text ?? 'No message'),
          h('span', { class: 'gift-amount' }, `${formatDash(donation.credits)} DASH`)),
      );
    }
  }
  return h('section', { class: 'ledger' },
    h('h2', { class: 'section-title' }, 'Donations'),
    rows,
    tally.status === 'unverified' ? null
      : h('p', { class: 'ledger-key' }, 'Amounts and messages are public. Who gave is not: no one, including the organizer, can see it.'));
}

function renderCampaign(id) {
  const back = h('a', { class: 'back', href: '#/' }, 'All fundraisers');
  if (state.phase === 'loading') {
    app.replaceChildren(back, h('div', { class: 'page' },
      h('div', { class: 'page-main' }, h('h1', {}, h('span', { class: 'skeleton' }, 'Loading fundraiser')),
        h('p', { class: 'lede' }, h('span', { class: 'skeleton' }, 'A short line about what this fundraiser is for.'))),
      h('aside', { class: 'panel' }, h('div', { class: 'tally-amount' }, h('span', { class: 'skeleton' }, '0.00 DASH')),
        h('div', { class: 'tally-meta' }, h('span', { class: 'skeleton' }, 'Checking donations')),
        h('p', { class: 'panel-note' }), h('button', { class: 'button', type: 'button', disabled: true }, 'Donate privately'))));
    return;
  }
  const campaign = state.campaigns.find((candidate) => candidate.id === id);
  if (state.phase === 'failed' || !campaign) {
    app.replaceChildren(back, h('div', { class: 'notice' },
      h('strong', {}, state.phase === 'failed' ? 'Could not reach Dash Platform' : 'Fundraiser not found'),
      state.phase === 'failed' ? 'Check your connection and reload the page.' : 'It may have been removed by its organizer.'));
    return;
  }
  const link = safeUrl(campaign.link);
  const note = campaign.closed ? 'This fundraiser is closed.'
    : campaign.duplicate ? 'This address already belongs to another fundraiser. Check who you are giving to.'
    : campaign.reviewed === false ? 'This fundraiser has not been reviewed. Only give if you know the organizer.'
      : 'Donations go straight to the organizer. Nothing is deducted.';
  app.replaceChildren(
    back,
    h('div', { class: 'page' },
      h('div', { class: 'page-main' },
        h('h1', {}, campaign.title),
        h('p', { class: 'lede' }, campaign.summary),
        h('div', { class: 'story' }, campaign.story),
        link ? h('a', { class: 'story-link', href: link, rel: 'noopener noreferrer', target: '_blank' }, link) : null,
        ledger(campaign)),
      h('aside', { class: 'panel' },
        tallyBlock(campaign, { large: true }),
        h('p', { class: 'panel-note' }, note),
        h('button', { class: 'button', type: 'button', disabled: campaign.closed || campaign.duplicate, onclick: () => donateDialog(campaign) }, 'Donate privately'))),
  );
}

function render() {
  const id = linkedId();
  if (id) renderCampaign(id);
  else renderHome();
}

window.addEventListener('hashchange', () => {
  const id = linkedId();
  if (id && state.phase === 'ready' && !state.campaigns.some((campaign) => campaign.id === id)) {
    location.reload();
    return;
  }
  render();
  window.scrollTo(0, 0);
});

document.getElementById('network').hidden = !TESTNET;
render();
load().catch(() => {
  state.phase = 'failed';
  render();
});
