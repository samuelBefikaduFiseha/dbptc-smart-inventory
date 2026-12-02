import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, setCsrfToken } from '@/lib/api';

export type Permission = string;

export interface Profile {
  id: number;
  username: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  lastLoginAt: string | null;
  mustChangePassword: boolean;
  createdAt: string;
  role: { id: number; code: 'ADMIN' | 'STOREKEEPER' | 'DEPARTMENT_HEAD' | 'AUDITOR' | string; name: string };
  department: { id: number; code: string; name: string } | null;
  staff: { id: number; staffNumber: string; position: string | null } | null;
  permissions: Permission[];
}

export const meKey = ['auth', 'me'] as const;

/** Current user, or null when signed out. Never throws for 401. */
export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: async () => {
      try {
        return await api.get<Profile>('/auth/me');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
  });
}

/** Permission helpers. UI hiding only — the API enforces the same rules. */
export function useAuth() {
  const { data: user, isLoading, error, refetch } = useMe();
  const perms = new Set(user?.permissions ?? []);
  return {
    user: user ?? null,
    isLoading,
    error,
    refetch,
    can: (...codes: Permission[]) => codes.some((c) => perms.has(c)),
    canAll: (...codes: Permission[]) => codes.every((c) => perms.has(c)),
  };
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { username: string; password: string }) =>
      api.post<{ user: Profile; csrfToken: string }>('/auth/login', input),
    onSuccess: ({ user, csrfToken }) => {
      setCsrfToken(csrfToken);
      qc.clear();
      qc.setQueryData(meKey, user);
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>('/auth/logout'),
    onSettled: () => {
      setCsrfToken(null);
      qc.clear();
      qc.setQueryData(meKey, null);
    },
  });
}

export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) => api.post<{ message: string }>('/auth/change-password', input),
    onSuccess: () => qc.invalidateQueries({ queryKey: meKey }),
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { fullName: string; email: string; phone: string }) => api.patch<Profile>('/auth/profile', input),
    onSuccess: (user) => qc.setQueryData(meKey, user),
  });
}
