import { useMemo, useSyncExternalStore } from "react";

export type View = "types" | "artifacts" | "tags" | "stories";

/** `#/artifacts/<slug>`, `#/types/<kebab-name>`, `#/tags/<kebab-name>`, or `#/stories/<category>/<name>`; `id` is null for the bare view. */
export interface Route {
  view: View;
  id: string | null;
}

export function parseHash(hash: string): Route {
  // Stories have a two-segment id: stories/<category>/<name>
  const storiesMatch = /^#?\/?stories\/(.+)$/.exec(hash);
  if (storiesMatch) {
    return { view: "stories", id: decodeURIComponent(storiesMatch[1]!) };
  }
  const [, view, id] = /^#?\/?([^/]*)\/?(.*)$/.exec(hash) ?? [];
  const decoded = (() => {
    try {
      return id ? decodeURIComponent(id) : null;
    } catch {
      return null;
    }
  })();
  const v: View =
    view === "types" ? "types" : view === "tags" ? "tags" : view === "stories" ? "stories" : "artifacts";
  return { view: v, id: decoded || null };
}

export function toHash(route: Route): string {
  if (route.view === "stories" && route.id) {
    // id is <category>/<name> — encode each segment separately to preserve the slash
    const [cat, name] = route.id.split("/");
    return `#/stories/${encodeURIComponent(cat!)}/${encodeURIComponent(name!)}`;
  }
  return `#/${route.view}${route.id ? `/${encodeURIComponent(route.id)}` : ""}`;
}

const subscribe = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return useMemo(() => parseHash(hash), [hash]);
}

export function navigate(route: Route, options: { replace?: boolean } = {}): void {
  const hash = toHash(route);
  if (location.hash === hash) return;
  if (options.replace) {
    history.replaceState(null, "", hash);
    window.dispatchEvent(new Event("hashchange"));
  } else {
    location.hash = hash;
  }
}
