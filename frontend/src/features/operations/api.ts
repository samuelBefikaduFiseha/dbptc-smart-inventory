import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Query } from '@/lib/api';
import type { AssetCondition, AssetStatus } from '@/features/assets/api';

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
interface StaffRef {
  id: number;
  staffNumber: string;
  fullName: string;
}
interface AssetRef {
  id: number;
  assetCode: string;
  name: string;
}

export interface Assignment {
  id: number;
  assignmentNumber: string;
  status: 'ACTIVE' | 'RETURNED';
  issuedAt: string;
  expectedReturnAt: string | null;
  conditionAtIssue: AssetCondition;
  purpose: string | null;
  remarks: string | null;
  overdue: boolean;
  returnRequestedAt: string | null;
  returnRequestNote: string | null;
  asset: AssetRef & { brand: string | null; model: string | null; serialNumber: string | null; condition: AssetCondition; status: AssetStatus };
  department: Ref;
  staff: (StaffRef & { position: string | null }) | null;
  issuedBy: Person;
  returnRequestedBy: Person | null;
  return: AssetReturn | null;
  fulfillment: { requestItem: { request: { id: number; requestNumber: string } } } | null;
}

export interface AssetReturn {
  id: number;
  returnNumber: string;
  returnedAt: string;
  condition: AssetCondition;
  damageDescription: string | null;
  remarks: string | null;
  receivedBy: Person;
}

export interface ReturnRecord extends AssetReturn {
  assignment: { id: number; assignmentNumber: string; issuedAt: string; asset: AssetRef; department: Ref; staff: StaffRef | null; issuedBy: Person };
  maintenanceId?: number | null;
}

export interface Transfer {
  id: number;
  transferNumber: string;
  transferDate: string;
  reason: string;
  status: 'COMPLETED' | 'PENDING' | 'REJECTED';
  asset: AssetRef;
  fromDepartment: Ref;
  toDepartment: Ref;
  fromLocation: Ref | null;
  toLocation: Ref | null;
  fromCustodian: StaffRef | null;
  toCustodian: StaffRef | null;
  requestedBy: Person;
  approvedBy: Person | null;
}

export type MaintenanceStatus = 'REPORTED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export interface MaintenanceRecord {
  id: number;
  maintenanceNumber: string;
  problem: string;
  requestedAt: string;
  technician: string | null;
  cost: string | null;
  status: MaintenanceStatus;
  startedAt: string | null;
  completedAt: string | null;
  finalCondition: AssetCondition | null;
  remarks: string | null;
  asset: AssetRef & { status: AssetStatus; condition: AssetCondition; department: Ref };
  reportedBy: Person;
}

export type DisposalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type DisposalMethod = 'AUCTION' | 'DONATION' | 'SCRAP' | 'RECYCLE' | 'OTHER';
export interface DisposalRecord {
  id: number;
  disposalNumber: string;
  reason: string;
  method: DisposalMethod;
  status: DisposalStatus;
  disposalDate: string | null;
  disposalValue: string | null;
  supportingInfo: string | null;
  reviewComment: string | null;
  approvedAt: string | null;
  createdAt: string;
  asset: AssetRef & { status: AssetStatus; condition: AssetCondition; acquisitionPrice: string; department: Ref };
  requestedBy: Person;
  approvedBy: Person | null;
}

export const MAINTENANCE_LABELS: Record<MaintenanceStatus, string> = { REPORTED: 'Reported', IN_PROGRESS: 'In progress', COMPLETED: 'Completed', CANCELLED: 'Cancelled' };
export const DISPOSAL_LABELS: Record<DisposalStatus, string> = { PENDING: 'Pending approval', APPROVED: 'Disposed', REJECTED: 'Rejected' };
export const METHOD_LABELS: Record<DisposalMethod, string> = {
  AUCTION: 'Auction',
  DONATION: 'Donation',
  SCRAP: 'Scrap',
  RECYCLE: 'Recycle',
  OTHER: 'Other',
};

export const receiptUrl = (kind: 'assignments' | 'returns', id: number) => api.url(`/${kind}/${id}/receipt`);

const useList = <T,>(key: string, path: string, query: Query, enabled = true) =>
  useQuery({ queryKey: [key, 'list', query], queryFn: () => api.page<T>(path, query), placeholderData: keepPreviousData, enabled });

export const useAssignments = (query: Query, enabled = true) => useList<Assignment>('assignments', '/assignments', query, enabled);
export const useReturns = (query: Query, enabled = true) => useList<ReturnRecord>('returns', '/returns', query, enabled);
export const useTransfers = (query: Query) => useList<Transfer>('transfers', '/transfers', query);
export const useMaintenance = (query: Query) => useList<MaintenanceRecord>('maintenance', '/maintenance', query);
export const useDisposals = (query: Query) => useList<DisposalRecord>('disposals', '/disposals', query);

/** Every operation changes the asset, its lists, history, the dashboard and notifications. */
function useRefresh() {
  const qc = useQueryClient();
  return () => {
    for (const key of ['assets', 'assignments', 'returns', 'transfers', 'maintenance', 'disposals', 'dashboard', 'notifications', 'requests']) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
  };
}

export function useOperations() {
  const refresh = useRefresh();
  const m = <V, R>(fn: (v: V) => Promise<R>) => ({ mutationFn: fn, onSuccess: refresh });
  return {
    issue: useMutation(m(({ assetId, body }: { assetId: number; body: object }) => api.post<Assignment>(`/assets/${assetId}/issue`, body))),
    receive: useMutation(m(({ assetId, body }: { assetId: number; body: object }) => api.post<ReturnRecord>(`/assets/${assetId}/return`, body))),
    requestReturn: useMutation(m(({ assignmentId, note }: { assignmentId: number; note: string | null }) => api.post<Assignment>(`/assignments/${assignmentId}/request-return`, { note }))),
    transfer: useMutation(m(({ assetId, body }: { assetId: number; body: object }) => api.post<Transfer>(`/assets/${assetId}/transfer`, body))),
    reportMaintenance: useMutation(m((body: object) => api.post<MaintenanceRecord>('/maintenance', body))),
    updateMaintenance: useMutation(m(({ id, body }: { id: number; body: object }) => api.patch<MaintenanceRecord>(`/maintenance/${id}`, body))),
    proposeDisposal: useMutation(m((body: object) => api.post<DisposalRecord>('/disposals', body))),
    approveDisposal: useMutation(m(({ id, body }: { id: number; body: object }) => api.post<DisposalRecord>(`/disposals/${id}/approve`, body))),
    rejectDisposal: useMutation(m(({ id, body }: { id: number; body: object }) => api.post<DisposalRecord>(`/disposals/${id}/reject`, body))),
  };
}
