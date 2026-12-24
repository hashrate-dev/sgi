import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
  WebAuthnError,
} from "@simplewebauthn/browser";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/browser";
import {
  webAuthnDisable,
  webAuthnLoginAvailable,
  webAuthnLoginOptions,
  webAuthnLoginVerify,
  webAuthnRegisterOptions,
  webAuthnRegisterVerify,
  type LoginResponse,
} from "./api";

const SKIP_PREFIX = "hrs-bio-skip:";
const ON_PREFIX = "hrs-bio-on:";
const SKIP_MS = 21 * 24 * 60 * 60 * 1000;

function normEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function markBiometricEnabled(email: string): void {
  const key = normEmail(email);
  if (!key) return;
  try {
    localStorage.setItem(ON_PREFIX + key, "1");
    localStorage.removeItem(SKIP_PREFIX + key);
  } catch {
    /* storage bloqueado */
  }
}

export function markBiometricSkipped(email: string): void {
  const key = normEmail(email);
  if (!key) return;
  try {
    localStorage.setItem(SKIP_PREFIX + key, String(Date.now()));
  } catch {
    /* storage bloqueado */
  }
}

export function biometricSkippedRecently(email: string): boolean {
  const key = normEmail(email);
  if (!key) return false;
  try {
    const raw = localStorage.getItem(SKIP_PREFIX + key);
    const at = raw ? Number(raw) : NaN;
    return Number.isFinite(at) && Date.now() - at < SKIP_MS;
  } catch {
    return false;
  }
}

export function biometricMarkedOnDevice(email: string): boolean {
  const key = normEmail(email);
  if (!key) return false;
  try {
    return localStorage.getItem(ON_PREFIX + key) === "1";
  } catch {
    return false;
  }
}

export function biometricUiAvailable(): boolean {
  if (typeof window === "undefined" || !window.isSecureContext) return false;
  return browserSupportsWebAuthn();
}

export async function deviceBiometricAvailable(): Promise<boolean> {
  if (!biometricUiAvailable()) return false;
  try {
    return await platformAuthenticatorIsAvailable();
  } catch {
    return false;
  }
}

export async function biometricAutofillAvailable(): Promise<boolean> {
  if (typeof window === "undefined" || !browserSupportsWebAuthn()) return false;
  try {
    return await browserSupportsWebAuthnAutofill();
  } catch {
    return false;
  }
}

export function biometricErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof WebAuthnError) {
    if (err.code === "ERROR_CEREMONY_ABORTED" || err.name === "NotAllowedError") {
      return fallback;
    }
  }
  if (err instanceof Error && err.name === "NotAllowedError") return fallback;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export async function biometricLoginAvailable(email: string): Promise<boolean> {
  const key = normEmail(email);
  if (!key) return false;
  try {
    const result = await webAuthnLoginAvailable(key);
    return result.available === true;
  } catch {
    return false;
  }
}

export async function disableDeviceBiometric(email: string): Promise<void> {
  await webAuthnDisable();
  const key = normEmail(email);
  if (!key) return;
  try {
    localStorage.removeItem(ON_PREFIX + key);
  } catch {
    /* storage bloqueado */
  }
}

export async function registerDeviceBiometric(email: string): Promise<void> {
  const started = await webAuthnRegisterOptions();
  const response: RegistrationResponseJSON = await startRegistration({
    optionsJSON: started.options as PublicKeyCredentialCreationOptionsJSON,
  });
  await webAuthnRegisterVerify(started.challengeId, response);
  markBiometricEnabled(email);
}

export async function loginWithDeviceBiometric(email?: string): Promise<LoginResponse> {
  const started = await webAuthnLoginOptions(email?.trim() || undefined);
  const response: AuthenticationResponseJSON = await startAuthentication({
    optionsJSON: started.options as PublicKeyCredentialRequestOptionsJSON,
  });
  const session = await webAuthnLoginVerify(started.challengeId, response);
  const savedEmail = session.user.email || session.user.username;
  if (savedEmail) markBiometricEnabled(savedEmail);
  return session;
}

export function cancelPasskeyCeremony(): void {
  try {
    WebAuthnAbortService.cancelCeremony();
  } catch {
    /* sin ceremonia activa */
  }
}

export async function loginWithBiometricAutofill(): Promise<LoginResponse | null> {
  if (!(await biometricAutofillAvailable())) return null;
  const started = await webAuthnLoginOptions();
  const response = await startAuthentication({
    optionsJSON: started.options as PublicKeyCredentialRequestOptionsJSON,
    useBrowserAutofill: true,
  });
  const session = await webAuthnLoginVerify(started.challengeId, response);
  const savedEmail = session.user.email || session.user.username;
  if (savedEmail) markBiometricEnabled(savedEmail);
  return session;
}
