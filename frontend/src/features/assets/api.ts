import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Query } from '@/lib/api';

export type AssetStatus = 'AVAILABLE' | 'ISSUED' | 'UNDER_MAINTENANCE' | 'MISSING' | 'DISPOSED';
export type AssetCondition = 'NEW' | 'GOOD' | 'FAIR' | 'DAMAGED' | 'UNSERVICEABLE';

interface Ref {
  id: number;
  code: string;
  name: string;
}

export interface Asset {
  id: number;
  assetCode: string;
  /** Only present for users who may print QR labels. */
  qrToken?: string;
  name: string;
  description: string | null;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  acquisitionDate: string | null;
  acquisitionPrice: string;
  warrantyExpiry: string | null;
  condition: AssetCondition;
  status: AssetStatus;
  notes: string | null;
  isArchived: boolean;
  archivedAt: string | null;
  photoUrl: string | null;
  createdAt: string;
  updatedAt: string;
  categoryId: number;
  departmentId: number;
  locationId: number | null;
  supplierId: number | null;
  custodianId: number | null;
  category: Ref;
  department: Ref;
  location: (Ref & { building: string | null; room: string | null }) | null;
  supplier: Ref | null;
  custodian: { id: number; staffNumber: string; fullName: string } | null;
  registeredBy: { id: number; username: string; fullName: string };
}

export interface AssetDetail extends Asset {
  activeAssignment: {
    id: number;
    assignmentNumber: string;
    issuedAt: string;
    expectedReturnAt: string | null;
    purpose: string | null;
    returnRequestedAt: string | null;
    department: Ref;
    staff: { id: number; staffNumber: string; fullName: string } | null;
  } | null;
  openMaintenance: {
    id: number;
    maintenanceNumber: string;
    status: 'REPORTED' | 'IN_PROGRESS';
    problem: string;
    technician: string | null;
    requestedAt: string;
  } | null;
  pendingDisposal: { id: number; disposalNumber: string; createdAt: string } | null;
  actions: ScanAction[];
}

export interface HistoryEvent {
  at: string;
  type: string;
  title: string;
  detail?: string | null;
  by?: string | null;
  reference?: string | null;
}

export type ScanAction =
  | 'view' | 'edit' | 'print_label' | 'issue' | 'return' | 'request_return' | 'transfer' | 'report_maintenance' | 'propose_disposal' | 'audit_verify';

export type ScanResult =
  | { access: 'full'; asset: Asset; actions: ScanAction[] }
  | {
      access: 'limited';
      asset: Pick<Asset, 'id' | 'assetCode' | 'name' | 'status' | 'isArchived'> & { category: Ref; department: Ref };
      actions: ScanAction[];
    };

export const assetKeys = {
  all: ['assets'] as const,
  list: (q: Query) => ['assets', 'list', q] as const,
  detail: (id: number) => ['assets', 'detail', id] as const,
  history: (id: number) => ['assets', 'history', id] as const,
};

export function useAssets(query: Query) {
  return useQuery({ queryKey: assetKeys.list(query), queryFn: () => api.page<Asset>('/assets', query), placeholderData: keepPreviousData });
}

export function useAsset(id: number) {
  return useQuery({ queryKey: assetKeys.detail(id), queryFn: () => api.get<AssetDetail>(`/assets/${id}`), enabled: id > 0 });
}

export function useAssetHistory(id: number) {
  return useQuery({ queryKey: assetKeys.history(id), queryFn: () => api.get<HistoryEvent[]>(`/assets/${id}/history`), enabled: id > 0 });
}

export function useAssetMutations() {
  const qc = useQueryClient();
  const refresh = (a?: Asset) => {
    void qc.invalidateQueries({ queryKey: ['assets', 'list'] });
    if (a) {
      void qc.invalidateQueries({ queryKey: assetKeys.detail(a.id) });
      void qc.invalidateQueries({ queryKey: assetKeys.history(a.id) });
    }
    // Dashboard figures and organisation counts include properties.
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
  return {
    create: useMutation({ mutationFn: (body: object) => api.post<Asset>('/assets', body), onSuccess: refresh }),
    update: useMutation({ mutationFn: ({ id, body }: { id: number; body: object }) => api.patch<Asset>(`/assets/${id}`, body), onSuccess: refresh }),
    archive: useMutation({
      mutationFn: ({ id, archived }: { id: number; archived: boolean }) => api.post<Asset>(`/assets/${id}/${archived ? 'archive' : 'restore'}`),
      onSuccess: refresh,
    }),
    uploadPhoto: useMutation({
      mutationFn: ({ id, file }: { id: number; file: File }) => {
        const body = new FormData();
        body.append('photo', file);
        return api.post<Asset>(`/assets/${id}/photo`, body);
      },
      onSuccess: refresh,
    }),
    removePhoto: useMutation({ mutationFn: (id: number) => api.delete<Asset>(`/assets/${id}/photo`), onSuccess: refresh }),
  };
}

/** Downloads an A4 PDF of QR labels for the given asset ids, or for every asset matching list filters. */
export function useLabelDownload() {
  return useMutation({
    mutationFn: (body: { assetIds: number[] } | { filters: Query }) => api.download('/assets/labels', body, 'qr-labels.pdf'),
  });
}

export const qrImageUrl = (id: number, format: 'png' | 'svg' = 'svg', download = false) =>
  api.url(`/assets/${id}/qr`, { format, download: download ? 1 : undefined });
