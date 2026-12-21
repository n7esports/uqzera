import type { Metadata } from "next";
import { LegalDocumentPage } from "@/components/legal/LegalContent";
import { RouteShell } from "@/components/shell/RouteShell";

export const metadata: Metadata = {
  title: "Privacy Policy · UQZERA",
};

export default function PrivacyPage() {
  return (
    <RouteShell>
      <LegalDocumentPage active="privacy" />
    </RouteShell>
  );
}
