import { useMemo, useRef } from "react";

/**
 * A useMemo variant keyed by a content signature instead of dependency identity.
 *
 * Normal useMemo re-runs whenever a dependency's identity changes — which
 * happens on every reload even when the payload is semantically equal (fresh
 * arrays/objects from the API). This hook keeps the previous value as long as
 * the caller-provided signature string is unchanged, so downstream props stay
 * reference-stable across equal reloads.
 *
 * `compute` is kept in a ref so the hook never needs it as a dependency; it is
 * only invoked when the signature actually changes, always with the closure of
 * the render that produced that new signature.
 */
export function useSignatureMemo<T>(signature: string, compute: () => T): T {
  const computeRef = useRef(compute);
  computeRef.current = compute;
  const last = useRef<{ sig: string; value: T } | null>(null);

  return useMemo(() => {
    if (last.current && last.current.sig === signature) return last.current.value;
    const value = computeRef.current();
    last.current = { sig: signature, value };
    return value;
  }, [signature]);
}

/**
 * Stabilizes a list fetched anew on every reload: items keep their previous
 * object identity while their signature is unchanged, and the returned array
 * keeps its identity while every element resolves to the previous object.
 *
 * @param items  Fresh list from the server (new identities every reload).
 * @param keyOf  Stable unique key of an item (used to match old and new).
 * @param sigOf  Content signature of an item; identity is preserved while equal.
 */
export function useStableList<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  sigOf: (item: T) => string,
): T[] {
  const cache = useRef(new Map<string, { sig: string; item: T }>());

  const signature = items.map((item) => `${keyOf(item)}\u0000${sigOf(item)}`).join("\u0001");

  return useSignatureMemo(signature, () => {
    const cacheMap = cache.current;
    const next = items.map((item) => {
      const key = keyOf(item);
      const sig = sigOf(item);
      const prev = cacheMap.get(key);
      if (prev && prev.sig === sig) return prev.item;
      cacheMap.set(key, { sig, item });
      return item;
    });
    // Drop cache entries for keys that disappeared from the list.
    const keys = new Set(items.map(keyOf));
    for (const key of cacheMap.keys()) {
      if (!keys.has(key)) cacheMap.delete(key);
    }
    return next;
  });
}
