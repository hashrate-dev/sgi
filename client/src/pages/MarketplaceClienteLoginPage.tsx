import { useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import {
  requestPasswordReset,
  resendMarketplaceVerificationEmail,
  wakeUpBackend,
  isEmailNotVerifiedError,
} from "../lib/api";
import { isVercelOrPrimaryPublicHost } from "../lib/hashrateHosts";
import { RegistroAuthShell } from "../components/marketplace/RegistroAuthShell";
import { RegistroBrandPanel } from "../components/marketplace/RegistroBrandPanel";
import { MarketplaceSiteFooter } from "../components/marketplace/MarketplaceSiteFooter";
import { MarketplacePasswordField } from "../components/marketplace/MarketplacePasswordField";
import { useMarketplaceLang } from "../contexts/MarketplaceLanguageContext.js";
import { usePasskeyAutofillLogin } from "../hooks/usePasskeyAutofillLogin";
import {
  biometricErrorMessage,
  biometricLoginAvailable,
  loginWithDeviceBiometric,
} from "../lib/webauthnLogin";
import "../styles/marketplace-hashrate.css";
import "../styles/marketplace-auth-responsive.css";
import "../styles/facturacion.css";

export function MarketplaceClienteLoginPage() {
  const { t, lang } = useMarketplaceLang();
  const { user, loading, login, applyLoginResponse } = useAuth();
  const location = useLocation();
  const fromQuote = (location.state as { from?: string } | null)?.from === "quote";
  const fromSettings = (location.state as { from?: string } | null)?.from === "/settings";
  const afterLoginPath = fromSettings ? "/settings" : "/equipment";
  const loginLinkState = fromQuote ? { from: "quote" as const } : undefined;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [ready, setReady] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMsg, setResetMsg] = useState("");
  const [forgotMode, setForgotMode] = useState(false);
  const [showUnverifiedResend, setShowUnverifiedResend] = useState(false);
  const [unverifiedResendBusy, setUnverifiedResendBusy] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);
  const [bioReady, setBioReady] = useState(false);
  const bioAutofill = usePasskeyAutofillLogin(ready && !loading && !user && !forgotMode, applyLoginResponse);

  useEffect(() => {
    if (typeof window === "undefined" || window.location.hostname !== "127.0.0.1") return;
    const next = new URL(window.location.href);
    next.hostname = "localhost";
    window.location.replace(next.toString());
  }, []);

  useEffect(() => {
    const timeoutId = setTimeout(() => setReady(true), 25000);
    wakeUpBackend().finally(() => {
      clearTimeout(timeoutId);
      setReady(true);
    });
    return () => clearTimeout(timeoutId);
  }, []);

  useEffect(() => {
    const value = email.trim();
    if (!value.includes("@")) {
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
  }, [email]);

  if (!loading && user) {
    return (
      <Navigate
        to={afterLoginPath}
        replace
        state={fromQuote ? { openQuoteDrawer: true } : undefined}
      />
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setShowUnverifiedResend(false);
    setSubmitting(true);
    try {
      if (typeof window !== "undefined" && isVercelOrPrimaryPublicHost(window.location.hostname)) {
        await wakeUpBackend();
      }
      await login(email.trim(), password);
    } catch (err) {
      if (isEmailNotVerifiedError(err)) {
        setShowUnverifiedResend(true);
      }
      setError(err instanceof Error ? err.message : t("login.err_generic"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendActivation() {
    if (!email.trim()) {
      setError(t("login.forgot_email_required"));
      return;
    }
    setUnverifiedResendBusy(true);
    setResetMsg("");
    try {
      const r = await resendMarketplaceVerificationEmail(email.trim(), lang);
      setResetMsg(r.message || t("login.unverified_resend_ok"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("login.forgot_err_send"));
    } finally {
      setUnverifiedResendBusy(false);
    }
  }

  async function handleForgotPassword() {
    setError("");
    setResetMsg("");
    if (!email.trim()) {
      setError(t("login.forgot_email_required"));
      return;
    }
    setResetBusy(true);
    try {
      await requestPasswordReset(email.trim(), "marketplace", lang);
      setResetMsg(t("login.forgot_success"));
    } catch (err) {
      setResetMsg("");
      const raw = err instanceof Error ? err.message : t("login.forgot_err_start");
      const upper = raw.toUpperCase();
      const mailInvalid =
        upper.includes("MAIL INVALIDO") || upper.includes("INVALID EMAIL") || upper.includes("E-MAIL INVALID");
      setError(mailInvalid ? t("login.forgot_err_mail_invalid") : t("login.forgot_err_send"));
    } finally {
      setResetBusy(false);
    }
  }

  function handleForgotPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    void handleForgotPassword();
  }

  async function handleBiometricLogin() {
    setError("");
    setShowUnverifiedResend(false);
    setBioBusy(true);
    try {
      if (typeof window !== "undefined" && isVercelOrPrimaryPublicHost(window.location.hostname)) {
        await wakeUpBackend();
      }
      const session = await loginWithDeviceBiometric(email.trim() || undefined);
      applyLoginResponse(session);
    } catch (err) {
      if (isEmailNotVerifiedError(err)) setShowUnverifiedResend(true);
      setError(biometricErrorMessage(err, t("login.bio_cancel")));
    } finally {
      setBioBusy(false);
    }
  }

  const formTitle = forgotMode ? t("login.forgot_title") : t("login.form_title");
  const submitLabel = forgotMode
    ? resetBusy
      ? t("login.forgot_sending")
      : t("login.forgot_send_link")
    : !ready
      ? t("login.preparing")
      : submitting
        ? t("login.entering")
        : t("login.submit");

  return (
    <div className="marketplace-asic-page marketplace-registro-page marketplace-login-page marketplace-login-page--standalone">
      <div className="market-registro-page-bg" aria-hidden />
      <div id="app" data-page="marketplace-login">
        <main id="page-main" className="page-main page-main--market page-main--market--asic">
          <section className="market-registro-section">
            <div className="container-fluid market-registro-shell px-3 px-sm-4 px-xl-5">
              <div className="row g-3 g-lg-4 align-items-stretch market-registro-layout-row market-registro-layout-row--split">
                <aside
                  className="col-lg-6 d-none d-lg-flex market-registro-aside"
                  aria-label={t("login.aside_aria")}
                >
                  <div className="market-registro-aside-inner">
                    <RegistroBrandPanel variant="login" />
                  </div>
                </aside>

                <div className="col-12 col-lg-6 market-registro-form-col">
                  <div className="market-registro-hero-compact d-lg-none">
                    <RegistroBrandPanel compact variant="login" />
                  </div>

                  <RegistroAuthShell mode="login" loginLinkState={loginLinkState}>
                    <div
                      className={`market-registro-card market-registro-card--auth market-registro-card--login${forgotMode ? " market-registro-card--login-forgot" : ""}`}
                    >
                      <header className="market-registro-card__head market-registro-card__head--auth">
                        <h2 className="market-registro-card__title">{formTitle}</h2>
                        {!forgotMode ? (
                          <p className="market-registro-card__desc mb-0">{t("login.intro")}</p>
                        ) : (
                          <p className="market-registro-card__desc mb-0">{t("login.forgot_lead")}</p>
                        )}
                      </header>

                      <form
                        className="market-registro-form"
                        onSubmit={forgotMode ? handleForgotPasswordSubmit : (e) => void handleSubmit(e)}
                        noValidate
                      >
                        <div
                          className="market-registro-fieldset market-registro-fieldset--panel market-registro-fieldset--panel--wide"
                          role="group"
                          aria-labelledby="login-legend-cuenta"
                        >
                          <div id="login-legend-cuenta" className="market-registro-fieldset__legend">
                            <i className="bi bi-person-badge" aria-hidden />
                            {t("reg.legend_account")}
                          </div>

                          <div className="market-registro-field market-registro-email-wrap">
                            <label className="form-label market-registro-label" htmlFor="login-email">
                              {t("reg.email_label")}
                            </label>
                            <div className="hrs-auth-user-wrap">
                              <input
                                id="login-email"
                                type="email"
                                className="form-control"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                autoComplete="username webauthn"
                                placeholder={t("reg.email_ph")}
                                required
                              />
                              {!forgotMode && bioReady && bioAutofill === false ? (
                                <button
                                  type="button"
                                  className="hrs-auth-passkey-btn"
                                  disabled={bioBusy || submitting || !ready}
                                  aria-label={t("login.bio_device")}
                                  title={t("login.bio_device")}
                                  onClick={() => void handleBiometricLogin()}
                                >
                                  <i className={`bi ${bioBusy ? "bi-hourglass-split" : "bi-fingerprint"}`} aria-hidden />
                                </button>
                              ) : null}
                            </div>
                          </div>

                          {!forgotMode ? (
                            <>
                              <div className="market-registro-field">
                                <MarketplacePasswordField
                                  label={t("login.password")}
                                  value={password}
                                  onChange={(e) => setPassword(e.target.value)}
                                  autoComplete="current-password"
                                  labelClassName="form-label market-registro-label"
                                  wrapperClassName="mb-0"
                                  required
                                />
                              </div>
                              <div className="market-registro-login-forgot">
                                <button
                                  type="button"
                                  className="btn btn-link btn-sm market-registro-login-forgot__btn"
                                  onClick={() => {
                                    setError("");
                                    setResetMsg("");
                                    setForgotMode(true);
                                  }}
                                  disabled={resetBusy}
                                >
                                  {t("login.forgot_password")}
                                </button>
                              </div>
                            </>
                          ) : null}
                        </div>

                        {error ? (
                          <div className="alert alert-danger py-2 small mb-3" role="alert" aria-live="polite">
                            {error}
                          </div>
                        ) : null}

                        {showUnverifiedResend && !forgotMode ? (
                          <button
                            type="button"
                            className="btn btn-outline-success w-100 mb-3"
                            disabled={unverifiedResendBusy}
                            onClick={() => void handleResendActivation()}
                          >
                            {unverifiedResendBusy ? t("login.unverified_resend_busy") : t("login.unverified_resend")}
                          </button>
                        ) : null}

                        {resetMsg ? (
                          <div className="alert alert-success py-2 small mb-3" role="status">
                            {resetMsg}
                          </div>
                        ) : null}

                        <div className="market-registro-submit-row market-registro-submit-row--auth">
                          <div className="market-registro-submit-row__cta">
                            {forgotMode ? (
                              <div className="market-registro-login-submit-group">
                                <button
                                  type="button"
                                  className="btn btn-outline-secondary market-registro-login-submit-group__back"
                                  onClick={() => {
                                    setError("");
                                    setResetMsg("");
                                    setForgotMode(false);
                                  }}
                                >
                                  {t("login.forgot_back")}
                                </button>
                                <button
                                  type="submit"
                                  className="btn btn-success market-registro-submit"
                                  disabled={resetBusy}
                                >
                                  {submitLabel}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="submit"
                                className="btn btn-success market-registro-submit"
                                disabled={submitting || !ready}
                              >
                                {submitLabel}
                              </button>
                            )}
                          </div>

                          <div className="market-registro-auth-footer-links market-registro-auth-footer-links--solo-back">
                            <Link
                              to="/equipment"
                              className="market-registro-auth-footer-links__back text-decoration-none"
                            >
                              <i className="bi bi-arrow-left-short me-1" aria-hidden />
                              {t("login.back_shop")}
                            </Link>
                          </div>
                        </div>
                      </form>
                    </div>
                  </RegistroAuthShell>
                </div>
              </div>
            </div>
          </section>
        </main>
        <MarketplaceSiteFooter />
      </div>
    </div>
  );
}
