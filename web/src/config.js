const env = import.meta.env;

export const NETWORK = env.VITE_NETWORK === 'mainnet' ? 'mainnet' : 'testnet';
export const TESTNET = NETWORK !== 'mainnet';
const TESTNET_CONTRACT_ID = 'ofVrdxtg91EFW6hCDV8kTQXbhR2g97DiN7yiwPhQyKw';
export const CONTRACT_ID = env.VITE_CONTRACT_ID ?? (TESTNET ? TESTNET_CONTRACT_ID : null);
/** Identity whose approvals mark a fundraiser as reviewed. Without one, every fundraiser is listed. */
const TESTNET_CURATOR_ID = 'Ba2uqvWRtm74TWnYQJAEj472xtZ4JwMBEjJwWnBsMKm7';
export const CURATOR_ID = env.VITE_CURATOR_ID ?? (TESTNET ? TESTNET_CURATOR_ID : null);
