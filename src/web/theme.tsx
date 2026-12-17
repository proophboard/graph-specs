import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/**
 * Light and dark are both "soft" (pastel type colors), like prooph board's soft light / soft dark.
 * The html element carries `dark` for dark mode and always `soft-colors`; a custom theme can later hook in here
 * and only needs to define the CSS variables of styles.css and palette.css.
 */
export type ThemeChoice = "light" | "dark" | "system";
export type EffectiveTheme = "light" | "dark";

const KEY = "graph-specs-theme";

interface ThemeState {
  choice: ThemeChoice;
  effective: EffectiveTheme;
  setChoice: (choice: ThemeChoice) => void;
}

const Ctx = createContext<ThemeState>({ choice: "system", effective: "light", setChoice: () => {} });

const prefersDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;
const readChoice = (): ThemeChoice => {
  try {
    const stored = localStorage.getItem(KEY);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
};

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>(readChoice);
  const [systemDark, setSystemDark] = useState(prefersDark);

  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemDark(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const effective: EffectiveTheme = choice === "system" ? (systemDark ? "dark" : "light") : choice;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("soft-colors");
    root.classList.toggle("dark", effective === "dark");
    root.style.colorScheme = effective;
  }, [effective]);

  const setChoice = useCallback((next: ThemeChoice) => {
    setChoiceState(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* storage unavailable: the choice only lasts for this session */
    }
  }, []);

  const value = useMemo(() => ({ choice, effective, setChoice }), [choice, effective, setChoice]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useTheme = () => useContext(Ctx);
