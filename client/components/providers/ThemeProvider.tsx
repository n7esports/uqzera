"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { useSettingsStore } from "../../store/useSettingsStore";

type Theme = "dark" | "light";

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (_theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  const { theme, setTheme: setThemeStore } = useSettingsStore();

  useEffect(() => {
    setMounted(true);
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (!mounted) return;
    const stored = localStorage.getItem("uqzera-theme") as Theme | null;
    if (stored && stored !== theme) {
      setThemeStore(stored);
    }
  }, [mounted, theme, setThemeStore]);

  const setTheme = useCallback((newTheme: Theme) => {
    setThemeStore(newTheme);
    localStorage.setItem("uqzera-theme", newTheme);
    document.documentElement.setAttribute("data-theme", newTheme);
  }, [setThemeStore]);

  const toggleTheme = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [theme, setTheme]);

  if (!mounted) {
    return <>{children}</>;
  }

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