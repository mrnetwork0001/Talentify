import { Suspense } from "react";
import { ReceiptView } from "./receipt-view";

export const metadata = { title: "Payout receipt · Talentify" };

async function Loader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReceiptView id={id} />;
}

export default function Page({ params }: PageProps<"/receipt/[id]">) {
  return (
    <Suspense fallback={<div className="py-24 text-center text-muted">Loading receipt…</div>}>
      <Loader params={params} />
    </Suspense>
  );
}
