import { Suspense } from "react";
import { Footer, Header, HeaderShell } from "@/components/header";

/** Public pages: the landing page and printable receipts. Top header, footer. */
export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <Suspense fallback={<HeaderShell />}>
        <Header />
      </Suspense>
      <main className="flex-1">{children}</main>
      <Footer />
    </>
  );
}
