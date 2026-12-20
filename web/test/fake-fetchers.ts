import type {
  SourceFetcher,
  SourceFetchers,
} from '../src/api/deps';

export interface FakeFetchers {
  readonly fetchers: SourceFetchers;
  readonly calls: readonly string[];
  value(id: string, value: unknown): void;
  fail(id: string, error: unknown): void;
  set(id: string, fetcher: SourceFetcher): void;
  reset(): void;
}

export function createFakeFetchers(ids: readonly string[] = []): FakeFetchers {
  const fetchers: Record<string, SourceFetcher> = {};
  const calls: string[] = [];

  const api: FakeFetchers = {
    fetchers,
    calls,
    set(id, fetcher) {
      fetchers[id] = async (context) => {
        calls.push(id);
        return fetcher(context);
      };
    },
    value(id, value) {
      api.set(id, async () => value);
    },
    fail(id, error) {
      api.set(id, async () => {
        throw error;
      });
    },
    reset() {
      for (const id of Object.keys(fetchers)) {
        delete fetchers[id];
      }
      calls.length = 0;
    },
  };

  for (const id of ids) {
    api.set(id, async () => undefined);
  }
  return api;
}
