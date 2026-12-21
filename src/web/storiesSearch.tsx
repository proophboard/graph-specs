import { createContext, useContext, useState, type ReactNode } from "react";

interface StoriesSearchCtx {
  search: string;
  setSearch: (q: string) => void;
  creating: boolean;
  setCreating: (v: boolean) => void;
}

const StoriesSearchContext = createContext<StoriesSearchCtx>({
  search: "",
  setSearch: () => {},
  creating: false,
  setCreating: () => {},
});

export function StoriesSearchProvider({ children }: { children: ReactNode }) {
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  return (
    <StoriesSearchContext value={{ search, setSearch, creating, setCreating }}>
      {children}
    </StoriesSearchContext>
  );
}

export function useStoriesSearch() {
  return useContext(StoriesSearchContext);
}
