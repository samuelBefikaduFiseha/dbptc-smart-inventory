import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Query } from '@/lib/api';

/** Reference resources served by the backend's reference-router. */
export type ResourceName = 'departments' | 'categories' | 'locations' | 'suppliers' | 'staff';

export interface ReferenceRow {
  id: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
}

export interface Option {
  id: number;
  label: string;
  isActive: boolean;
  [key: string]: unknown;
}

export function useResourceList<T = ReferenceRow>(resource: string, query: Query) {
  return useQuery({
    queryKey: [resource, 'list', query],
    queryFn: () => api.page<T>(`/${resource}`, query),
    placeholderData: keepPreviousData,
  });
}

/** Active records as { id, label } for select boxes. Cached for a minute. */
export function useOptions(resource: ResourceName | 'roles-options', params?: Query, enabled = true) {
  return useQuery({
    queryKey: [resource, 'options', params ?? {}],
    queryFn: () => api.get<Option[]>(`/${resource}/options`, params),
    staleTime: 60_000,
    enabled,
  });
}

export function useResourceMutations(resource: string) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: [resource] });
  return {
    create: useMutation({ mutationFn: (body: object) => api.post<ReferenceRow>(`/${resource}`, body), onSuccess: invalidate }),
    update: useMutation({
      mutationFn: ({ id, body }: { id: number; body: object }) => api.patch<ReferenceRow>(`/${resource}/${id}`, body),
      onSuccess: invalidate,
    }),
    setActive: useMutation({
      mutationFn: ({ id, active }: { id: number; active: boolean }) =>
        api.post<ReferenceRow>(`/${resource}/${id}/${active ? 'activate' : 'deactivate'}`),
      onSuccess: invalidate,
    }),
  };
}
