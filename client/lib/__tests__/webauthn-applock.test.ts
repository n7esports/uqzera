// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAppLockRecord,
  disableAppLockWebAuthn,
  isWebAuthnSupported,
  loadAppLockRecord,
  registerAppLockWebAuthn,
  saveAppLockRecord,
  verifyAppLockWebAuthn,
} from "../appLock";

describe("WebAuthn / Passkey App Lock", () => {
  const createMock = vi.fn();
  const getMock = vi.fn();
  const originalPublicKeyCredential = (
    globalThis as unknown as { PublicKeyCredential?: unknown }
  ).PublicKeyCredential;
  const originalCredentials = navigator.credentials;

  beforeEach(() => {
    window.localStorage.clear();
    createMock.mockReset();
    getMock.mockReset();

    Object.defineProperty(window, "PublicKeyCredential", {
      value: class MockPublicKeyCredential {},
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, "credentials", {
      value: {
        create: createMock,
        get: getMock,
      },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "PublicKeyCredential", {
      value: originalPublicKeyCredential,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, "credentials", {
      value: originalCredentials,
      configurable: true,
      writable: true,
    });
    window.localStorage.clear();
  });

  it("registers a local Passkey credential with userVerification required and persists only credentialId + flag", async () => {
    expect(isWebAuthnSupported()).toBe(true);

    const baseRecord = await createAppLockRecord("1234");
    saveAppLockRecord(baseRecord);

    const rawIdBytes = new Uint8Array([10, 20, 30, 40, 50, 60]);
    createMock.mockResolvedValueOnce({
      id: "mock-cred-id",
      rawId: rawIdBytes.buffer,
      type: "public-key",
    });

    const credId = await registerAppLockWebAuthn();
    expect(credId).toBeTruthy();
    expect(createMock).toHaveBeenCalledTimes(1);

    const createArgs = createMock.mock.calls[0][0] as CredentialCreationOptions;
    expect(createArgs.publicKey?.authenticatorSelection?.userVerification).toBe(
      "required",
    );

    const saved = loadAppLockRecord();
    expect(saved?.webAuthnEnabled).toBe(true);
    expect(saved?.webAuthnCredentialId).toBe(credId);
    expect(saved?.pinHash).toBe(baseRecord.pinHash);
  });

  it("unlocks successfully when navigator.credentials.get returns a valid assertion", async () => {
    const baseRecord = await createAppLockRecord("4321");
    saveAppLockRecord(baseRecord);

    const rawIdBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    createMock.mockResolvedValueOnce({
      id: "cred-1",
      rawId: rawIdBytes.buffer,
      type: "public-key",
    });
    await registerAppLockWebAuthn();

    getMock.mockResolvedValueOnce({
      id: "cred-1",
      type: "public-key",
    });

    const loaded = loadAppLockRecord();
    expect(loaded).not.toBeNull();
    const ok = await verifyAppLockWebAuthn(loaded!);
    expect(ok).toBe(true);
    expect(getMock).toHaveBeenCalledTimes(1);

    const getArgs = getMock.mock.calls[0][0] as CredentialRequestOptions;
    expect(getArgs.publicKey?.userVerification).toBe("required");
    expect(getArgs.publicKey?.allowCredentials?.length).toBe(1);
  });

  it("falls back cleanly (returns false) when navigator.credentials.get rejects or returns null", async () => {
    const baseRecord = await createAppLockRecord("9876");
    saveAppLockRecord({
      ...baseRecord,
      webAuthnEnabled: true,
      webAuthnCredentialId: btoa("fake-cred-id"),
    });

    const loaded = loadAppLockRecord()!;

    getMock.mockRejectedValueOnce(new Error("User cancelled"));
    expect(await verifyAppLockWebAuthn(loaded)).toBe(false);

    getMock.mockResolvedValueOnce(null);
    expect(await verifyAppLockWebAuthn(loaded)).toBe(false);
  });

  it("disables WebAuthn unlock without removing the underlying PIN record", async () => {
    const baseRecord = await createAppLockRecord("2468");
    saveAppLockRecord({
      ...baseRecord,
      webAuthnEnabled: true,
      webAuthnCredentialId: btoa("cred-to-remove"),
    });

    disableAppLockWebAuthn();
    const after = loadAppLockRecord();
    expect(after).not.toBeNull();
    expect(after?.webAuthnEnabled).toBe(false);
    expect(after?.webAuthnCredentialId).toBeUndefined();
    expect(after?.pinHash).toBe(baseRecord.pinHash);
    expect(await verifyAppLockWebAuthn(after!)).toBe(false);
  });
});
