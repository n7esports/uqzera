import type { Metadata } from "next";
import { LegalDocumentPage } from "@/components/legal/LegalContent";
import { RouteShell } from "@/components/shell/RouteShell";

export const metadata: Metadata = {
  title: "Terms & Conditions · UQZERA",
};

export default function TermsPage() {
  return (
    <RouteShell>
      <LegalDocumentPage active="terms" />
    </RouteShell>
  );
}
