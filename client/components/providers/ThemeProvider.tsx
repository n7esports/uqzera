"use client";

import React, { createContext, useContext, useEffect, useCallback } from "react";
import { useSettingsStore } from "../../store/useSettingsStore";

type Theme = "dark" | "light";

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (_theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

function applyThemeToDocument(nextTheme: Theme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("data-theme", nextTheme);
  root.classList.toggle("dark", nextTheme === "dark");
  root.classList.toggle("light", nextTheme === "light");
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useSettingsStore((s) => s.theme);
  const setThemeStore = useSettingsStore((s) => s.setTheme);

  useEffect(() => {
    try {
      const stored = localStorage.getItem("uqzera-theme");
      if (stored === "light" || stored === "dark") {
        if (stored !== theme) {
          setThemeStore(stored);
        }
        applyThemeToDocument(stored);
        return;
      }
    } catch {
      // ignore storage errors
    }
    applyThemeToDocument(theme);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    applyThemeToDocument(theme);
    try {
      localStorage.setItem("uqzera-theme", theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const setTheme = useCallback(
    (newTheme: Theme) => {
      setThemeStore(newTheme);
      applyThemeToDocument(newTheme);
      try {
        localStorage.setItem("uqzera-theme", newTheme);
      } catch {
        // ignore storage errors
      }
    },
    [setThemeStore]
  );

  const toggleTheme = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [theme, setTheme]);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}