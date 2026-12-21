import type { Metadata } from "next";
import { LegalDocumentPage } from "@/components/legal/LegalContent";

export const metadata: Metadata = {
  title: "Copyright Policy · UQZERA",
};

export default function CopyrightPage() {
  return <LegalDocumentPage active="copyright" />;
}
