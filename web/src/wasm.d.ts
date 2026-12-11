declare module '@/wasm/dashfund_view.js' {
  export default function init(input?: unknown): Promise<unknown>;
  export class Donation {
    readonly credits: bigint;
    readonly text: string | undefined;
    readonly reference: Uint8Array | undefined;
    free(): void;
  }
  export class CampaignView {
    constructor(viewingKey: Uint8Array, address: string);
    open(cmx: Uint8Array, nullifier: Uint8Array, encryptedNote: Uint8Array): Donation | undefined;
    free(): void;
  }
  export function isShieldedAddress(text: string, testnet: boolean): boolean;
  export function addressToBytes(text: string): Uint8Array;
  export function addressFromBytes(raw: Uint8Array, testnet: boolean): string;
  export function parseViewingKey(text: string, testnet: boolean): Uint8Array;
  export function formatViewingKey(key: Uint8Array, testnet: boolean): string;
  export function toIncomingViewingKey(key: Uint8Array): Uint8Array;
  export function addressAt(key: Uint8Array, index: number, testnet: boolean): string;
}
