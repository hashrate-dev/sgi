import { Navigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { MARKETPLACE } from "../lib/marketplacePaths.js";
import { getBrowserHostname, isPrimaryPublicHost } from "../lib/hashrateHosts";
import { ProtectedRoute } from "../components/ProtectedRoute";
import { ProtectedAppLayout } from "../components/ProtectedAppLayout";
import { MarketplaceLanguageProvider } from "../contexts/MarketplaceLanguageContext";
import { ConfiguracionPage } from "./ConfiguracionPage.tsx";
import { ClienteSettingsPage } from "./ClienteSettingsPage";

/** `/settings`: el cliente configura su acceso con la cara. El personal interno sigue en Configuración. */
export function SettingsRoute() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="d-flex align-items-center justify-content-center min-vh-100" role="status">
        <div className="spinner-border text-success" aria-label="Espere un momento" />
      </div>
    );
  }
  if (!user) {
    const staffHost = !isPrimaryPublicHost(getBrowserHostname());
    return (
      <Navigate
        to={staffHost ? "/login" : MARKETPLACE.clientLogin}
        replace
        state={{ from: "/settings" }}
      />
    );
  }
  if (user.role === "cliente") {
    return (
      <MarketplaceLanguageProvider>
        <ClienteSettingsPage />
      </MarketplaceLanguageProvider>
    );
  }
  return (
    <ProtectedRoute>
      <ProtectedAppLayout>
        <ConfiguracionPage />
      </ProtectedAppLayout>
    </ProtectedRoute>
  );
}
