import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

async function authFetch(path: string, init?: RequestInit) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || err.message || `Request failed (${res.status})`);
  }
  return res.json();
}

export interface PendingNeedEventMedia {
  id: string;
  date: string;
  title?: string | null;
  description?: string | null;
  product_name?: string | null;
  donor_name?: string | null;
  home_id: string;
  home_name: string;
  completion_photos: string[];
  completion_videos?: string[];
  media_link?: string | null;
  completion_notes?: string | null;
  event_media_submitted_at?: string | null;
  event_media_approved_at?: string | null;
  media_share_token?: string | null;
}

export interface ApproveNeedEventMediaInput {
  needId: string;
  approvedPhotos?: string[];
  approvedVideos?: string[];
  approveMediaLink?: boolean;
  customMessage?: string;
  autoSend?: boolean;
}

export function usePendingNeedEventMedia() {
  return useQuery({
    queryKey: ['pending-need-event-media'],
    queryFn: async () => {
      const data = await authFetch('/needs/pending-event-media');
      return (data.items || []) as PendingNeedEventMedia[];
    },
  });
}

export function useApprovedNeedEventMediaAwaitingSend() {
  return useQuery({
    queryKey: ['approved-need-event-media'],
    queryFn: async () => {
      const data = await authFetch('/needs/approved-event-media-awaiting-send');
      return (data.items || []) as PendingNeedEventMedia[];
    },
  });
}

export function useSubmitNeedEventMedia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      needId,
      photos,
      mediaLink,
      notes,
    }: {
      needId: string;
      photos: string[];
      mediaLink?: string;
      notes?: string;
    }) =>
      authFetch(`/needs/${needId}/submit-event-media`, {
        method: 'POST',
        body: JSON.stringify({ photos, media_link: mediaLink || '', notes }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['needs'] });
      qc.invalidateQueries({ queryKey: ['donations'] });
      qc.invalidateQueries({ queryKey: ['pending-need-event-media'] });
      toast.success('Event media submitted for admin review');
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to save event media');
    },
  });
}

export function useApproveNeedEventMedia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: string | ApproveNeedEventMediaInput) => {
      const payload = typeof input === 'string' ? { needId: input } : input;
      return authFetch(`/needs/${payload.needId}/approve-event-media`, {
        method: 'POST',
        body: JSON.stringify({
          approvedPhotos: payload.approvedPhotos,
          approvedVideos: payload.approvedVideos,
          approveMediaLink: payload.approveMediaLink,
          customMessage: payload.customMessage,
          autoSend: payload.autoSend ?? true,
        }),
      });
    },
    onSuccess: (data: { auto_sent?: boolean; emailSent?: boolean; whatsappSent?: boolean }) => {
      qc.invalidateQueries({ queryKey: ['pending-need-event-media'] });
      qc.invalidateQueries({ queryKey: ['approved-need-event-media'] });
      qc.invalidateQueries({ queryKey: ['needs'] });
      if (data?.auto_sent) {
        const channels = [data.whatsappSent ? 'WhatsApp' : null, data.emailSent ? 'Email' : null].filter(Boolean);
        toast.success(
          channels.length
            ? `Approved and sent to donor(s) via ${channels.join(' & ')}`
            : 'Approved and shared with donor(s)',
        );
      } else {
        toast.success('Event media approved — visible to donors');
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useRejectNeedEventMedia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ needId, notes }: { needId: string; notes?: string }) =>
      authFetch(`/needs/${needId}/reject-event-media`, {
        method: 'POST',
        body: JSON.stringify({ notes }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pending-need-event-media'] });
      qc.invalidateQueries({ queryKey: ['needs'] });
      toast.success('Event media rejected — staff notified to re-upload');
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useSendNeedEventMedia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ needId, customMessage }: { needId: string; customMessage?: string }) =>
      authFetch(`/needs/${needId}/send-event-media`, {
        method: 'POST',
        body: JSON.stringify({ customMessage }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pending-need-event-media'] });
      qc.invalidateQueries({ queryKey: ['approved-need-event-media'] });
      qc.invalidateQueries({ queryKey: ['needs'] });
      toast.success('Event media sent to donor');
    },
    onError: (e: Error) => toast.error(e.message),
  });
}
