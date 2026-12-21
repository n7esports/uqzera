"use client";

import React from "react";
import AddPersonWorkspace from "../contacts/AddPersonWorkspace";

interface VerifyKeyModalProps {
  isOpen?: boolean;
  open?: boolean;
  onClose: () => void;
  contactPubKey?: string;
  contactAlias?: string;
}

export default function VerifyKeyModal({
  isOpen,
  open,
  onClose,
  contactPubKey,
  contactAlias,
}: VerifyKeyModalProps) {
  const visible = isOpen ?? open ?? false;
  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-40 flex h-full w-full bg-[var(--bg-app)]">
      <AddPersonWorkspace
        initialMode="verify"
        initialVerifyPubKey={contactPubKey}
        initialVerifyAlias={contactAlias}
        onClose={onClose}
      />
    </div>
  );
}