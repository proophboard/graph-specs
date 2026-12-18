import { useCallback, useState } from "react";

export interface GraphFilter {
  /** Artifact type names (original casing) that are allowed through. Empty = no type filter. */
  types: string[];
  /** Tag names (original casing) that must all be present on an artifact. Empty = no tag filter. */
  tags: string[];
}

const EMPTY: GraphFilter = { types: [], tags: [] };
const STORAGE_KEY = "graph-specs-graph-filter";

function load(): GraphFilter {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      Array.isArray((parsed as GraphFilter).types) &&
      Array.isArray((parsed as GraphFilter).tags)
    ) {
      return { types: (parsed as GraphFilter).types, tags: (parsed as GraphFilter).tags };
    }
  } catch {}
  return EMPTY;
}

function save(filter: GraphFilter) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(filter));
  } catch {}
}

export function useGraphFilter() {
  const [filter, setFilterState] = useState<GraphFilter>(load);

  const setFilter = useCallback((next: GraphFilter) => {
    setFilterState(next);
    save(next);
  }, []);

  const toggleType = useCallback((typeName: string) => {
    setFilterState((prev) => {
      const has = prev.types.includes(typeName);
      const next = {
        ...prev,
        types: has ? prev.types.filter((t) => t !== typeName) : [...prev.types, typeName],
      };
      save(next);
      return next;
    });
  }, []);

  const toggleCategoryTypes = useCallback((typeNames: string[], checked: boolean) => {
    setFilterState((prev) => {
      const without = prev.types.filter((t) => !typeNames.includes(t));
      const next = {
        ...prev,
        types: checked ? [...without, ...typeNames] : without,
      };
      save(next);
      return next;
    });
  }, []);

  const addTag = useCallback((tag: string) => {
    setFilterState((prev) => {
      if (prev.tags.includes(tag)) return prev;
      const next = { ...prev, tags: [...prev.tags, tag] };
      save(next);
      return next;
    });
  }, []);

  const removeTag = useCallback((tag: string) => {
    setFilterState((prev) => {
      const next = { ...prev, tags: prev.tags.filter((t) => t !== tag) };
      save(next);
      return next;
    });
  }, []);

  const clearFilter = useCallback(() => {
    setFilterState(EMPTY);
    save(EMPTY);
  }, []);

  const activeCount = filter.types.length + filter.tags.length;

  return { filter, setFilter, toggleType, toggleCategoryTypes, addTag, removeTag, clearFilter, activeCount };
}
