import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Query } from '@/lib/api';

export type StockLevel = 'ok' | 'low' | 'out';
export type StockTransactionType = 'STOCK_IN' | 'STOCK_OUT' | 'ADJUSTMENT_IN' | 'ADJUSTMENT_OUT';

interface Ref {
  id: number;
  code: string;
  name: string;
}

export interface StockItem {
  id: number;
  itemCode: string;
  qrToken?: string;
  name: string;
  unit: string;
  quantity: number;
  minimumQuantity: number;
  unitCost: string;
  description: string | null;
  isActive: boolean;
  level: StockLevel;
  categoryId: number;
  supplierId: number | null;
  locationId: number | null;
  category: Ref;
  supplier: Ref | null;
  location: Ref | null;
  createdAt: string;
  updatedAt: string;
}

export interface StockTransaction {
  id: number;
  transactionNumber: string;
  type: StockTransactionType;
  quantity: number;
  balanceBefore: number;
  balanceAfter: number;
  unitCost: string | null;
  reference: string | null;
  remarks: string | null;
  transactionDate: string;
  stockItem: { id: number; itemCode: string; name: string; unit: string };
  department: Ref | null;
  performedBy: { id: number; username: string; fullName: string };
  fulfillment: { requestItem: { request: { id: number; requestNumber: string } } } | null;
}

export interface StockOption {
  id: number;
  itemCode: string;
  name: string;
  unit: string;
  quantity: number;
  minimumQuantity: number;
  label: string;
}

export const TYPE_LABELS: Record<StockTransactionType, string> = {
  STOCK_IN: 'Stock-in',
  STOCK_OUT: 'Stock-out',
  ADJUSTMENT_IN: 'Adjustment (+)',
  ADJUSTMENT_OUT: 'Adjustment (−)',
};

export const LEVEL_LABELS: Record<StockLevel, string> = { ok: 'In stock', low: 'Low stock', out: 'Out of stock' };
export const LEVEL_TONE: Record<StockLevel, string> = { ok: 'OK', low: 'LOW', out: 'OUT' };

export function useStockItems(query: Query) {
  return useQuery({ queryKey: ['stock-items', 'list', query], queryFn: () => api.page<StockItem>('/stock-items', query), placeholderData: keepPreviousData });
}

export function useStockItem(id: number) {
  return useQuery({ queryKey: ['stock-items', 'detail', id], queryFn: () => api.get<StockItem>(`/stock-items/${id}`), enabled: id > 0 });
}

export function useStockOptions(enabled = true) {
  return useQuery({ queryKey: ['stock-items', 'options'], queryFn: () => api.get<StockOption[]>('/stock-items/options'), staleTime: 30_000, enabled });
}

export function useStockTransactions(query: Query) {
  return useQuery({
    queryKey: ['stock-transactions', 'list', query],
    queryFn: () => api.page<StockTransaction>('/stock-transactions', query),
    placeholderData: keepPreviousData,
  });
}

export function useStockMutations() {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['stock-items'] });
    void qc.invalidateQueries({ queryKey: ['stock-transactions'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    void qc.invalidateQueries({ queryKey: ['notifications'] });
  };
  return {
    create: useMutation({ mutationFn: (body: object) => api.post<StockItem>('/stock-items', body), onSuccess: refresh }),
    update: useMutation({ mutationFn: ({ id, body }: { id: number; body: object }) => api.patch<StockItem>(`/stock-items/${id}`, body), onSuccess: refresh }),
    setActive: useMutation({
      mutationFn: ({ id, active }: { id: number; active: boolean }) => api.post<StockItem>(`/stock-items/${id}/${active ? 'activate' : 'deactivate'}`),
      onSuccess: refresh,
    }),
    transact: useMutation({ mutationFn: (body: object) => api.post<StockTransaction>('/stock-transactions', body), onSuccess: refresh }),
  };
}

export const stockQrUrl = (id: number, format: 'png' | 'svg' = 'svg', download = false) =>
  api.url(`/stock-items/${id}/qr`, { format, download: download ? 1 : undefined });

export function useStockLabelDownload() {
  return useMutation({ mutationFn: (stockItemIds: number[]) => api.download('/stock-items/labels', { stockItemIds }, 'stock-labels.pdf') });
}
