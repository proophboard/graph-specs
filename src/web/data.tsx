import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ArtifactSummary, ArtifactType, ServerEvent, StorySummary, TagConfig } from "../shared/types";
import { toKebabCase } from "../shared/kebab";
import { api, errorMessage } from "./api";

export type TypeEntry = ArtifactType & { file: string };
export type TagConfigEntry = TagConfig & { file: string };

interface Data {
  types: TypeEntry[];
  artifacts: ArtifactSummary[];
  tagConfigs: TagConfigEntry[];
  stories: StorySummary[];
  bySlug: ReadonlyMap<string, ArtifactSummary>;
  /** Looks a type up by name, ignoring spelling (case, spaces), like the server does. */
  typeFor: (name: string) => TypeEntry | undefined;
  /** Looks a tag config up by tag name, case-insensitive. */
  tagConfigFor: (name: string) => TagConfigEntry | undefined;
  loaded: boolean;
  error: string | null;
  /** Increments after every successful reload, so detail views know to refetch. */
  version: number;
  /** Reloads types, artifacts, tag configs, and stories; resolves with the fresh artifact list. */
  refresh: () => Promise<ArtifactSummary[]>;
}

const Ctx = createContext<Data | null>(null);

/** Loads types and artifacts, and reloads them when the server reports changed files (WebSocket). */
export function DataProvider({ children }: { children: ReactNode }) {
  const [types, setTypes] = useState<TypeEntry[]>([]);
  const [artifacts, setArtifacts] = useState<ArtifactSummary[]>([]);
  const [tagConfigs, setTagConfigs] = useState<TagConfigEntry[]>([]);
  const [stories, setStories] = useState<StorySummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const latest = useRef(0);

  const refresh = useCallback(async (): Promise<ArtifactSummary[]> => {
    const ticket = ++latest.current;
    try {
      const [t, a, tc, s] = await Promise.all([api.listTypes(), api.listAllArtifacts(), api.listTags(), api.listStories()]);
      if (ticket !== latest.current) return [];
      setTypes(t.items);
      setArtifacts(a);
      setTagConfigs(tc.items);
      setStories(s.items);
      setError(null);
      setLoaded(true);
      setVersion((v) => v + 1);
      return a;
    } catch (err) {
      if (ticket !== latest.current) return [];
      setError(errorMessage(err));
      setLoaded(true);
      return [];
    }
  }, []);

  useEffect(() => {
    void refresh();
    let closed = false;
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let debounce: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${proto}://${location.host}/ws`);
      socket.onmessage = (e) => {
        const event = JSON.parse(String(e.data)) as ServerEvent;
        if (event.type !== "changed") return;
        clearTimeout(debounce);
        debounce = setTimeout(() => void refresh(), 150);
      };
      socket.onclose = () => {
        if (!closed) timer = setTimeout(connect, 1000);
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      clearTimeout(debounce);
      socket?.close();
    };
  }, [refresh]);

  const value = useMemo<Data>(() => {
    const byKey = new Map(types.map((t) => [toKebabCase(t.name), t]));
    const tagByKey = new Map(tagConfigs.map((tc) => [tc.name.toLowerCase(), tc]));
    return {
      types,
      artifacts,
      tagConfigs,
      stories,
      bySlug: new Map(artifacts.map((a) => [a.slug, a])),
      typeFor: (name) => byKey.get(toKebabCase(name)),
      tagConfigFor: (name) => tagByKey.get(name.toLowerCase()),
      loaded,
      error,
      version,
      refresh,
    };
  }, [types, artifacts, tagConfigs, stories, loaded, error, version, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useData(): Data {
  const value = useContext(Ctx);
  if (!value) throw new Error("useData must be used inside DataProvider");
  return value;
}
