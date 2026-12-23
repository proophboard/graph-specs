import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ArtifactSummary, ArtifactType, Relationship, ServerEvent, StorySummary, TagConfig } from "../shared/types";
import { toKebabCase } from "../shared/kebab";
import { api, errorMessage } from "./api";
import { useSignatureMemo, useStableList } from "./useSignatureMemo";

export type TypeEntry = ArtifactType & { file: string };
export type TagConfigEntry = TagConfig & { file: string };

// ── Content signatures ────────────────────────────────────────────────────────
// Reloads hand us fresh objects even when nothing changed. These signatures
// describe the semantic content of each collection entry so the context value
// can keep previous identities (arrays, maps, lookup closures, item objects)
// across equal reloads — otherwise every `useData()` consumer re-renders and
// every identity-keyed memo below it collapses after any file save.

const typeSig = (t: TypeEntry) =>
  `${t.name}\u0002${t.color}\u0002${t.icon}\u0002${t.category ?? ""}\u0002${t.file}`;

const relSig = (r: Relationship) =>
  `${r.direction}\u0003${r.slug}\u0003${r.exists}\u0003${r.label}`;

const artifactSig = (a: ArtifactSummary) =>
  `${a.slug}\u0002${a.name}\u0002${a.type}\u0002${a.version}\u0002${a.file}\u0002` +
  `${a.relationships.map(relSig).join("\u0003")}\u0002${a.tags.join("\u0003")}`;

const tagSig = (t: TagConfigEntry) =>
  `${t.name}\u0002${t.color ?? ""}\u0002${t.icon ?? ""}\u0002${(t.effects ?? []).join(",")}\u0002${t.file}`;

const storySig = (s: StorySummary) =>
  `${s.id}\u0002${s.name}\u0002${s.category}\u0002${s.stepCount}`;

const listSig = <T,>(items: readonly T[], sigOf: (item: T) => string) =>
  items.map(sigOf).join("\u0001");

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
  /** WebSocket connection status */
  wsStatus: "connected" | "reconnecting" | "error";
  /** Increments when a reload changed the data signature, so detail views know to refetch. */
  version: number;
  /**
   * Ref used to suppress the "redirect to first artifact" fallback while the new slug arrives in the index.
   * ArtifactsView reads this and clears it when the slug is found in the index.
   */
  incomingSlug: React.MutableRefObject<string | null>;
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
  const [wsStatus, setWsStatus] = useState<"connected" | "reconnecting" | "error">("reconnecting");
  const [version, setVersion] = useState(0);
  const incomingSlug = useRef<string | null>(null);
  const latest = useRef(0);
  const lastDataSig = useRef("");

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
      // Only announce a new version when the semantic content actually changed:
      // saving e.g. a story step description rewrites files and triggers a
      // WebSocket reload, but the summaries are unchanged — bumping version
      // there would refetch detail views and cascade a full graph rerender.
      const dataSig = [listSig(t.items, typeSig), listSig(a, artifactSig), listSig(tc.items, tagSig), listSig(s.items, storySig)].join("\u0005");
      if (dataSig !== lastDataSig.current) {
        lastDataSig.current = dataSig;
        setVersion((v) => v + 1);
      }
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
    let pingTimer: ReturnType<typeof setTimeout> | undefined;
    let reconnectStartedAt: number | null = null;
    let statusTimer: ReturnType<typeof setTimeout> | undefined;

    const updateStatus = (status: "connected" | "reconnecting" | "error") => {
      setWsStatus(status);
    };

    const connect = () => {
      if (closed) return;
      if (!reconnectStartedAt) reconnectStartedAt = Date.now();
      
      const proto = location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${proto}://${location.host}/ws`);
      socket.onopen = () => {
        reconnectStartedAt = null;
        clearTimeout(statusTimer);
        updateStatus("connected");
        // Recovering from a disconnect? Refresh to catch missed updates.
        void refresh();
        // Start heartbeat
        heartbeat();
      };
      socket.onmessage = (e) => {
        const event = JSON.parse(String(e.data)) as ServerEvent;
        if (event.type === "changed") {
          clearTimeout(debounce);
          debounce = setTimeout(() => void refresh(), 150);
        }
      };
      socket.onclose = () => {
        socket = null;
        clearTimeout(pingTimer);
        
        if (!closed) {
          const now = Date.now();
          if (!reconnectStartedAt) reconnectStartedAt = now;
          
          if (now - reconnectStartedAt < 30000) {
            updateStatus("reconnecting");
            clearTimeout(statusTimer);
            statusTimer = setTimeout(() => {
              if (!closed && !socket) updateStatus("error");
            }, 30000 - (now - reconnectStartedAt));
          } else {
            updateStatus("error");
          }
          
          timer = setTimeout(connect, 1000);
        }
      };
      socket.onerror = () => {
        socket?.close();
      };
    };

    const heartbeat = () => {
      clearTimeout(pingTimer);
      if (closed || !socket || socket.readyState !== WebSocket.OPEN) return;
      // Send a high-level ping (not the protocol one, which JS can't send)
      socket.send(JSON.stringify({ type: "ping" }));
      pingTimer = setTimeout(heartbeat, 30000);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refresh();
        if (!socket || socket.readyState === WebSocket.CLOSED) {
          connect();
        }
      }
    };

    connect();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      clearTimeout(timer);
      clearTimeout(debounce);
      clearTimeout(pingTimer);
      clearTimeout(statusTimer);
      socket?.close();
    };
  }, [refresh]);

  // Identity-stable collections: unchanged entries keep their previous object
  // identity across reloads, so memoized consumers see equal props.
  const stableTypes = useStableList(types, (t) => toKebabCase(t.name), typeSig);
  const stableArtifacts = useStableList(artifacts, (a) => a.slug, artifactSig);
  const stableTagConfigs = useStableList(tagConfigs, (t) => t.name.toLowerCase(), tagSig);
  const stableStories = useStableList(stories, (s) => s.id, storySig);

  // Derivatives keyed by full content signatures (not just keys), so a changed
  // entry invalidates the map/closure that reads it.
  const typesSig = useMemo(() => listSig(stableTypes, typeSig), [stableTypes]);
  const artifactsSig = useMemo(() => listSig(stableArtifacts, artifactSig), [stableArtifacts]);
  const tagsSig = useMemo(() => listSig(stableTagConfigs, tagSig), [stableTagConfigs]);

  const bySlug = useSignatureMemo(artifactsSig, () => new Map(stableArtifacts.map((a) => [a.slug, a])));

  const typeFor = useSignatureMemo(typesSig, () => {
    const byKey = new Map(stableTypes.map((t) => [toKebabCase(t.name), t]));
    return (name: string) => byKey.get(toKebabCase(name));
  });

  const tagConfigFor = useSignatureMemo(tagsSig, () => {
    const tagByKey = new Map(stableTagConfigs.map((t) => [t.name.toLowerCase(), t]));
    return (name: string) => tagByKey.get(name.toLowerCase());
  });

  const value = useMemo<Data>(
    () => ({
      types: stableTypes,
      artifacts: stableArtifacts,
      tagConfigs: stableTagConfigs,
      stories: stableStories,
      bySlug,
      typeFor,
      tagConfigFor,
      loaded,
      error,
      wsStatus,
      version,
      incomingSlug,
      refresh,
    }),
    [stableTypes, stableArtifacts, stableTagConfigs, stableStories, bySlug, typeFor, tagConfigFor, loaded, error, wsStatus, version, refresh],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useData(): Data {
  const value = useContext(Ctx);
  if (!value) throw new Error("useData must be used inside DataProvider");
  return value;
}
