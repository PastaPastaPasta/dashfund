const env = import.meta.env;

export const NETWORK = env.VITE_NETWORK === 'mainnet' ? 'mainnet' : 'testnet';
export const TESTNET = NETWORK !== 'mainnet';
export const CONTRACT_ID = env.VITE_CONTRACT_ID ?? '8Bgs9c37RNunGCxcYpyg7c2qysAW68TtfYgQkBVpRThj';
/** Identity whose approvals mark a fundraiser as reviewed. Without one, every fundraiser is listed. */
export const CURATOR_ID = env.VITE_CURATOR_ID ?? null;
