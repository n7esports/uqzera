// @vitest-environment jsdom
import "fake-indexeddb/auto";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useVaultStore } from "../../store/useVaultStore";
import { VaultRecoveryGate } from "../../components/shell/VaultRecoveryGate";
import Privacy from "../../components/settings/Privacy";
import StorageBackupSettings from "../../components/settings/StorageBackupSettings";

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
  if (!el) {
    throw new Error(`Missing element with data-testid="${id}"`);
  }
  return el as T;
}

async function flushAsyncUi(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
}

describe("UQZERA Vault Protocol v1.11.3 Phase 4 UI Integration", () => {
  beforeEach(() => {
    window.localStorage.clear();
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => "blob:uqzera-test");
    } else {
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:uqzera-test");
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    } else {
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    }
    useVaultStore.setState({
      isReady: true,
      initError: null,
      initErrorCode: null,
      vaultKey: crypto.getRandomValues(new Uint8Array(32)),
      identity: {
        signingPublicKey: crypto.getRandomValues(new Uint8Array(32)),
        signingPrivateKey: crypto.getRandomValues(new Uint8Array(64)),
        encryptionPublicKey: crypto.getRandomValues(new Uint8Array(32)),
        encryptionPrivateKey: crypto.getRandomValues(new Uint8Array(32)),
      },
      deviceEpoch: BigInt(2),
      staleDeviceRekeyRequired: false,
      witnessStatus: null,
      witnessErrorCode: null,
      witnessWarning: null,
      trustedWitnessSth: null,
      witnessEquivocationEvidence: null,
      recoveryState: "HEALTHY",
      provisionalRecoveryKit: null,
      finalizedRecoveryKitId: null,
    });
  });

  afterEach(() => {
    unmount();
    vi.restoreAllMocks();
  });

  it("renders VaultRecoveryGate in read-only preservation mode on RECOVERY_UNRECOVERABLE_KEY_LOSS and blocks silent wipes", async () => {
    useVaultStore.getState().setRecoveryLifecycleState("RECOVERY_UNRECOVERABLE_KEY_LOSS");

    const el = mount(<VaultRecoveryGate />);
    expect(byTestId("vault-unrecoverable-key-loss-gate")).toBeTruthy();
    expect(el.textContent).toContain("Encrypted Vault Locked in Read-Only Preservation");

    // Silent wipes and empty-vault re-initialization are strictly rejected
    await expect(useVaultStore.getState().resetLocalIdentity()).rejects.toMatchObject({
      code: "RECOVERY_UNRECOVERABLE_KEY_LOSS",
    });
    await expect(useVaultStore.getState().initializeVault()).rejects.toMatchObject({
      code: "RECOVERY_UNRECOVERABLE_KEY_LOSS",
    });
  });

  it("surfaces WITNESS_INCLUSION_FAILED, EQUIVOCATION_DETECTED, STALE_DEVICE_REKEY_REQUIRED, and RECOVERY_CRITICAL_KIT_MISSING in Security Settings", () => {
    useVaultStore.setState({
      recoveryState: "RECOVERY_CRITICAL_KIT_MISSING",
      witnessStatus: "UNWITNESSED",
      witnessErrorCode: "WITNESS_INCLUSION_FAILED",
      staleDeviceRekeyRequired: true,
    });

    mount(<Privacy />);

    expect(byTestId("banner-recovery-critical-kit-missing")).toBeTruthy();
    expect(byTestId("banner-witness-inclusion-failed")).toBeTruthy();
    expect(byTestId("banner-stale-device-rekey")).toBeTruthy();

    // Root rotation button is disabled while RECOVERY_CRITICAL_KIT_MISSING is active
    const rotateBtn = byTestId<HTMLButtonElement>("btn-verify-root-rotation");
    expect(rotateBtn.disabled).toBe(true);
    expect(() => useVaultStore.getState().rotateRootIdentityGuard()).toThrow();

    // Switch witness state to EQUIVOCATION_DETECTED and verify alert swaps cleanly
    act(() => {
      useVaultStore.setState({
        witnessStatus: "EQUIVOCATION_DETECTED",
        witnessErrorCode: "EQUIVOCATION_DETECTED",
      });
    });
    expect(byTestId("banner-witness-equivocation")).toBeTruthy();
  });

  it("completes RECOVERY_KIT_PREPARE and RECOVERY_KIT_FINALIZE via both .uqzera-key file read-back and Crockford scan-back", async () => {
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    mount(<StorageBackupSettings />);

    // 1. Prepare Recovery Kit -> enters RECOVERY_CRITICAL_KIT_MISSING and blocks Panic Wipe
    act(() => {
      byTestId<HTMLButtonElement>("btn-prepare-recovery-kit").click();
    });
    await flushAsyncUi();

    expect(useVaultStore.getState().recoveryState).toBe("RECOVERY_CRITICAL_KIT_MISSING");
    expect(useVaultStore.getState().provisionalRecoveryKit).not.toBeNull();
    expect(clickSpy).toHaveBeenCalled();
    expect(byTestId("panic-wipe-blocked-btn")).toBeTruthy();

    const prepared1 = useVaultStore.getState().provisionalRecoveryKit!;

    // 2. Corrupted .uqzera-key file fails read-back verification and stays in RECOVERY_CRITICAL_KIT_MISSING
    const corruptedBytes = new Uint8Array(prepared1.uqzeraKeyFileBytes);
    corruptedBytes[corruptedBytes.byteLength - 1] ^= 0xff;
    const badFile = new File([corruptedBytes.buffer], "corrupted.uqzera-key", {
      type: "application/octet-stream",
    });
    Object.defineProperty(badFile, "arrayBuffer", {
      value: async () => corruptedBytes.buffer.slice(0),
    });

    const fileInput = byTestId<HTMLInputElement>("input-uqzera-key-file");
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [badFile],
    });
    act(() => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flushAsyncUi();

    expect(byTestId("recovery-kit-error-msg")).toBeTruthy();
    expect(useVaultStore.getState().recoveryState).toBe("RECOVERY_CRITICAL_KIT_MISSING");

    // 3. Valid .uqzera-key file passes full read-back verification -> transitions to HEALTHY
    const validBytesCopy = new Uint8Array(prepared1.uqzeraKeyFileBytes.byteLength);
    validBytesCopy.set(prepared1.uqzeraKeyFileBytes);
    const validFile = new File([validBytesCopy.buffer], "valid.uqzera-key", {
      type: "application/octet-stream",
    });
    Object.defineProperty(validFile, "arrayBuffer", {
      value: async () => validBytesCopy.buffer.slice(0),
    });
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [validFile],
    });
    act(() => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flushAsyncUi();

    expect(useVaultStore.getState().recoveryState).toBe("HEALTHY");
    expect(useVaultStore.getState().finalizedRecoveryKitId).toBe(prepared1.kitId);

    // 4. Prepare a second kit and finalize via 28-char Crockford Base32 + CRC-10/ATM scan-back
    act(() => {
      byTestId<HTMLButtonElement>("btn-prepare-recovery-kit").click();
    });
    await flushAsyncUi();
    expect(useVaultStore.getState().recoveryState).toBe("RECOVERY_CRITICAL_KIT_MISSING");
    const prepared2 = useVaultStore.getState().provisionalRecoveryKit!;

    const codeInput = byTestId<HTMLInputElement>("input-verify-crockford-code");
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )?.set;
    act(() => {
      nativeSetter?.call(codeInput, prepared2.crockfordCode);
      codeInput.dispatchEvent(new Event("input", { bubbles: true }));
      codeInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => {
      byTestId<HTMLButtonElement>("btn-verify-crockford-code").click();
    });
    await flushAsyncUi();

    expect(useVaultStore.getState().recoveryState).toBe("HEALTHY");
    expect(useVaultStore.getState().finalizedRecoveryKitId).toBe(prepared2.kitId);
  });
});
