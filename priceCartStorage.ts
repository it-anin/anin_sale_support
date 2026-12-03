export const CART_STORAGE_KEY = 'cartItems';
export const SCANNED_HISTORY_STORAGE_KEY = 'scannedHistory';

export interface ProductKeyLike {
  sku: string;
  unit: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StorageChangeLike {
  key: string | null;
  newValue: string | null;
  storageArea?: unknown;
}

export function productKey(product: ProductKeyLike): string {
  return `${product.sku}-${product.unit}`;
}

/** Parse a localStorage JSON snapshot of `[key, product][]` into a Map keyed by canonical `sku-unit`. */
export function parseStoredProductMap<T extends ProductKeyLike>(raw: string | null): Map<string, T> {
  if (!raw) return new Map();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Map();
    const map = new Map<string, T>();
    for (const entry of parsed) {
      if (!Array.isArray(entry) || entry.length < 2) continue;
      const item = entry[1];
      if (!item || typeof item !== 'object') continue;
      const candidate = item as Partial<ProductKeyLike>;
      if (typeof candidate.sku !== 'string' || typeof candidate.unit !== 'string') continue;
      map.set(productKey(candidate as ProductKeyLike), item as T);
    }
    return map;
  } catch {
    return new Map();
  }
}

/** Canonical serialized form stored in localStorage, or `null` when the map is empty. */
export function serializeStoredProductMap<T>(map: ReadonlyMap<string, T>): string | null {
  if (map.size === 0) return null;
  return JSON.stringify(Array.from(map.entries()));
}

export function loadStoredProductMap<T extends ProductKeyLike>(
  storage: Pick<StorageLike, 'getItem'>,
  storageKey: string,
): Map<string, T> {
  try {
    return parseStoredProductMap<T>(storage.getItem(storageKey));
  } catch {
    return new Map();
  }
}

/** Persist a serialized map snapshot; removes the key when empty. Returns `true` if write succeeded. */
export function writeStoredProductMap(
  storage: Pick<StorageLike, 'setItem' | 'removeItem'>,
  storageKey: string,
  serialized: string | null,
): boolean {
  try {
    if (serialized === null) storage.removeItem(storageKey);
    else storage.setItem(storageKey, serialized);
    return true;
  } catch {
    return false;
  }
}

/** Return a new Map without `key`, or the same reference if `key` was not present. */
export function deleteMapKey<T>(previous: Map<string, T>, key: string): Map<string, T> {
  if (!previous.has(key)) return previous;
  const next = new Map(previous);
  next.delete(key);
  return next;
}

/**
 * Resolve a cross-tab `storage` event for `storageKey` (or `key === null` from `localStorage.clear()`).
 * Returns `null` when the event is unrelated to `storageKey` or from another storage area.
 */
export function readCrossTabProductMap<T extends ProductKeyLike>(
  event: StorageChangeLike,
  storageKey: string,
  expectedArea?: unknown,
): { map: Map<string, T>; serialized: string | null } | null {
  if (expectedArea !== undefined && event.storageArea != null && event.storageArea !== expectedArea) {
    return null;
  }
  if (event.key !== null && event.key !== storageKey) return null;
  const map = parseStoredProductMap<T>(event.key === null ? null : event.newValue);
  return { map, serialized: serializeStoredProductMap(map) };
}
