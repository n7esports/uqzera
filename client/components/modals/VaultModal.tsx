"use client";

import React, { useState } from "react";

const VaultModal = React.memo(function VaultModal({
  open,
  onClose,
  publicKey,
  onAddContact,
}: {
  open: boolean;
  onClose: () => void;
  publicKey?: string;
  onAddContact?: (_alias: string, _pubKey: string) => void;
}) {
  const [tab, setTab] = useState<"keys" | "add">("keys");
  const [alias, setAlias] = useState("");
  const [contactKey, setContactKey] = useState("");

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
    >
      <section
        className="w-full max-w-lg rounded-2xl border border-white/[0.08] bg-[#121824] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-6 flex border-b border-white/[0.08]">
          <button
            type="button"
            onClick={() => setTab("keys")}
            className={`px-4 pb-3 font-mono text-xs uppercase tracking-[0.08em] ${
              tab === "keys"
                ? "border-b-2 border-[#10B981] text-[#10B981]"
                : "text-[#9CA3AF]"
            }`}
          >
            My Identity
          </button>
          <button
            type="button"
            onClick={() => setTab("add")}
            className={`px-4 pb-3 font-mono text-xs uppercase tracking-[0.08em] ${
              tab === "add"
                ? "border-b-2 border-[#10B981] text-[#10B981]"
                : "text-[#9CA3AF]"
            }`}
          >
            Add Contact
          </button>
        </div>

        {tab === "keys" ? (
          <div className="space-y-4">
            <p className="break-all rounded-xl border border-white/[0.08] bg-[#0A0D14] p-3 font-mono text-xs text-[#9CA3AF]">
              {publicKey || "Unlock vault to view public key"}
            </p>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (alias && contactKey) {
                onAddContact?.(alias, contactKey);
                onClose();
              }
            }}
            className="space-y-4"
          >
            <input
              type="text"
              placeholder="Contact Name"
              className="h-11 w-full rounded-xl border border-white/[0.08] bg-[#0A0D14] px-4 text-sm text-[#F3F4F6] outline-none placeholder:text-[#6B7280] focus:border-[#10B981]"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
            />
            <textarea
              placeholder="Public Key (Hex or Base64)"
              className="h-24 w-full resize-none rounded-xl border border-white/[0.08] bg-[#0A0D14] p-4 font-mono text-xs text-[#F3F4F6] outline-none placeholder:text-[#6B7280] focus:border-[#10B981]"
              value={contactKey}
              onChange={(e) => setContactKey(e.target.value)}
            />
            <button
              type="submit"
              className="h-11 w-full rounded-xl bg-[#10B981] font-semibold text-[#080C14] transition hover:bg-[#34D399]"
            >
              Add Contact
            </button>
          </form>
        )}
      </section>
    </div>
  );
});

export default VaultModal;
