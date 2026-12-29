import { readFileSync, writeFileSync, mkdirSync, existsSync, realpathSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { homedir } from 'node:os';
import { EvoSDK, IdentitySigner, StateTransition } from '@dashevo/evo-sdk';

export const NETWORK = process.env.NETWORK ?? 'testnet';
if (!['testnet', 'mainnet'].includes(NETWORK)) throw new Error(`NETWORK must be testnet or mainnet, got ${NETWORK}`);

export const INSIGHT_URL = (process.env.INSIGHT_URL ?? {
  testnet: 'https://insight.testnet.networks.dash.org/insight-api',
  mainnet: 'https://insight.dash.org/insight-api',
}[NETWORK]).replace(/\/$/, '');

export const STATE_DIR = process.env.DASHFUND_STATE_DIR ?? `${homedir()}/.local/share/dashfund`;

export function statePath(name) {
  return `${STATE_DIR}/${NETWORK}-${name}.json`;
}

export function readState(name) {
  const path = statePath(name);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

export function writeState(name, value) {
  const path = statePath(name);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  // A state file may be a link into a secret store: replace what it points to, not the link.
  const target = existsSync(path) ? realpathSync(path) : path;
  const draft = `${target}.${process.pid}.tmp`;
  writeFileSync(draft, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  renameSync(draft, target);
  return path;
}

export async function connect() {
  const sdk = NETWORK === 'mainnet' ? EvoSDK.mainnetTrusted() : EvoSDK.testnetTrusted();
  await sdk.connect();
  return sdk;
}

export async function signerFor(sdk, identityFile, keyId) {
  const identity = await sdk.identities.fetch(identityFile.identityId);
  if (!identity) throw new Error(`identity ${identityFile.identityId} not found on ${NETWORK}`);
  const key = identityFile.keys.find((candidate) => candidate.id === keyId);
  if (!key) throw new Error(`identity file has no key ${keyId}`);
  const identityKey = identity.getPublicKeyById(keyId);
  if (!identityKey) throw new Error(`identity ${identityFile.identityId} has no key ${keyId}`);
  const signer = new IdentitySigner();
  signer.addKeyFromWif(key.wif);
  return { identity, identityKey, signer };
}

export function arg(name) {
  const index = process.argv.indexOf(name);
  return index > -1 ? process.argv[index + 1] : undefined;
}

export function describeError(error) {
  const parts = [];
  for (const field of ['message', 'name', 'code']) if (error?.[field] !== undefined) parts.push(`${field}=${error[field]}`);
  try { parts.push(`json=${JSON.stringify(error)}`); } catch {}
  return (parts.join(' | ') || String(error)).replace(/\b[c9XY7][1-9A-HJ-NP-Za-km-z]{50,51}\b/g, '<redacted-key>');
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const hex = (bytes) => Buffer.from(bytes).toString('hex');
export const unhex = (text) => Uint8Array.from(Buffer.from(text, 'hex'));

export function readSamples() {
  const source = readFileSync(new URL('../src/data/samples.ts', import.meta.url), 'utf8');
  return JSON.parse(source.slice(source.indexOf('= [') + 2, source.lastIndexOf(']') + 1));
}

export async function launchBrowser() {
  const { chromium } = await import('playwright-core');
  return chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
}

export async function signInWithKey(page, state, { waitFor = '.account-trigger', timeout = 120_000 } = {}) {
  if (!(await page.locator('dialog[open]').count())) {
    await page.locator('header').getByRole('button', { name: 'Sign in', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Other ways to sign in' }).click();
  await page.getByLabel('Identity ID').fill(state.identityId);
  await page.getByLabel('High-level authentication key').fill(state.keys.find((entry) => entry.id === 2).wif);
  await page.getByRole('button', { name: 'Sign in with this key' }).click();
  await page.waitForSelector(waitFor, { timeout });
}

export async function broadcastShieldedTransition(sdk, transitionHex) {
  const transition = StateTransition.fromHex(transitionHex);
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
}
