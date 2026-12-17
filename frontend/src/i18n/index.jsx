import React, { createContext, useContext, useState, useCallback, useEffect } from "react";
import en from "./en";
import vi from "./vi";

const DICTS = { en, vi };
const I18nContext = createContext(null);

function resolveKey(obj, path) {
  return path.split(".").reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
}

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    const saved = localStorage.getItem("folio_lang");
    return saved === "en" || saved === "vi" ? saved : "vi";
  });

  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem("folio_lang", lang);
  }, [lang]);

  const setLang = useCallback((nextLang) => {
    if (nextLang === "en" || nextLang === "vi") {
      setLangState(nextLang);
    }
  }, []);

  const t = useCallback(
    (key, vars = {}) => {
      const raw = resolveKey(DICTS[lang], key) ?? resolveKey(DICTS.en, key) ?? key;
      if (typeof raw !== "string") return key;
      return raw.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
    },
    [lang],
  );

  const formatDate = useCallback(
    (val) => {
      if (!val) return "—";
      const d = new Date(val.length === 10 ? `${val}T00:00:00` : val);
      if (Number.isNaN(d.getTime())) return String(val);
      return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      }).format(d);
    },
    [lang],
  );

  const formatMoney = useCallback(
    (amount) => {
      const num = Number(amount || 0);
      return new Intl.NumberFormat(lang === "vi" ? "vi-VN" : "en-US", {
        style: "currency",
        currency: "VND",
        maximumFractionDigits: 0,
      }).format(num);
    },
    [lang],
  );

  const formatCategory = useCallback(
    (slugOrName) => {
      if (!slugOrName) return "";
      const raw = String(slugOrName).trim();
      const slug = raw
        .toLowerCase()
        .replace(/&/g, " ")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      const translated =
        resolveKey(DICTS[lang], `categories.${raw}`) ??
        resolveKey(DICTS[lang], `categories.${slug}`);
      if (typeof translated === "string") return translated;
      return raw;
    },
    [lang],
  );

  return (
    <I18nContext.Provider value={{ lang, setLang, t, formatDate, formatMoney, formatCategory }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be inside I18nProvider");
  return ctx;
}
