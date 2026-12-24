import { useEffect, useState } from "react";
import { Flex, Heading, Text } from "@chakra-ui/react";
import { useAuth } from "../contexts/AuthContext";
import { getWebAuthnStatus } from "../lib/api";
import {
  biometricErrorMessage,
  biometricUiAvailable,
  deviceBiometricAvailable,
  disableDeviceBiometric,
  registerDeviceBiometric,
} from "../lib/webauthnLogin";
import { AppCard } from "./ui";

export function BiometricSettingsPanel() {
  const { user } = useAuth();
  const [enrolled, setEnrolled] = useState(false);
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
    if (!user) return;
    let cancelled = false;
    void getWebAuthnStatus()
      .then((status) => {
        if (cancelled) return;
        setEnrolled(status.enrolled);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "No se pudo consultar el acceso con la cara.");
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  async function handleToggle() {
    if (!user || busy) return;
    setError("");
    setMsg("");
    setBusy(true);
    try {
      if (enrolled) {
        await disableDeviceBiometric(user.email || user.username);
        setEnrolled(false);
        setMsg("El acceso con la cara quedó desactivado.");
      } else {
        await registerDeviceBiometric(user.email || user.username);
        const status = await getWebAuthnStatus();
        setEnrolled(status.enrolled);
        setMsg("Listo. La próxima vez podés entrar con la cara.");
      }
    } catch (err) {
      setError(
        biometricErrorMessage(err, enrolled ? "No se pudo desactivar. Probá de nuevo." : "No se pudo activar. Probá de nuevo.")
      );
    } finally {
      setBusy(false);
    }
  }

  const desc = busy
    ? "Confirmá en tu dispositivo…"
    : error
      ? error
      : msg
        ? msg
        : !deviceOk
          ? "Este equipo no ofrece cara, huella o PIN."
          : enrolled
            ? "Activado. Tocá para desactivarlo."
            : "Desactivado. Activalo vos desde acá, cuando quieras.";

  const blocked = busy || (!enrolled && !deviceOk);

  return (
    <button
      type="button"
      onClick={() => void handleToggle()}
      disabled={blocked}
      style={{
        display: "block",
        width: "100%",
        height: "100%",
        textAlign: "left",
        cursor: blocked ? "not-allowed" : "pointer",
        background: "transparent",
        border: 0,
        padding: 0,
      }}
    >
      <AppCard className="reportes-card mineria-hub-card sgi-menu-tile" h="100%" minH={{ base: "176px", md: "176px" }}>
        <Flex className="reportes-card-icon" mb={3}>
          <i className="bi bi-person-bounding-box" aria-hidden />
        </Flex>
        <Heading as="h3" className="reportes-card-title">
          Acceso con la cara
        </Heading>
        <Text className="reportes-card-desc">{desc}</Text>
      </AppCard>
    </button>
  );
}
