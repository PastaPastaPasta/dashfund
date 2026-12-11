import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { source } from './index';
import { recallCover, recallList, rememberCover, rememberList } from './remembered';
import { tallyStore } from './tallies';
import type { Campaign, Organizer } from './types';

/** The fundraisers on show (and `linkedId`, when it is another), with their donations being found. */
export function useCampaigns(linkedId?: string) {
  const query = useQuery({
    queryKey: ['campaigns', linkedId ?? null],
    queryFn: async () => {
      const list = await source.listCampaigns(linkedId);
      if (!linkedId) rememberList(list);
      return list;
    },
    initialData: () => (linkedId ? undefined : recallList()),
    initialDataUpdatedAt: 0,
    staleTime: 60_000,
  });
  useEffect(() => {
    if (query.data) void tallyStore.track(query.data.campaigns);
  }, [query.data]);
  return query;
}

/** `checked` is false while the fundraiser on screen is the copy this browser remembered, not yet read again. */
export function useCampaign(id: string | undefined): { campaign: Campaign | null; state: 'loading' | 'failed' | 'missing' | 'ready'; checked: boolean; retry(): void } {
  const all = useCampaigns();
  const known = all.data?.campaigns.find((campaign) => campaign.id === id) ?? null;
  const linked = useCampaigns(known || !id || all.isPending ? undefined : id);
  const campaign = known ?? linked.data?.campaigns.find((candidate) => candidate.id === id) ?? null;
  const active = known ? all : linked;
  const state = campaign ? 'ready' : active.isError ? 'failed' : active.isPending || (all.isSuccess && linked.isPending && !known) ? 'loading' : 'missing';
  return { campaign, state, checked: active.dataUpdatedAt > 0, retry: () => void active.refetch() };
}

/** Null while the name is being looked up. */
export function useOrganizer(identityId: string | undefined): Organizer | null {
  const query = useQuery({
    queryKey: ['organizer', identityId],
    queryFn: () => source.organizer(identityId!),
    enabled: Boolean(identityId),
    staleTime: 600_000,
  });
  return query.data ?? (query.isError && identityId ? { identityId, name: null } : null);
}

/** A URL for a fundraiser's cover picture, or null while it loads or when it has none. */
export function useCover(campaign: Pick<Campaign, 'ownerId' | 'cover'> | null): { url: string | null; settled: boolean } {
  const cover = campaign?.cover ?? null;
  const query = useQuery({
    queryKey: ['cover', campaign?.ownerId, cover?.group, cover?.chunks],
    queryFn: async () => {
      const { ownerId } = campaign!;
      const { group, chunks } = cover!;
      const remembered = await recallCover(ownerId, group, chunks);
      if (remembered) return remembered;
      const bytes = await source.cover(ownerId, group, chunks);
      if (bytes) void rememberCover(ownerId, group, chunks, bytes);
      return bytes;
    },
    enabled: Boolean(campaign && cover),
    staleTime: Infinity,
    gcTime: Infinity,
    // Pieces stored a moment ago may not be on the node that answered: ask a few more times.
    refetchInterval: (state) => (state.state.data === null && state.state.dataUpdateCount < 4 ? 5000 : false),
  });
  const bytes = query.data ?? null;
  const url = useObjectUrl(bytes);
  return { url, settled: !cover || query.isSuccess || query.isError };
}

function useObjectUrl(bytes: Uint8Array | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!bytes) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/webp' }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [bytes]);
  return url;
}

export function useRefreshCampaigns(): () => Promise<void> {
  const client = useQueryClient();
  return useMemo(() => async () => {
    await client.invalidateQueries({ queryKey: ['campaigns'] });
    await client.invalidateQueries({ queryKey: ['own'] });
    await client.invalidateQueries({ queryKey: ['review'] });
  }, [client]);
}
