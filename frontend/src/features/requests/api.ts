import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Query } from '@/lib/api';

export type RequestStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'PARTIALLY_FULFILLED' | 'FULFILLED' | 'CANCELLED';
export type RequestAction = 'edit' | 'submit' | 'cancel' | 'approve' | 'reject' | 'fulfill';
export type RequestItemType = 'STOCK' | 'ASSET';

interface Person {
  id: number;
  username: string;
  fullName: string;
}
interface Ref {
  id: number;
  code: string;
  name: string;
}

export interface RequestSummary {
  id: number;
  requestNumber: string;
  purpose: string;
  status: RequestStatus;
  submittedAt: string | null;
  createdAt: string;
  department: Ref;
  requestedBy: Person;
  items: { itemType: RequestItemType; description: string; quantityRequested: number; quantityApproved: number | null; quantityFulfilled: number }[];
  actions: RequestAction[];
}

export interface Fulfillment {
  id: number;
  quantity: number;
  fulfilledAt: string;
  remarks: string | null;
  fulfilledBy: Person;
  asset: { id: number; assetCode: string; name: string } | null;
  stockTransaction: { id: number; transactionNumber: string } | null;
  assignment: { id: number; assignmentNumber: string; staff: { id: number; fullName: string } | null } | null;
}

export interface RequestItem {
  id: number;
  itemType: RequestItemType;
  categoryId: number | null;
  stockItemId: number | null;
  description: string;
  quantityRequested: number;
  quantityApproved: number | null;
  quantityFulfilled: number;
  remarks: string | null;
  stockItem: { id: number; itemCode: string; name: string; unit: string; quantity: number } | null;
  category: Ref | null;
  fulfillments: Fulfillment[];
}

export interface RequestDetail extends Omit<RequestSummary, 'items'> {
  departmentId: number;
  requestedById: number;
  reviewComment: string | null;
  reviewedAt: string | null;
  reviewedBy: Person | null;
  cancelledAt: string | null;
  cancelledBy: Person | null;
  items: RequestItem[];
  history: { id: number; fromStatus: RequestStatus | null; toStatus: RequestStatus; comment: string | null; createdAt: string; changedBy: Person }[];
}

export interface AssetCandidate {
  id: number;
  assetCode: string;
  name: string;
  brand: string | null;
  model: string | null;
  condition: string;
  location: { name: string } | null;
}

export const STATUS_LABELS: Record<RequestStatus, string> = {
  DRAFT: 'Draft',
  PENDING: 'Pending approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  PARTIALLY_FULFILLED: 'Partially fulfilled',
  FULFILLED: 'Fulfilled',
  CANCELLED: 'Cancelled',
};
export const STATUS_OPTIONS = (Object.keys(STATUS_LABELS) as RequestStatus[]).map((s) => ({ value: s, label: STATUS_LABELS[s] }));

/** Quantity still to be handed over for an approved line. */
export const remainingOf = (i: Pick<RequestItem, 'quantityApproved' | 'quantityFulfilled'>) => Math.max(0, (i.quantityApproved ?? 0) - i.quantityFulfilled);

export function useRequests(query: Query) {
  return useQuery({ queryKey: ['requests', 'list', query], queryFn: () => api.page<RequestSummary>('/requests', query), placeholderData: keepPreviousData });
}

export function useRequest(id: number) {
  return useQuery({ queryKey: ['requests', 'detail', id], queryFn: () => api.get<RequestDetail>(`/requests/${id}`), enabled: id > 0 });
}

export function useAssetCandidates(requestId: number, itemId: number, enabled: boolean) {
  return useQuery({
    queryKey: ['requests', 'candidates', requestId, itemId],
    queryFn: () => api.get<AssetCandidate[]>(`/requests/${requestId}/items/${itemId}/candidates`),
    enabled,
  });
}

export function useRequestMutations() {
  const qc = useQueryClient();
  const refresh = () => {
    for (const key of ['requests', 'stock-items', 'stock-transactions', 'assets', 'dashboard', 'notifications']) void qc.invalidateQueries({ queryKey: [key] });
  };
  const usePost = (action: string) =>
    useMutation({ mutationFn: ({ id, body }: { id: number; body?: object }) => api.post<RequestDetail>(`/requests/${id}/${action}`, body ?? {}), onSuccess: refresh });
  return {
    create: useMutation({ mutationFn: (body: object) => api.post<RequestDetail>('/requests', body), onSuccess: refresh }),
    update: useMutation({ mutationFn: ({ id, body }: { id: number; body: object }) => api.put<RequestDetail>(`/requests/${id}`, body), onSuccess: refresh }),
    submit: usePost('submit'),
    approve: usePost('approve'),
    reject: usePost('reject'),
    cancel: usePost('cancel'),
    fulfill: usePost('fulfill'),
  };
}
