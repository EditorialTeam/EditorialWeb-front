interface CacheEntry<T = unknown> {
  value: T;
  expiresAt: number;
  staleUntil: number;
}

export interface CacheLoadOptions<T> {
  ttlMs?: number;
  staleWhileRevalidateMs?: number;
  force?: boolean;
  onUpdate?: (value: T) => void;
}

const DEFAULT_TTL_MS = 30_000;
const DEFAULT_SWR_MS = 120_000;
const MAX_ENTRIES = 200;

class ApiCache {
  private entries = new Map<string, CacheEntry>();
  private inFlight = new Map<string, Promise<unknown>>();

  get<T>(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (Date.now() < entry.expiresAt) {
      return entry.value as T;
    }
    return undefined;
  }

  private set<T>(key: string, value: T, ttlMs: number, swrMs: number): void {
    const now = Date.now();
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= MAX_ENTRIES) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(key, {
      value,
      expiresAt: now + ttlMs,
      staleUntil: now + ttlMs + swrMs,
    });
  }

  async load<T>(
    key: string,
    fetcher: () => Promise<T>,
    options: CacheLoadOptions<T> = {}
  ): Promise<T> {
    const {
      ttlMs = DEFAULT_TTL_MS,
      staleWhileRevalidateMs = DEFAULT_SWR_MS,
      force = false,
      onUpdate,
    } = options;

    const now = Date.now();
    const existing = this.entries.get(key);

    if (!force && existing) {
      if (now < existing.expiresAt) {
        return existing.value as T;
      }
      if (onUpdate && now < existing.staleUntil) {
        void this.revalidate(key, fetcher, ttlMs, staleWhileRevalidateMs, onUpdate);
        return existing.value as T;
      }
    }

    if (!force) {
      const pending = this.inFlight.get(key);
      if (pending) {
        return pending as Promise<T>;
      }
    }

    return this.fetchAndStore(key, fetcher, ttlMs, staleWhileRevalidateMs);
  }

  private fetchAndStore<T>(
    key: string,
    fetcher: () => Promise<T>,
    ttlMs: number,
    swrMs: number
  ): Promise<T> {
    const promise: Promise<T> = fetcher()
      .then((data) => {
        if (this.inFlight.get(key) === promise) {
          this.set(key, data, ttlMs, swrMs);
        }
        return data;
      })
      .finally(() => {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  private async revalidate<T>(
    key: string,
    fetcher: () => Promise<T>,
    ttlMs: number,
    swrMs: number,
    onUpdate: (value: T) => void
  ): Promise<void> {
    if (this.inFlight.has(key)) return;
    try {
      const fresh = await this.fetchAndStore(key, fetcher, ttlMs, swrMs);
      onUpdate(fresh);
    } catch {
      // Stale data is already displayed; ignore background revalidation failures.
    }
  }

  invalidate(prefixOrPredicate: string | ((key: string) => boolean)): void {
    const matches =
      typeof prefixOrPredicate === 'string'
        ? (key: string) => key.startsWith(prefixOrPredicate)
        : prefixOrPredicate;

    for (const key of Array.from(this.entries.keys())) {
      if (matches(key)) this.entries.delete(key);
    }
    for (const key of Array.from(this.inFlight.keys())) {
      if (matches(key)) this.inFlight.delete(key);
    }
  }

  clear(): void {
    this.entries.clear();
    this.inFlight.clear();
  }
}

export const apiCache = new ApiCache();
