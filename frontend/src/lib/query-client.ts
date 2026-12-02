import { QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => {
      // An expired or revoked session anywhere sends the user back to sign-in.
      if (error instanceof ApiError && error.status === 401) {
        queryClient.setQueryData(['auth', 'me'], null);
      }
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (count, error) => !(error instanceof ApiError && error.status > 0 && error.status < 500) && count < 2,
    },
    mutations: { retry: false },
  },
});
