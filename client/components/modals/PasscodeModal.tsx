"use client";

import { useRef, useState } from "react";
import { Lock } from "lucide-react";

export default function PasscodeModal({
  configured,
  onVerify,
}: {
  configured: boolean;
  onVerify: (_p: string) => Promise<"primary" | "decoy" | null>;
}) {
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-[#080C14]/95 px-5">
      <section className="w-full max-w-sm rounded-2xl border border-white/[0.08] bg-[#121824] p-8 shadow-2xl">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[#10B981]/25 bg-[#0A0D14] text-[#10B981]">
            <Lock className="h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
          </div>
          <h1 className="text-xl font-semibold text-[#F3F4F6]">
            {configured ? "Unlock UQZERA" : "Secure your vault"}
          </h1>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            await onVerify(passcode);
            setBusy(false);
          }}
          className="space-y-4"
        >
          <input
            type="password"
            maxLength={12}
            aria-label="Passcode"
            className="h-14 w-full rounded-xl border border-white/[0.08] bg-[#0A0D14] text-center font-mono text-2xl text-[#F3F4F6] outline-none focus:border-[#10B981]"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value.replace(/\D/g, ""))}
            ref={inputRef}
          />
          <button
            type="submit"
            disabled={busy}
            className="h-12 w-full rounded-xl bg-[#10B981] font-semibold text-[#080C14] transition hover:bg-[#34D399] disabled:opacity-50"
          >
            {busy ? "Authenticating..." : "Unlock"}
          </button>
        </form>
      </section>
    </div>
  );
}
