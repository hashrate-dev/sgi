import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { setStoredAuth, clearStoredAuth, getStoredToken, getStoredUser } from "../lib/auth";
import { clearMarketplaceCorpHomeCache } from "../lib/marketplaceCorpHomeCache.js";
import { clearMarketplaceVitrinaCache } from "../lib/marketplaceVitrinaCache.js";

function clearMarketplaceCatalogCaches(): void {
  clearMarketplaceVitrinaCache();
  clearMarketplaceCorpHomeCache();
}
import type { AuthUser } from "../lib/auth";
import { getMe, login as apiLogin, logoutApi, wakeUpBackend, type LoginResponse } from "../lib/api";

type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<AuthUser>;
  /** Tras registro marketplace o login: persiste token y actualiza estado. */
  applyLoginResponse: (r: LoginResponse) => void;
  /** Actualiza usuario desde `/api/me` (p. ej. tras cambiar permisos AdministradorB). */
  refreshSession: () => Promise<void>;
  /** Cierra sesión en servidor (borra cookie httpOnly) y limpia estado local. Devolver Promise para poder await antes de navegar. */
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const bootUser = typeof window !== "undefined" ? getStoredUser() : null;
  const [user, setUser] = useState<AuthUser | null>(bootUser);
  const [loading, setLoading] = useState(!bootUser);

  useEffect(() => {
    let cancelled = false;
    void wakeUpBackend();
    const t = setTimeout(() => {
      if (!cancelled && !getStoredUser()) {
        setLoading(false);
        setUser(null);
        clearStoredAuth();
      } else if (!cancelled) {
        setLoading(false);
      }
    }, 8000);
    getMe()
      .then(({ user: u }) => {
        if (!cancelled) {
          if (u) clearMarketplaceCatalogCaches();
          setUser(u);
        }
      })
      .catch(() => {
        if (!cancelled) {
          clearStoredAuth();
          setUser(null);
        }
      })
      .finally(() => {
        clearTimeout(t);
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, []);

  useEffect(() => {
    const win = typeof window !== "undefined" ? window : undefined;
    if (!win) return;
    (win as unknown as { __on401?: () => void }).__on401 = () => setUser(null);
    return () => {
      delete (win as unknown as { __on401?: () => void }).__on401;
    };
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const r = await apiLogin(username, password);
    clearMarketplaceCatalogCaches();
    setStoredAuth(r.token ?? null, r.user);
    setUser(r.user);
    return r.user;
  }, []);

  const applyLoginResponse = useCallback((r: LoginResponse) => {
    clearMarketplaceCatalogCaches();
    setStoredAuth(r.token ?? null, r.user);
    setUser(r.user);
  }, []);

  const refreshSession = useCallback(async () => {
    const { user: u } = await getMe();
    setStoredAuth(getStoredToken(), u);
    setUser(u);
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutApi();
    } catch {
      /* red / 401: igual limpiamos cliente; si la cookie sigue, el usuario puede reintentar */
    }
    clearStoredAuth();
    clearMarketplaceCatalogCaches();
    setUser(null);
  }, []);

  const value: AuthContextValue = { user, loading, login, applyLoginResponse, refreshSession, logout };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth debe usarse dentro de AuthProvider");
  return ctx;
}
