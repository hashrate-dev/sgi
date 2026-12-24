import { useEffect, useState } from "react";
import type { LoginResponse } from "../lib/api";
import {
  biometricAutofillAvailable,
  cancelPasskeyCeremony,
  loginWithBiometricAutofill,
} from "../lib/webauthnLogin";

export function usePasskeyAutofillLogin(
  enabled: boolean,
  onSuccess: (session: LoginResponse) => void,
): boolean | null {
  const [autofillSupported, setAutofillSupported] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void biometricAutofillAvailable().then((ok) => {
      if (!cancelled) setAutofillSupported(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void loginWithBiometricAutofill()
      .then((session) => {
        if (!cancelled && session) onSuccess(session);
      })
      .catch(() => {
        /* Si cancela o el navegador no ofrece la llave, sigue el ingreso con contraseña. */
      });
    return () => {
      cancelled = true;
      cancelPasskeyCeremony();
    };
  }, [enabled, onSuccess]);

  return autofillSupported;
}
