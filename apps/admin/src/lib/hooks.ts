import type {AdminPage} from '@plunk/types';
import useSWR, {type SWRConfiguration} from 'swr';
import useSWRInfinite from 'swr/infinite';

import {api, withQuery} from './api';

type Params = object;

/** GET `/admin/...` with query params. Pass `null` path to skip. */
export function useApi<T>(path: string | null, params?: Params, config?: SWRConfiguration) {
  const key = path ? withQuery(path, params) : null;
  return useSWR<T>(key, (k: string) => api.get<T>(k), {revalidateOnFocus: false, ...config});
}

/** Cursor paginated list: accumulates pages, `loadMore` follows nextCursor. */
export function useCursorList<T>(path: string, params: Params = {}) {
  const swr = useSWRInfinite<AdminPage<T>>(
    (index, prev: AdminPage<T> | null) => {
      if (prev && !prev.nextCursor) return null;
      return withQuery(path, {...params, cursor: index === 0 ? undefined : prev?.nextCursor});
    },
    (k: string) => api.get<AdminPage<T>>(k),
    {revalidateOnFocus: false, revalidateFirstPage: false},
  );
  const pages = swr.data ?? [];
  const items = pages.flatMap(p => p.items);
  const last = pages[pages.length - 1];
  return {
    items,
    error: swr.error as Error | undefined,
    isLoading: swr.isLoading,
    isLoadingMore: swr.isValidating && pages.length > 0,
    hasMore: !!last?.nextCursor,
    loadMore: () => swr.setSize(swr.size + 1),
    reload: () => swr.mutate(),
  };
}
