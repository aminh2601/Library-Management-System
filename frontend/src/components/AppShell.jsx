import React, { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Home,
  Compass,
  Library,
  LayoutDashboard,
  User,
  Search,
  LogOut,
  LogIn,
  Globe,
  Sun,
  Moon,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { useAudioPlayer } from "../context/AudioPlayerContext";
import { useI18n } from "../i18n";
import { apiFetch } from "../api";
import { PlayerBar } from "./PlayerBar";
import { NowPlayingPanel } from "./NowPlayingPanel";

const FEATURED_RAIL_CATEGORIES = [
  "classic-literature",
  "vietnamese-literature",
  "computer-science",
  "science",
  "philosophy",
];

export function AppShell() {
  const { user, counts, isStaff, logout, refreshMe } = useAuth();
  const { mobileOpen, setMobileOpen } = useAudioPlayer();
  const { t, lang, setLang, formatCategory } = useI18n();
  const { isLight, setLightMode } = useTheme();
  const [searchTerm, setSearchTerm] = useState("");
  const navigate = useNavigate();

  const handleSearch = (e) => {
    e.preventDefault();
    navigate(`/search?q=${encodeURIComponent(searchTerm.trim())}`);
  };

  const toggleLanguage = async () => {
    const next = lang === "vi" ? "en" : "vi";
    setLang(next);
    if (user) {
      try {
        await apiFetch("/me/profile", {
          method: "PATCH",
          body: { preferred_lang: next },
        });
        await refreshMe();
      } catch {
        // ignore transient sync error
      }
    }
  };

  return (
    <div className="folio-shell">
      <a href="#main-content" className="sr-only">
        {t("app.skipToContent")}
      </a>

      <div className="app-layout">
        <aside className="sidebar-rail" aria-label="Primary navigation">
          <Link to="/" className="brand">
            <span className="brand-mark">F</span>
            <span>{t("app.name")}</span>
          </Link>

          <nav className="rail-nav">
            <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              <Home size={17} />
              <span>{t("nav.home")}</span>
            </NavLink>
            <NavLink to="/search" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              <Compass size={17} />
              <span>{t("nav.search")}</span>
            </NavLink>
            <NavLink to="/library" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              <Library size={17} />
              <span>{t("nav.library")}</span>
              {user && counts.active_loans > 0 && (
                <span className="badge badge-amber" style={{ marginLeft: "auto" }}>
                  {counts.active_loans}
                </span>
              )}
            </NavLink>
            {isStaff && (
              <NavLink to="/dashboard" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
                <LayoutDashboard size={17} />
                <span>{t("nav.dashboard")}</span>
              </NavLink>
            )}
            {user && (
              <NavLink to="/profile" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
                <User size={17} />
                <span>{t("nav.profile")}</span>
              </NavLink>
            )}
          </nav>

          <div className="rail-divider" />

          <div className="sidebar-categories">
            <div className="sidebar-categories-label">{t("nav.featuredCategories")}</div>
            {FEATURED_RAIL_CATEGORIES.map((slug) => (
              <Link key={slug} to={`/search?category=${encodeURIComponent(slug)}`} className="rail-cat-link">
                {formatCategory(slug)}
              </Link>
            ))}
          </div>
        </aside>

        <div className="content-column">
          <header className="topbar">
            <Link to="/" className="brand topbar-brand-mobile">
              <span className="brand-mark">F</span>
              <span>{t("app.name")}</span>
            </Link>

            <form className="topbar-search" onSubmit={handleSearch} role="search">
              <Search size={15} className="topbar-search-icon" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t("app.searchPlaceholder")}
                aria-label={t("app.searchPlaceholder")}
              />
            </form>

            <div className="topbar-actions">
              <button
                type="button"
                className="btn-sm btn-outline"
                onClick={toggleLanguage}
                aria-label={lang.toUpperCase() + " " + t("app.language")}
                title={t("app.language")}
              >
                <Globe size={14} />
                <span>{lang.toUpperCase()}</span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={isLight}
                aria-label={t("app.lightMode")}
                title={t("app.lightModeHint")}
                className="theme-switch"
                onClick={() => setLightMode(!isLight)}
              >
                <span className="theme-switch-track" aria-hidden="true">
                  <span className="theme-switch-knob">
                    {isLight ? <Sun size={12} /> : <Moon size={12} />}
                  </span>
                </span>
              </button>

              {user ? (
                <>
                  <Link to="/profile" className="badge badge-amber" style={{ padding: "6px 12px", fontSize: 12 }}>
                    {user.name} · {user.role === "member" ? "Reader" : user.role}
                  </Link>
                  <button
                    type="button"
                    className="btn-sm btn-ghost"
                    aria-label={t("nav.signOut")}
                    onClick={async () => {
                      await logout();
                      navigate("/");
                    }}
                  >
                    <LogOut size={15} />
                    <span className="player-desktop-extra">{t("nav.signOut")}</span>
                  </button>
                </>
              ) : (
                <>
                  <Link to="/login" data-button="" className="btn-sm btn-ghost">
                      <LogIn size={15} />
                      <span>{t("nav.signIn")}</span>
                    </Link>
                  <Link to="/register" data-button="" className="btn-sm btn-amber">
                      {t("nav.register")}
                    </Link>
                </>
              )}
            </div>
          </header>

          <main id="main-content" className="main-content">
            <Outlet />
          </main>
        </div>
      </div>

      {mobileOpen && (
        <div
          className="drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <div className="drawer-panel">
            <NowPlayingPanel onClose={() => setMobileOpen(false)} />
          </div>
        </div>
      )}

      <PlayerBar />

      <nav className="mobile-nav" aria-label="Mobile navigation">
        <NavLink to="/" end>
          <Home size={18} />
          <span>{t("nav.home")}</span>
        </NavLink>
        <NavLink to="/search">
          <Compass size={18} />
          <span>{t("nav.search")}</span>
        </NavLink>
        <NavLink to="/library">
          <Library size={18} />
          <span>{t("nav.library")}</span>
        </NavLink>
        {isStaff ? (
          <NavLink to="/dashboard">
            <LayoutDashboard size={18} />
            <span>{t("nav.dashboard")}</span>
          </NavLink>
        ) : (
          <NavLink to={user ? "/profile" : "/login"}>
            <User size={18} />
            <span>{user ? t("nav.profile") : t("nav.signIn")}</span>
          </NavLink>
        )}
      </nav>
    </div>
  );
}
