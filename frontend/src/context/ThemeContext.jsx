import React, { createContext, useContext, useState, useEffect, useCallback } from "react";

/*
 * Light / dark mode for Midnight Amber.
 * By default the mode follows the local time of day: light from 06:00, dark from 18:00.
 * Flipping the switch overrides that until the next 06:00 or 18:00, after which the
 * automatic schedule takes over again.
 */

export const LIGHT_FROM_HOUR = 6;
export const DARK_FROM_HOUR = 18;
const OVERRIDE_KEY = "folio_theme_override"; // JSON: { theme: "light" | "dark", until: epoch ms }

export function autoThemeAt(date) {
  const hour = date.getHours();
  return hour >= LIGHT_FROM_HOUR && hour < DARK_FROM_HOUR ? "light" : "dark";
}

// The next moment the automatic schedule changes mode (06:00 or 18:00 local time).
export function nextSwitchAfter(date) {
  const candidates = [LIGHT_FROM_HOUR, DARK_FROM_HOUR, LIGHT_FROM_HOUR + 24].map((h) => {
    const d = new Date(date);
    d.setHours(h, 0, 0, 0);
    return d;
  });
  return candidates.find((d) => d > date);
}

function readOverride(now) {
  try {
    const raw = JSON.parse(localStorage.getItem(OVERRIDE_KEY) || "null");
    if (raw && (raw.theme === "light" || raw.theme === "dark") && Number(raw.until) > now.getTime()) {
      return raw;
    }
    localStorage.removeItem(OVERRIDE_KEY);
  } catch {
    // unreadable or unavailable storage: fall back to the schedule
  }
  return null;
}

function writeOverride(value) {
  try {
    if (value) localStorage.setItem(OVERRIDE_KEY, JSON.stringify(value));
    else localStorage.removeItem(OVERRIDE_KEY);
  } catch {
    // storage unavailable (private mode): the choice still applies for this visit
  }
}

export function resolveTheme(now = new Date()) {
  return readOverride(now)?.theme ?? autoThemeAt(now);
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
}

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => resolveTheme());

  // Re-check every minute and whenever the tab comes back, so the mode changes at 06:00 / 18:00
  // and an expired override hands control back to the schedule.
  useEffect(() => {
    const refresh = () => {
      const next = resolveTheme();
      applyTheme(next);
      setThemeState(next);
    };
    const timer = setInterval(refresh, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const setLightMode = useCallback((on) => {
    const target = on ? "light" : "dark";
    const now = new Date();
    // Matching the schedule needs no override; otherwise hold the choice until the next switch time.
    writeOverride(target === autoThemeAt(now) ? null : { theme: target, until: nextSwitchAfter(now).getTime() });
    // Apply immediately rather than in an effect: child effects (e.g. ChartCanvas reading CSS
    // variables) run before this provider's effects would.
    applyTheme(target);
    setThemeState(target);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, isLight: theme === "light", setLightMode }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be inside ThemeProvider");
  return ctx;
}
