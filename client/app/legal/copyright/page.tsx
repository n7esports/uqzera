import type { Metadata } from "next";
import { LegalDocumentPage } from "@/components/legal/LegalContent";
import { RouteShell } from "@/components/shell/RouteShell";

export const metadata: Metadata = {
  title: "Copyright Policy · UQZERA",
};

export default function CopyrightPage() {
  return (
    <RouteShell>
      <LegalDocumentPage active="copyright" />
    </RouteShell>
  );
}
