const env = import.meta.env;

export type NetworkName = 'testnet' | 'mainnet';

export const NETWORK: NetworkName = env.VITE_NETWORK === 'mainnet' ? 'mainnet' : 'testnet';
export const TESTNET = NETWORK !== 'mainnet';

/** In-memory sample data instead of Dash Platform: for design work and browser tests. */
export const FIXTURE = import.meta.env.VITE_FIXTURE === '1';

const TESTNET_DEFAULTS = {
  contractId: '5xZgKsjeqK1f8cRgwZa5bF3hC1TakDC8CFff72JidVnE',
  curatorId: 'Ba2uqvWRtm74TWnYQJAEj472xtZ4JwMBEjJwWnBsMKm7',
};

export const CONTRACT_ID: string | null = env.VITE_CONTRACT_ID ?? (TESTNET ? TESTNET_DEFAULTS.contractId : null);
/** The identity whose approvals mark a fundraiser as reviewed. */
export const CURATOR_ID: string | null = env.VITE_CURATOR_ID ?? (TESTNET ? TESTNET_DEFAULTS.curatorId : null);
/** Where reports go when the reader is not signed in. */
export const CONTACT_EMAIL: string | null = env.VITE_CONTACT_EMAIL ?? null;
/** A public Platform explorer, used only to date donations. Empty turns dating off. */
export const EXPLORER_URL: string | null =
  env.VITE_EXPLORER_URL === ''
    ? null
    : (env.VITE_EXPLORER_URL ?? (TESTNET ? 'https://testnet.platform-explorer.pshenmic.dev' : 'https://platform-explorer.pshenmic.dev'));
export const SOURCE_URL: string | null = env.VITE_SOURCE_URL ?? null;

export const APP_NAME = 'Dashfund';
export const CREDITS_PER_DASH = 100_000_000_000n;
