import { useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { MarketplacePasswordField } from "../components/marketplace/MarketplacePasswordField";
import { useAuth } from "../contexts/AuthContext";
import { lectorDefaultLandingPath } from "../lib/auth";
import { requestPasswordReset, setApiBaseUrl, wakeUpBackend } from "../lib/api";
import { usePasskeyAutofillLogin } from "../hooks/usePasskeyAutofillLogin";
import {
  biometricErrorMessage,
  biometricLoginAvailable,
  loginWithDeviceBiometric,
} from "../lib/webauthnLogin";
import { MARKETPLACE, sgiHome } from "../lib/marketplacePaths";
import { isVercelOrPrimaryPublicHost } from "../lib/hashrateHosts";
import "../styles/facturacion.css";

import { HASHRATE_SPACE_LOGO } from "../lib/marketplaceWpAssets.js";
const HASHRATE_LOGO = HASHRATE_SPACE_LOGO;

export function LoginPage() {
  const { user, login, applyLoginResponse } = useAuth();
  const location = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [ready, setReady] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMsg, setResetMsg] = useState("");
  const [bioReady, setBioReady] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);
  const bioAutofill = usePasskeyAutofillLogin(ready && !user, applyLoginResponse);

  useEffect(() => {
    if (typeof window === "undefined" || window.location.hostname !== "127.0.0.1") return;
    const next = new URL(window.location.href);
    next.hostname = "localhost";
    window.location.replace(next.toString());
  }, []);

  // En Vercel: warmup (DB+app) antes de permitir login. En Render: health.
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 25000); // fallback: habilitar tras 25s
    wakeUpBackend().finally(() => {
      clearTimeout(t);
      setReady(true);
    });
    return () => clearTimeout(t);
  }, []);

  // Plan B (oculto): /login?api=URL guarda la URL del backend en localStorage; el usuario no ve nada.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const apiUrl = params.get("api");
    const host = window.location.hostname;
    const isLocalHost =
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.endsWith(".local");
    // Solo en entorno local permitimos override oculto de API.
    if (isLocalHost && apiUrl && apiUrl.startsWith("http")) {
      setApiBaseUrl(apiUrl);
      window.history.replaceState({}, "", location.pathname + (location.hash || ""));
    }
  }, [location.search, location.pathname, location.hash]);

  useEffect(() => {
    const value = username.trim();
    if (!value) {
      setBioReady(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void biometricLoginAvailable(value).then((ok) => {
        if (!cancelled) setBioReady(ok);
      });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username]);

  async function handlePasskeyLogin() {
    setError("");
    setBioBusy(true);
    try {
      const session = await loginWithDeviceBiometric(username.trim() || undefined);
      applyLoginResponse(session);
    } catch (err) {
      setError(biometricErrorMessage(err, "No se pudo confirmar el acceso en este dispositivo."));
    } finally {
      setBioBusy(false);
    }
  }

  if (user) {
    const from = (location.state as { from?: string | { pathname?: string } } | null)?.from;
    const fromPath = typeof from === "string" ? from : from?.pathname;
    let to = sgiHome();
    if (fromPath === "/settings") to = "/settings";
    else if (user.role === "cliente") to = MARKETPLACE.catalog;
    else if (user.role === "lector") {
      to = lectorDefaultLandingPath(user);
    }
    return <Navigate to={to} replace />;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (isVercelOrPrimaryPublicHost(window.location.hostname)) {
        await wakeUpBackend();
      }
      await login(username.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al iniciar sesión");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotPassword() {
    setError("");
    setResetMsg("");
    if (!username.trim()) {
      setError("Ingresá tu correo para enviarte el enlace de recuperación.");
      return;
    }
    setResetBusy(true);
    try {
      await requestPasswordReset(username.trim(), "sgi");
      // En el login no mostramos detalles sensibles (token/URL de desarrollo).
      setResetMsg("Te enviamos un enlace para restablecer la contraseña. Revisá tu correo (incluido spam).");
    } catch (err) {
      setResetMsg("");
      const raw = err instanceof Error ? err.message : "No se pudo iniciar el restablecimiento.";
      setError(raw.toUpperCase().includes("MAIL INVALIDO") ? "MAIL INVALIDO" : "No pudimos enviar el enlace en este momento. Probá nuevamente en unos minutos.");
    } finally {
      setResetBusy(false);
    }
  }

  return (
    <div className="hrs-login-page">
      <div className="container py-5">
        <div className="row justify-content-center">
          <div className="col-lg-4 col-md-6">
            <div className="hrs-card hrs-auth-card p-4">
            <img src={HASHRATE_LOGO} alt="Hashrate Space" className="hrs-auth-logo" />
            <p className="text-muted text-center mb-4 hrs-auth-lead">Ingresa a Hashrate Space</p>
            <form onSubmit={handleSubmit}>
              <div className="mb-3 hrs-auth-user-wrap">
                <input
                  type="text"
                  className="form-control hrs-auth-input"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username webauthn"
                  placeholder="Usuario o correo"
                  aria-label="Usuario o correo"
                  required
                />
                {bioReady && bioAutofill === false ? (
                  <button
                    type="button"
                    className="hrs-auth-passkey-btn"
                    disabled={bioBusy || submitting || !ready}
                    aria-label="Entrar con el dispositivo"
                    title="Entrar con el dispositivo"
                    onClick={() => void handlePasskeyLogin()}
                  >
                    <i className={`bi ${bioBusy ? "bi-hourglass-split" : "bi-fingerprint"}`} aria-hidden />
                  </button>
                ) : null}
              </div>
              <MarketplacePasswordField
                label="Contraseña"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="Contraseña"
                inputClassName="form-control hrs-auth-input"
                labelClassName="visually-hidden"
                required
              />
              <div className="d-flex justify-content-end mb-3">
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 text-decoration-none"
                  onClick={() => void handleForgotPassword()}
                  disabled={resetBusy}
                >
                  {resetBusy ? "Enviando..." : "Olvidé mi contraseña"}
                </button>
              </div>
              {error && (
                <div className="alert alert-danger py-2 small" role="alert">
                  {error}
                </div>
              )}
              {resetMsg && (
                <div className="alert alert-success py-2 small" role="status">
                  {resetMsg}
                </div>
              )}
              <button type="submit" className="btn hrs-auth-continue-btn w-100" disabled={submitting || !ready}>
                {!ready ? "Preparando..." : submitting ? "Entrando..." : "Entrar"}
              </button>
            </form>
            <p className="text-center small text-muted mt-3 mb-0">
              <Link to={MARKETPLACE.catalog} className="text-decoration-none">
                <i className="bi bi-bag-heart me-1" aria-hidden />
                Tienda online
              </Link>
            </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
