import React, { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { apiFetch } from "../api";
import { useAuth } from "../context/AuthContext";
import { useI18n } from "../i18n";

export function LoginPage() {
  const { login } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const returnTo = searchParams.get("returnTo") || "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await login(email, password);
      navigate(/^\/(?![\/\\])/.test(returnTo) ? returnTo : "/");
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <form onSubmit={onSubmit} className="panel" style={{ maxWidth: 440, margin: "24px auto", display: "flex", flexDirection: "column", gap: 14 }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>{t("auth.signInTitle")}</h1>
      {error && <div className="alert-error" role="alert">{error}</div>}
      <label>
        {t("auth.email")}
        <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        {t("auth.password")}
        <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <button type="submit" className="btn-amber">{t("nav.signIn")}</button>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
        <Link to="/forgot-password" className="muted">{t("auth.forgotLink")}</Link>
        <Link to="/register" style={{ color: "var(--amber-soft)", textDecoration: "underline" }}>{t("nav.register")}</Link>
      </div>
    </form>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await register({ name, email, password, phone, preferred_lang: lang });
      navigate("/");
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <form onSubmit={onSubmit} className="panel" style={{ maxWidth: 440, margin: "24px auto", display: "flex", flexDirection: "column", gap: 14 }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>{t("auth.registerTitle")}</h1>
      {error && <div className="alert-error" role="alert">{error}</div>}
      <label>
        {t("auth.name")}
        <input required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        {t("auth.email")}
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        {t("auth.password")}
        <input type="password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <label>
        {t("auth.phone")}
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+84..." />
      </label>
      <button type="submit" className="btn-amber">{t("nav.register")}</button>
      <div style={{ fontSize: 13 }} className="muted">
        {t("auth.haveAccount")}{" "}
        <Link to="/login" style={{ color: "var(--amber-soft)", textDecoration: "underline" }}>{t("nav.signIn")}</Link>
      </div>
    </form>
  );
}

export function ForgotPasswordPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");
    try {
      const res = await apiFetch("/password/forgot", { method: "POST", body: { email } });
      setMessage(res.message);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <form onSubmit={onSubmit} className="panel" style={{ maxWidth: 440, margin: "24px auto", display: "flex", flexDirection: "column", gap: 14 }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>{t("auth.forgotTitle")}</h1>
      {error && <div className="alert-error" role="alert">{error}</div>}
      {message && <div className="alert-success">{message}</div>}
      <label>
        {t("auth.email")}
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <button type="submit" className="btn-amber">{t("auth.sendReset")}</button>
      <Link to="/login" className="muted" style={{ fontSize: 13 }}>{t("auth.backToSignIn")}</Link>
    </form>
  );
}

export function ResetPasswordPage() {
  const { t } = useI18n();
  const [searchParams] = useSearchParams();
  const [token, setToken] = useState(searchParams.get("token") || "");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");
    try {
      const res = await apiFetch("/password/reset", { method: "POST", body: { token, password } });
      setMessage(res.message);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <form onSubmit={onSubmit} className="panel" style={{ maxWidth: 440, margin: "24px auto", display: "flex", flexDirection: "column", gap: 14 }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>{t("auth.resetTitle")}</h1>
      {error && <div className="alert-error" role="alert">{error}</div>}
      {message && <div className="alert-success">{message}</div>}
      <label>
        {t("auth.resetToken")}
        <input required value={token} onChange={(e) => setToken(e.target.value)} />
      </label>
      <label>
        {t("auth.password")}
        <input type="password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <button type="submit" className="btn-amber">{t("auth.confirmReset")}</button>
      <Link to="/login" className="muted" style={{ fontSize: 13 }}>{t("auth.backToSignIn")}</Link>
    </form>
  );
}
