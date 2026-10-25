import { useEffect, useState } from "react";

export type Theme = "light" | "dark";
export const THEME_STORAGE_KEY = "anysics.theme";
const tokenNames = ["paper", "grid-dot", "panel", "ink", "muted", "hairline", "accent", "on-accent", "force-gravity", "force-normal", "force-friction", "force-tension", "force-applied", "signal"] as const;
export type ThemeTokens = Record<(typeof tokenNames)[number], string>;

function systemTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "light" || saved === "dark" ? saved : systemTheme();
  });

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const updateSystem = () => {
      if (localStorage.getItem(THEME_STORAGE_KEY) === null) {
        const next = systemTheme();
        applyTheme(next);
        setTheme(next);
      }
    };
    const updateStored = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY) {
        const next = event.newValue === "light" || event.newValue === "dark" ? event.newValue : systemTheme();
        applyTheme(next);
        setTheme(next);
      }
    };
    media.addEventListener("change", updateSystem);
    window.addEventListener("storage", updateStored);
    return () => {
      media.removeEventListener("change", updateSystem);
      window.removeEventListener("storage", updateStored);
    };
  }, []);

  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_STORAGE_KEY, next);
    applyTheme(next);
    setTheme(next);
  };

  return { theme, toggle };
}

export function useThemeTokens(): ThemeTokens {
  const { theme } = useTheme();
  const [tokens, setTokens] = useState<ThemeTokens>(() => readThemeTokens());
  useEffect(() => {
    const read = () => setTokens(readThemeTokens());
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, [theme]);
  return tokens;
}

export function readThemeTokens(): ThemeTokens {
  const styles = getComputedStyle(document.documentElement);
  return Object.fromEntries(tokenNames.map((name) => [name, styles.getPropertyValue(`--${name}`).trim()])) as ThemeTokens;
}
