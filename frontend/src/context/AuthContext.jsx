import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { apiFetch } from "../api";
import { useI18n } from "../i18n";

const emptyCounts = { active_loans: 0, active_reservations: 0, unpaid_fines_vnd: 0, unread_notifications: 0 };
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const generation = useRef(0);
  const [counts, setCounts] = useState(emptyCounts);
  const [loading, setLoading] = useState(true);
  const { setLang } = useI18n();

  const refreshMe = useCallback(async (required = false) => {
    const request = ++generation.current;
    try {
      const data = await apiFetch("/me");
      if (request !== generation.current) return null;
      setUser(data.user);
      setCounts(data.counts);
      if (data.user?.preferred_lang) {
        setLang(data.user.preferred_lang);
      }
      return data.user;
    } catch (err) {
      if (request !== generation.current) return null;
      if (err.status === 401) {
        setUser(null);
        setCounts(emptyCounts);
      }
      if (required === true) throw err;
      return null;
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [setLang]);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const login = useCallback(
    async (email, password) => {
      await apiFetch("/login", { method: "POST", body: { email, password } });
      return refreshMe(true);
    },
    [refreshMe],
  );

  const register = useCallback(
    async (payload) => {
      await apiFetch("/register", { method: "POST", body: payload });
      return refreshMe(true);
    },
    [refreshMe],
  );

  const logout = useCallback(async () => {
    await apiFetch("/logout", { method: "POST", body: {} });
    generation.current++;
    setUser(null);
    setCounts(emptyCounts);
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
