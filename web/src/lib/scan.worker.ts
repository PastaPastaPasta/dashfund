import init, { CampaignView } from '@/wasm/dashfund_view.js';
import { openWith, type ScanReply, type ScanRequest } from './scan';

const scope = self as unknown as { onmessage: ((event: MessageEvent<ScanRequest>) => void) | null; postMessage(reply: ScanReply): void };
const ready = init();
const views = new Map<string, CampaignView>();

scope.onmessage = async ({ data }) => {
  try {
    await ready;
    const wanted = new Map<string, CampaignView>();
    for (const view of data.views) {
      let known = views.get(view.fingerprint);
      if (!known) {
        known = new CampaignView(view.key, view.address);
        views.set(view.fingerprint, known);
      }
      wanted.set(view.id, known);
    }
    scope.postMessage({ job: data.job, found: openWith(wanted, data.notes, data.base) });
  } catch (error) {
    scope.postMessage({ job: data.job, error: error instanceof Error ? error.message : String(error) });
  }
};
