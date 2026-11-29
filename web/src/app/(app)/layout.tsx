import { Suspense } from "react";
import { AppShell, AppShellFallback } from "@/components/app-shell";

/** The app: client desk, contributor passbook and public ledger, inside the sidebar shell. */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<AppShellFallback />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
