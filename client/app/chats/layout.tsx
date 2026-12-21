export default function ChatsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-[var(--app-height,100dvh)] min-h-0 w-full overflow-hidden overflow-x-hidden bg-transparent">
      <div className="flex min-h-0 flex-1 flex-col min-w-0">
        <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
      </div>
    </div>
  );
}
