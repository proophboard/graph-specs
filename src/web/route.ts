import { useMemo, useSyncExternalStore } from "react";

export type View = "types" | "artifacts" | "tags";

/** `#/artifacts/<slug>`, `#/types/<kebab-name>`, or `#/tags/<kebab-name>`; `id` is null for the bare view. */
export interface Route {
  view: View;
  id: string | null;
}

export function parseHash(hash: string): Route {
  const [, view, id] = /^#?\/?([^/]*)\/?(.*)$/.exec(hash) ?? [];
  const decoded = (() => {
    try {
      return id ? decodeURIComponent(id) : null;
    } catch {
      return null;
    }
  })();
  const v: View = view === "types" ? "types" : view === "tags" ? "tags" : "artifacts";
  return { view: v, id: decoded };
}

export function toHash(route: Route): string {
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
