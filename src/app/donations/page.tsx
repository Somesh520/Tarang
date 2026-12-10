import type { Metadata } from "next";
import Link from "next/link";
import { LegalPageShell } from "@/components/LegalPageShell";

export const metadata: Metadata = {
  title: "Donations Policy — Tarang",
  description: "Voluntary server-cost contributions policy and refund terms for Tarang.",
};

export default function DonationsPage() {
  return (
    <LegalPageShell
      eyebrow="Legal · Contributions"
      title="Donations &amp; Support Policy"
      subtitle="Terms governing voluntary server-cost contributions via Razorpay."
      activeHref="/donations"
    >
      <section>
        <h2>1. Strictly Voluntary</h2>
        <p>
          Every feature on Tarang — streaming, synced lyrics, offline caching, Live Lounge, and Jam rooms — is free.
          Contributions made on the <Link href="/support">Support page</Link> are 100% voluntary and are never required
          for playback or access.
        </p>
      </section>

      <section>
        <h2>2. Purpose &amp; No Licence Transfer</h2>
        <ul>
          <li>Contributions go toward hosting, domain, tunnel, and infrastructure maintenance expenses.</li>
          <li>A contribution does not purchase equity, ownership, premium tiers, or any music/copyright licence.</li>
          <li>Contributions are not tax-deductible charitable donations.</li>
        </ul>
      </section>

      <section>
        <h2>3. Payment Processing &amp; Refunds</h2>
        <p>
          Payments are processed securely by Razorpay and logged with order and payment IDs for accounting transparency.
          Because contributions are voluntary tips toward server costs, they are generally non-refundable; however, if an
          accidental duplicate charge or technical payment error occurs, please submit your payment ID via{" "}
          <Link href="/grievance">Grievance Redressal</Link> within 7 days for review.
        </p>
      </section>
    </LegalPageShell>
  );
}
