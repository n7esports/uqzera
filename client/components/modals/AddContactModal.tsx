"use client";

import React from "react";
import AddPersonWorkspace from "../contacts/AddPersonWorkspace";

interface AddContactModalProps {
  isOpen?: boolean;
  open?: boolean;
  onClose: () => void;
}

export default function AddContactModal({
  isOpen,
  open,
  onClose,
}: AddContactModalProps) {
  const visible = isOpen ?? open ?? false;
  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-40 flex h-full w-full bg-[var(--canvas)]">
      <AddPersonWorkspace initialMode="empty" onClose={onClose} />
    </div>
  );
}