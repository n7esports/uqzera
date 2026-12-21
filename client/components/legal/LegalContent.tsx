"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, ShieldCheck, FileText, Copyright, Lock } from "lucide-react";

const T = {
  bgPage: "bg-[var(--canvas)]",
  bgCard: "bg-[var(--surface)]",
  border: "border-[var(--border)]",
  textPrimary: "text-[var(--text-primary)]",
  textSecondary: "text-[var(--text-secondary)]",
  textMuted: "text-[var(--text-muted)]",
  accent: "text-[var(--accent)]",
  accentBg: "bg-[var(--accent-tint)]",
} as const;

export function TermsContent() {
  return (
    <article className="space-y-6">
      <div className={`rounded-2xl border p-5 ${T.border} ${T.bgCard}`}>
        <div className="flex items-center gap-3">
          <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${T.accentBg} ${T.accent}`}>
            <FileText className="h-4 w-4" strokeWidth={1.6} />
          </div>
          <div>
            <h2 className={`text-base font-semibold ${T.textPrimary}`}>
              Terms &amp; Conditions
            </h2>
            <p className={`text-xs ${T.textMuted}`}>
              Effective Date: January 1, 2026 · UQZERA End-to-End Encrypted Messaging
            </p>
          </div>
        </div>
        <p className={`mt-4 text-sm leading-relaxed ${T.textSecondary}`}>
          By accessing or using UQZERA, you agree to be bound by these Terms &amp; Conditions.
          UQZERA provides a zero-knowledge, end-to-end encrypted communication platform designed
          to protect user privacy without central message storage.
        </p>
      </div>

      <section className={`space-y-4 rounded-2xl border p-5 ${T.border} ${T.bgCard}`}>
        <div>
          <h3 className={`text-sm font-semibold ${T.textPrimary}`}>1. Acceptable Use</h3>
          <p className={`mt-1.5 text-sm leading-relaxed ${T.textSecondary}`}>
            You agree to use UQZERA only for lawful purposes. You may not attempt to disrupt the
            relay infrastructure, distribute malware, perform automated abuse, or attempt to
            compromise the cryptographic integrity of other users&apos; sessions.
          </p>
        </div>

        <div className={`border-t pt-4 ${T.border}`}>
          <h3 className={`text-sm font-semibold ${T.textPrimary}`}>2. Cryptographic Identity &amp; Responsibility</h3>
          <p className={`mt-1.5 text-sm leading-relaxed ${T.textSecondary}`}>
            Your identity keys and local vault are generated and stored exclusively on your device.
            UQZERA cannot recover lost keys, reset your local vault PIN, or decrypt your local
            backups. You are solely responsible for safeguarding your exported identity backups.
          </p>
        </div>

        <div className={`border-t pt-4 ${T.border}`}>
          <h3 className={`text-sm font-semibold ${T.textPrimary}`}>3. Service Availability &amp; Liability</h3>
          <p className={`mt-1.5 text-sm leading-relaxed ${T.textSecondary}`}>
            UQZERA is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo; without warranties
            of any kind. To the maximum extent permitted by law, UQZERA shall not be liable for
            indirect, incidental, or consequential damages arising from your use of the service.
          </p>
        </div>

        <div className={`border-t pt-4 ${T.border}`}>
          <h3 className={`text-sm font-semibold ${T.textPrimary}`}>4. Modifications</h3>
          <p className={`mt-1.5 text-sm leading-relaxed ${T.textSecondary}`}>
            We may update these Terms periodically to reflect protocol improvements or legal
            requirements. Continued use of UQZERA after updates constitutes acceptance of the
            revised Terms.
          </p>
        </div>
      </section>
    </article>
  );
}

export function PrivacyContent() {
  return (
    <article className="space-y-6">
      <div className={`rounded-2xl border p-5 ${T.border} ${T.bgCard}`}>
        <div className="flex items-center gap-3">
          <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${T.accentBg} ${T.accent}`}>
            <ShieldCheck className="h-4 w-4" strokeWidth={1.6} />
          </div>
          <div>
            <h2 className={`text-base font-semibold ${T.textPrimary}`}>
              Privacy Policy
            </h2>
            <p className={`text-xs ${T.textMuted}`}>
              Zero Server Message Storage · Blind Relay Architecture
            </p>
          </div>
        </div>
        <p className={`mt-4 text-sm leading-relaxed ${T.textSecondary}`}>
          UQZERA is engineered from the ground up so that we cannot read your messages, inspect
          your contacts, or access your encryption keys. Privacy is enforced cryptographically,
          not merely by policy.
        </p>
      </div>

      <section className={`space-y-4 rounded-2xl border p-5 ${T.border} ${T.bgCard}`}>
        <div>
          <h3 className={`text-sm font-semibold ${T.textPrimary}`}>1. Zero Server Message Storage</h3>
          <p className={`mt-1.5 text-sm leading-relaxed ${T.textSecondary}`}>
            UQZERA servers never store plaintext or long-term message histories. All conversations,
            attachments, and contact aliases live exclusively in your local encrypted vault on your
            device.
          </p>
        </div>

        <div className={`border-t pt-4 ${T.border}`}>
          <h3 className={`text-sm font-semibold ${T.textPrimary}`}>2. Blind Relay Operation</h3>
          <p className={`mt-1.5 text-sm leading-relaxed ${T.textSecondary}`}>
            Our relay operates as a blind transport layer. Encrypted payloads are forwarded strictly
            between public-key recipients without inspecting content. Transient routing buffers are
            purged immediately upon delivery or expiration.
          </p>
        </div>

        <div className={`border-t pt-4 ${T.border}`}>
          <h3 className={`text-sm font-semibold ${T.textPrimary}`}>3. No Tracking or Advertising</h3>
          <p className={`mt-1.5 text-sm leading-relaxed ${T.textSecondary}`}>
            We do not sell user data, embed third-party ad trackers, or build behavioral profiles.
            Minimal technical telemetry is restricted to keeping the relay online and preventing
            denial-of-service abuse.
          </p>
        </div>

        <div className={`border-t pt-4 ${T.border}`}>
          <h3 className={`text-sm font-semibold ${T.textPrimary}`}>4. Local Data Control</h3>
          <p className={`mt-1.5 text-sm leading-relaxed ${T.textSecondary}`}>
            You can export your encrypted identity or wipe your local vault at any time from
            Settings. Deleting your local data permanently removes your keys and chat history from
            your device.
          </p>
        </div>
      </section>
    </article>
  );
}

