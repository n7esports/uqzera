"use client";

import React from "react";
import AddPersonWorkspace from "../contacts/AddPersonWorkspace";

export function MyIdentityModal({
  open,
  isOpen,
  onClose,
}: {
  open?: boolean;
  isOpen?: boolean;
  onClose: () => void;
}) {
  const visible = open ?? isOpen ?? false;
  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-40 flex h-full w-full bg-[var(--canvas)]">
      <AddPersonWorkspace initialMode="myid" onClose={onClose} />
    </div>
  );
}

export default MyIdentityModal;
