import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { apiFetch } from "../api";
import { useI18n } from "../i18n";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [counts, setCounts] = useState({
    active_loans: 0,
    active_reservations: 0,
    unpaid_fines_vnd: 0,
    unread_notifications: 0,
  });
  const [loading, setLoading] = useState(true);
  const { setLang } = useI18n();

  const refreshMe = useCallback(async () => {
    try {
      const data = await apiFetch("/me");
      setUser(data.user);
      setCounts(data.counts);
      if (data.user?.preferred_lang) {
        setLang(data.user.preferred_lang);
      }
      return data.user;
    } catch {
      setUser(null);
      setCounts({
        active_loans: 0,
        active_reservations: 0,
        unpaid_fines_vnd: 0,
        unread_notifications: 0,
      });
      return null;
    } finally {
      setLoading(false);
    }
  }, [setLang]);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const login = useCallback(
    async (email, password) => {
      await apiFetch("/login", { method: "POST", body: { email, password } });
      return refreshMe();
    },
    [refreshMe],
  );

  const register = useCallback(
    async (payload) => {
      await apiFetch("/register", { method: "POST", body: payload });
      return refreshMe();
    },
    [refreshMe],
  );

  const logout = useCallback(async () => {
    await apiFetch("/logout", { method: "POST", body: {} });
    setUser(null);
  }, []);

  const isStaff = user?.role === "librarian" || user?.role === "admin";
  const isAdmin = user?.role === "admin";
  const isReader = user?.role === "member";

  return (
    <AuthContext.Provider
      value={{
        user,
        counts,
        loading,
        isGuest: !user,
        isReader,
        isStaff,
        isAdmin,
        login,
        register,
        logout,
        refreshMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be inside AuthProvider");
  return ctx;
}
