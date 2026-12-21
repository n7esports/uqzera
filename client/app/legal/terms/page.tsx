import type { Metadata } from "next";
import { LegalDocumentPage } from "@/components/legal/LegalContent";

export const metadata: Metadata = {
  title: "Terms & Conditions · UQZERA",
};

export default function TermsPage() {
  return <LegalDocumentPage active="terms" />;
}
