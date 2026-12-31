// @vitest-environment jsdom
import "fake-indexeddb/auto";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCryptographicAccount,
  confirmAccountRecoveryKit,
  unlockCryptographicAccountWithPassphrase,
  unlockCryptographicAccountWithPasskey,
  restoreVaultFromRecoveryKit,
  loadLocalVaultAccount,
  lockVaultSession,
  isVaultSessionActive,
  validateCrockfordCodeLive,
  evaluatePassphraseStrength,
  VAULT_ACCOUNT_STORAGE_KEY,
  VAULT_SESSION_ACTIVE_KEY,
} from "../vaultAuth";
import { useVaultStore } from "../../store/useVaultStore";
import { database } from "../vault";
import { VaultAuthGate } from "../../components/auth/VaultAuthGate";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: React.ReactElement): HTMLElement {
  unmount();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(node);
  });
  return container;
}

function unmount(): void {
  if (root) {
    act(() => {
      root!.unmount();
    });
    root = null;
  }
  if (container) {
    container.remove();
    container = null;
  }
}

function byTestId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.querySelector(`[data-testid="${id}"]`);
  if (!el) throw new Error(`Missing element with data-testid="${id}"`);
  return el as T;
}

async function flushUi(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
}

describe("Cryptographic Account Creation, Unlock & Restore (v1.11.3)", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    await database.open();
    await Promise.all(database.tables.map((t) => t.clear()));
    useVaultStore.setState({
      isReady: false,
      initError: null,
      initErrorCode: null,
      vaultKey: null,
      identity: null,
      profile: null,
      recoveryState: "HEALTHY",
      provisionalRecoveryKit: null,
      finalizedRecoveryKitId: null,
    });
  });

  afterEach(() => {
    unmount();
    vi.restoreAllMocks();
  });

  it("creates a cryptographic identity with Master Passphrase (pw-v1 + root-pw-v1), confirms Recovery Kit, locks, and unlocks", async () => {
    expect(evaluatePassphraseStrength("short").score).toBe(1);
    expect(evaluatePassphraseStrength("Correct-Horse-Battery-99!").score).toBe(4);

    const created = await createCryptographicAccount({
      alias: "Alice Node",
      accessFactor: "passphrase",
      passphrase: "Correct-Horse-Battery-99!",
    });

    expect(created.manifest.accessFactor).toBe("passphrase");
    expect(created.manifest.unlockSlot.scheme).toBe("pw-v1");
    expect(created.manifest.rootSlot.scheme).toBe("root-pw-v1");
    expect(created.manifest.recoverySlot.scheme).toBe("rk-v1");
    expect(created.manifest.recoveryKitConfirmed).toBe(false);
    expect(useVaultStore.getState().recoveryState).toBe("RECOVERY_CRITICAL_KIT_MISSING");

    // Live Crockford CRC-10 check
    expect(validateCrockfordCodeLive(created.preparedKit.crockfordCode).valid).toBe(true);
    expect(validateCrockfordCodeLive("0000-0000-0000-0000-0000-0000-0668").valid).toBe(false);

    // Finalize Recovery Kit via .uqzera-key file read-back
    const confirmed = await confirmAccountRecoveryKit({
      uqzeraKeyFileBytes: created.preparedKit.uqzeraKeyFileBytes,
      vmk: created.vmk,
      identity: created.identity,
      alias: "Alice Node",
    });
    expect(confirmed.verifiedMethod).toBe("file");
    expect(loadLocalVaultAccount()?.recoveryKitConfirmed).toBe(true);
    expect(isVaultSessionActive()).toBe(true);
    expect(useVaultStore.getState().isReady).toBe(true);

    const originalSignPub = new Uint8Array(created.identity.signingPublicKey);
    // Lock session -> clears memory keys without violating useVaultStore invariants
    lockVaultSession();
    expect(isVaultSessionActive()).toBe(false);
    expect(useVaultStore.getState().isReady).toBe(false);
    expect("isUnlocked" in useVaultStore.getState()).toBe(false);
    expect("lockVault" in useVaultStore.getState()).toBe(false);

    // Wrong passphrase fails closed
    await expect(
      unlockCryptographicAccountWithPassphrase("Wrong-Passphrase-123!"),
    ).rejects.toThrow();

    // Correct passphrase unwraps VMK and restores identity
    const unlocked = await unlockCryptographicAccountWithPassphrase("Correct-Horse-Battery-99!");
    expect(unlocked.identity.signingPublicKey).toEqual(originalSignPub);
    expect(useVaultStore.getState().isReady).toBe(true);
    expect(isVaultSessionActive()).toBe(true);
  });

  it("creates and unlocks a WebAuthn Passkey PRF (prf-v1 + root-prf-v1) account", async () => {
    const fixedPrfOut = crypto.getRandomValues(new Uint8Array(32));
    const credId = crypto.getRandomValues(new Uint8Array(16));

    const mockCreate = vi.fn(async () => ({
      id: "cred-1",
      rawId: credId.buffer.slice(0),
      type: "public-key",
      getClientExtensionResults: () => ({
        prf: { results: { first: fixedPrfOut.buffer.slice(0) } },
      }),
    }));
    const mockGet = vi.fn(async () => ({
      id: "cred-1",
      rawId: credId.buffer.slice(0),
      type: "public-key",
      getClientExtensionResults: () => ({
        prf: { results: { first: fixedPrfOut.buffer.slice(0) } },
      }),
    }));

    Object.defineProperty(window, "PublicKeyCredential", {
      configurable: true,
      value: function PublicKeyCredential() {},
    });
    Object.defineProperty(navigator, "credentials", {
      configurable: true,
      value: { create: mockCreate, get: mockGet },
    });

    const created = await createCryptographicAccount({
      alias: "Passkey User",
      accessFactor: "passkey",
    });
    const originalSignPub = new Uint8Array(created.identity.signingPublicKey);
    expect(created.manifest.unlockSlot.scheme).toBe("prf-v1");
    expect(created.manifest.rootSlot.scheme).toBe("root-prf-v1");
    expect(created.manifest.webAuthn?.prfSupported).toBe(true);
    expect(mockCreate).toHaveBeenCalledTimes(1);

    await confirmAccountRecoveryKit({
      crockfordCode: created.preparedKit.crockfordCode,
      vmk: created.vmk,
      identity: created.identity,
      alias: "Passkey User",
    });

    lockVaultSession();
    const unlocked = await unlockCryptographicAccountWithPasskey();
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(unlocked.identity.signingPublicKey).toEqual(originalSignPub);
    expect(useVaultStore.getState().isReady).toBe(true);
  });

  it("restores identity on a completely wiped device from .uqzera-key file AND restores via Crockford code", async () => {
    const created = await createCryptographicAccount({
      alias: "Sovereign Alice",
      accessFactor: "passphrase",
      passphrase: "Original-Passphrase-99!",
    });
    const originalSignPub = new Uint8Array(created.identity.signingPublicKey);
    await confirmAccountRecoveryKit({
      uqzeraKeyFileBytes: created.preparedKit.uqzeraKeyFileBytes,
      vmk: created.vmk,
      identity: created.identity,
      alias: "Sovereign Alice",
    });

    // 1. Restore via Crockford code while local recovery slot metadata exists
    lockVaultSession();
    const restoredByCode = await restoreVaultFromRecoveryKit({
      crockfordCode: created.preparedKit.crockfordCode,
    });
    expect(restoredByCode.identity.signingPublicKey).toEqual(originalSignPub);
    expect(useVaultStore.getState().isReady).toBe(true);

    // 2. Completely wipe localStorage + IndexedDB (simulating a brand new device)
    window.localStorage.removeItem(VAULT_ACCOUNT_STORAGE_KEY);
    window.sessionStorage.removeItem(VAULT_SESSION_ACTIVE_KEY);
    await Promise.all(database.tables.map((t) => t.clear()));
    useVaultStore.getState().clearMemoryKeys();

    // Restore on blank device strictly from .uqzera-key file + set a new passphrase
    const restoredByFile = await restoreVaultFromRecoveryKit({
      uqzeraKeyFileBytes: created.preparedKit.uqzeraKeyFileBytes,
      alias: "New Device Alice",
      newPassphrase: "New-Device-Passphrase-42!",
    });
    expect(restoredByFile.identity.signingPublicKey).toEqual(originalSignPub);
    expect(restoredByFile.manifest.alias).toBe("New Device Alice");

    // Verify unlocking with the newly set passphrase works
    lockVaultSession();
    const unlockedNew = await unlockCryptographicAccountWithPassphrase("New-Device-Passphrase-42!");
    expect(unlockedNew.identity.signingPublicKey).toEqual(originalSignPub);
  });

  it("renders VaultAuthGate in Create mode on fresh device and Unlock mode when account exists but session is locked", async () => {
    // Fresh device -> Create Identity wizard
    mount(<VaultAuthGate />);
    await flushUi();
    expect(byTestId("vault-auth-gate")).toBeTruthy();
    expect(byTestId("auth-create-panel")).toBeTruthy();
    expect(byTestId("create-identity-preview").textContent).toContain("uqz1.");
    unmount();

    // Existing confirmed account with locked session -> Unlock Vault screen with <form>
    const created = await createCryptographicAccount({
      alias: "Locked User",
      accessFactor: "passphrase",
      passphrase: "Locked-Vault-Passphrase-1!",
    });
    await confirmAccountRecoveryKit({
      uqzeraKeyFileBytes: created.preparedKit.uqzeraKeyFileBytes,
      vmk: created.vmk,
      identity: created.identity,
      alias: "Locked User",
    });
    lockVaultSession();

    mount(<VaultAuthGate />);
    await flushUi();
    expect(byTestId("auth-unlock-panel")).toBeTruthy();
    const pwInput = byTestId<HTMLInputElement>("unlock-passphrase-input");
    expect(pwInput.closest("form")).not.toBeNull();
    expect(pwInput.getAttribute("autocomplete")).toBe("current-password");
  });
});
