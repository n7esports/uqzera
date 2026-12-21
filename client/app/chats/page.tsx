import { Suspense } from "react";
import ChatsPageClient from "./ChatsPageClient";

export const dynamic = "force-dynamic";

export default function ChatsPage() {
  return (
    <Suspense fallback={<div className="h-[100dvh] w-full bg-[var(--canvas)]" />}>
      <ChatsPageClient />
    </Suspense>
  );
}