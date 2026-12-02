import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface PublicSettings {
  collegeName: string;
  collegeNameAmharic: string;
  shortName: string;
  logoUrl: string | null;
  academicYear: { ethiopian: string; gregorianLabel: string };
}

export interface Settings {
  college: {
    name: string;
    nameAmharic: string;
    shortName: string;
    logoPath: string | null;
    address: string;
    phone: string;
    email: string;
    website: string;
  };
  application: { publicUrl: string; assetCodePrefix: string };
  academicYear: { ethiopian: string; gregorianLabel: string };
  reports: { headerSubtitle: string; footerNote: string };
  qrLabels: { widthMm: number; heightMm: number; columns: number; gapMm: number };
  notifications: { lowStockEnabled: boolean; overdueReturnsEnabled: boolean; requestUpdatesEnabled: boolean };
}

export const publicSettingsQuery = queryOptions({
  queryKey: ['settings', 'public'],
  queryFn: () => api.get<PublicSettings>('/settings/public'),
  staleTime: 10 * 60_000,
});

export function useSettings() {
  return useQuery({ queryKey: ['settings', 'all'], queryFn: () => api.get<Settings>('/settings') });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Settings>) => api.patch<Settings>('/settings', patch),
    onSuccess: (data) => {
      qc.setQueryData(['settings', 'all'], data);
      void qc.invalidateQueries({ queryKey: ['settings', 'public'] });
    },
  });
}