export function CopyrightContent() {
  return (
    <article className="space-y-6">
      <div className={`rounded-2xl border p-5 ${T.border} ${T.bgCard}`}>
        <div className="flex items-center gap-3">
          <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${T.accentBg} ${T.accent}`}>
            <Copyright className="h-4 w-4" strokeWidth={1.6} />
          </div>
          <div>
            <h2 className={`text-base font-semibold ${T.textPrimary}`}>
              Copyright Policy
            </h2>
            <p className={`text-xs ${T.textMuted}`}>
              © 2026 UQZERA. All rights reserved.
            </p>
          </div>
        </div>
        <p className={`mt-4 text-sm leading-relaxed ${T.textSecondary}`}>
          © 2026 UQZERA. All rights reserved. The UQZERA name, wordmark, shield emblem, user
          interface design, and original documentation are the exclusive intellectual property of
          UQZERA unless explicitly noted otherwise.
        </p>
      </div>

      <section className={`space-y-4 rounded-2xl border p-5 ${T.border} ${T.bgCard}`}>
        <div>
          <h3 className={`text-sm font-semibold ${T.textPrimary}`}>1. Ownership &amp; Trademarks</h3>
          <p className={`mt-1.5 text-sm leading-relaxed ${T.textSecondary}`}>
            Unauthorized reproduction, redistribution, or commercial use of UQZERA branding,
            visual assets, or proprietary software components without prior written permission is
            prohibited.
          </p>
        </div>

        <div className={`border-t pt-4 ${T.border}`}>
          <h3 className={`text-sm font-semibold ${T.textPrimary}`}>2. Open-Source Components</h3>
          <p className={`mt-1.5 text-sm leading-relaxed ${T.textSecondary}`}>
            UQZERA incorporates open-source cryptographic and UI libraries governed by their
            respective licenses. Attribution and license notices are maintained in the application
            distribution.
          </p>
        </div>

        <div className={`border-t pt-4 ${T.border}`}>
          <h3 className={`text-sm font-semibold ${T.textPrimary}`}>3. Copyright Notices</h3>
          <p className={`mt-1.5 text-sm leading-relaxed ${T.textSecondary}`}>
            Because UQZERA operates a blind end-to-end encrypted relay with zero server message
            storage, UQZERA has no access to private user communications. Claims regarding public
            website assets or branding may be directed to our legal contact channel.
          </p>
        </div>
      </section>
    </article>
  );
}

export function LegalDocumentPage({
  active,
}: {
  active: "terms" | "privacy" | "copyright";
}) {
  return (
    <main id="main" className={`min-h-[100dvh] w-full ${T.bgPage} px-4 py-8 sm:px-8`}>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/settings"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${T.border} ${T.bgCard} ${T.textSecondary} hover:text-[var(--text-primary)]`}
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.6} />
              Back to Settings
            </Link>
            <div className={`flex items-center select-none tracking-[0.14em] font-bold text-sm ${T.textPrimary}`}>
              <span>UQ</span>
              <span className={T.accent}>Z</span>
              <span>ERA</span>
            </div>
          </div>

          <nav aria-label="Legal documents" className="flex items-center gap-1.5 text-xs">
            {[
              { id: "terms", label: "Terms", href: "/legal/terms" },
              { id: "privacy", label: "Privacy Policy", href: "/legal/privacy" },
              { id: "copyright", label: "Copyright", href: "/legal/copyright" },
            ].map((item) => (
              <Link
                key={item.id}
                href={item.href}
                className={`rounded-lg border px-2.5 py-1.5 font-medium transition-colors ${
                  active === item.id
                    ? `${T.accentBg} ${T.accent} border-[var(--accent)]/25`
                    : `${T.border} ${T.bgCard} ${T.textMuted}`
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        {active === "terms" && <TermsContent />}
        {active === "privacy" && <PrivacyContent />}
        {active === "copyright" && <CopyrightContent />}

        <footer className={`flex flex-wrap items-center justify-between gap-2 border-t pt-5 text-xs ${T.border} ${T.textMuted}`}>
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5" strokeWidth={1.6} />
            Zero-knowledge E2EE blind relay
          </span>
          <span>© 2026 UQZERA. All rights reserved.</span>
        </footer>
      </div>
    </main>
  );
}
