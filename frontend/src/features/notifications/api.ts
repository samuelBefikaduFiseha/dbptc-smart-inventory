import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type PageMeta } from '@/lib/api';

export interface AppNotification {
  id: number;
  type: string;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

const POLL_MS = 60_000;

export function useUnreadCount() {
  return useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: () => api.get<{ unread: number }>('/notifications/unread-count'),
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
}

export function useNotifications(query: { page: number; pageSize: number; unread?: boolean }, enabled = true) {
  return useQuery({
    queryKey: ['notifications', 'list', query],
    queryFn: () => api.page<AppNotification>('/notifications', { ...query, unread: query.unread ? 'true' : undefined }) as Promise<{ data: AppNotification[]; meta: PageMeta & { unread: number } }>,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useNotificationMutations() {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: ['notifications'] });
  return {
    markRead: useMutation({ mutationFn: (id: number) => api.post(`/notifications/${id}/read`), onSuccess: refresh }),
    markAll: useMutation({ mutationFn: () => api.post('/notifications/read-all'), onSuccess: refresh }),
  };
}
