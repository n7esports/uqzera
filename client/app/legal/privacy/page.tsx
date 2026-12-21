import type { Metadata } from "next";
import { LegalDocumentPage } from "@/components/legal/LegalContent";

export const metadata: Metadata = {
  title: "Privacy Policy · UQZERA",
};

export default function PrivacyPage() {
  return <LegalDocumentPage active="privacy" />;
}
