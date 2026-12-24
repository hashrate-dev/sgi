import { useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useMarketplaceLang } from "../contexts/MarketplaceLanguageContext.js";
import { MarketplaceSiteHeader } from "../components/marketplace/MarketplaceSiteHeader";
import { MarketplaceSiteFooter } from "../components/marketplace/MarketplaceSiteFooter";
import { MARKETPLACE } from "../lib/marketplacePaths.js";
import {
  biometricErrorMessage,
  biometricUiAvailable,
  deviceBiometricAvailable,
  disableDeviceBiometric,
  registerDeviceBiometric,
} from "../lib/webauthnLogin";
import { getWebAuthnStatus } from "../lib/api";
import "../styles/marketplace-hashrate.css";

export function ClienteSettingsPage() {
  const { user, loading } = useAuth();
  const { t } = useMarketplaceLang();
  const location = useLocation();
  const fromNewAccount = (location.state as { from?: string } | null)?.from === "new-account";
  const [enrolled, setEnrolled] = useState(false);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [deviceOk, setDeviceOk] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || window.location.hostname !== "127.0.0.1") return;
    const next = new URL(window.location.href);
    next.hostname = "localhost";
    window.location.replace(next.toString());
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (biometricUiAvailable()) setDeviceOk(true);
    void deviceBiometricAvailable().then((ok) => {
      if (!cancelled && ok) setDeviceOk(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!user || user.role !== "cliente") return;
    let cancelled = false;
    void getWebAuthnStatus()
      .then((status) => {
        if (cancelled) return;
        setEnrolled(status.enrolled);
        setCount(status.count);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t("settings.bio_load_fail"));
      });
    return () => {
      cancelled = true;
    };
  }, [user, t]);

  if (!loading && !user) {
    return <Navigate to={MARKETPLACE.clientLogin} replace state={{ from: "/settings" }} />;
  }
  if (!loading && user && user.role !== "cliente") {
    return <Navigate to="/" replace />;
  }

  async function handleActivate() {
    if (!user) return;
    setError("");
    setMsg("");
    setBusy(true);
    try {
      await registerDeviceBiometric(user.email || user.username);
      const status = await getWebAuthnStatus();
      setEnrolled(status.enrolled);
      setCount(status.count);
      setMsg(t("settings.bio_on_ok"));
    } catch (err) {
      setError(biometricErrorMessage(err, t("settings.bio_on_fail")));
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable() {
    if (!user) return;
    setError("");
    setMsg("");
    setBusy(true);
    try {
      await disableDeviceBiometric(user.email || user.username);
      setEnrolled(false);
      setCount(0);
      setMsg(t("settings.bio_off_ok"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("settings.bio_off_fail"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="marketplace-asic-page marketplace-registro-page">
      <div id="app" data-page="cliente-settings">
        <MarketplaceSiteHeader />
        <main className="page-main page-main--market page-main--market--asic">
          <section className="market-registro-section">
            <div className="container py-4" style={{ maxWidth: 640 }}>
              <div className="market-registro-card market-registro-card--auth p-4">
                <h1 className="market-registro-card__title">{t("settings.title")}</h1>
                {fromNewAccount ? <p className="market-registro-card__desc">{t("settings.bio_new_lead")}</p> : null}
                <p className="market-registro-card__desc">{t("settings.bio_lead")}</p>
                <p className="market-bio-enroll__note">{t("settings.bio_note")}</p>
                <p className="mb-3">
                  <strong>{enrolled ? t("settings.bio_status_on") : t("settings.bio_status_off")}</strong>
                  {enrolled ? ` · ${count}` : ""}
                </p>
                {!deviceOk ? <p className="text-muted small">{t("settings.bio_device_no")}</p> : null}
                {error ? (
                  <div className="alert alert-danger py-2 small" role="alert">
                    {error}
                  </div>
                ) : null}
                {msg ? (
                  <div className="alert alert-success py-2 small" role="status">
                    {msg}
                  </div>
                ) : null}
                {enrolled ? (
                  <button type="button" className="btn btn-outline-secondary w-100" disabled={busy} onClick={() => void handleDisable()}>
                    {busy ? t("settings.bio_busy") : t("settings.bio_disable")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-success w-100"
                    disabled={busy || !deviceOk}
                    onClick={() => void handleActivate()}
                  >
                    {busy ? t("settings.bio_busy") : t("settings.bio_enable")}
                  </button>
                )}
                <p className="mt-3 mb-0">
                  <Link to={MARKETPLACE.catalog}>{fromNewAccount ? t("settings.bio_continue") : t("login.back_shop")}</Link>
                </p>
              </div>
            </div>
          </section>
        </main>
        <MarketplaceSiteFooter />
      </div>
    </div>
  );
}
