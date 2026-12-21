"use client";

import React, { useCallback } from "react";
import { useChatStore } from "../store/useChatStore";
import { Toast } from "./Toast";
import VaultModal from "./modals/VaultModal";
import PasscodeModal from "./modals/PasscodeModal";

export function OverlayProvider({ children }: { children: React.ReactNode }) {
  const toasts = useChatStore((s) => s.toasts);
  const dismissToast = useChatStore((s) => s.dismissToast);
  const vaultModalOpen = useChatStore((s) => s.vaultModalOpen);
  const setVaultModalOpen = useChatStore((s) => s.setVaultModalOpen);
  const securityModalOpen = useChatStore((s) => s.securityModalOpen);
  const addContact = useChatStore((s) => s.addContact);

  const handleCloseVault = useCallback(() => {
    setVaultModalOpen(false);
  }, [setVaultModalOpen]);

  const handleAddContact = useCallback(
    (alias: string, key: string) => addContact(alias, key),
    [addContact],
  );

  const handleVerifyPasscode = useCallback(async () => "primary" as const, []);

  return (
    <>
      {children}

      {/* Toast Host */}
      <div className="pointer-events-none fixed bottom-6 right-6 z-[100] flex w-full max-w-sm flex-col gap-3">
        {toasts.map((toast) => (
          <Toast
            key={toast.id}
            id={toast.id}
            message={toast.message}
            type={toast.type}
            onDismiss={dismissToast}
          />
        ))}
      </div>

      {/* Modal Host */}
      <VaultModal
        open={vaultModalOpen}
        onClose={handleCloseVault}
        onAddContact={handleAddContact}
      />

      {securityModalOpen && (
        <PasscodeModal configured={true} onVerify={handleVerifyPasscode} />
      )}
    </>
  );
}
