import type { Metadata } from "next";
import { LegalPageShell } from "@/components/LegalPageShell";
import { TakedownForm } from "@/components/TakedownForm";

export const metadata: Metadata = {
  title: "Copyright & DMCA Policy — Tarang",
  description: "Copyright ownership statement, takedown workflow, and complaint submission form for Tarang.",
};

export default function DmcaPage() {
  return (
    <LegalPageShell
      eyebrow="Legal · Copyright & DMCA"
      title="Copyright &amp; DMCA Policy"
      subtitle="Procedure for rights holders to report copyright concerns under India's Copyright Act, 1957 and 17 U.S.C. Section 512."
      activeHref="/dmca"
    >
      <section>
        <h2>1. Copyright Statement</h2>
        <p>
          Tarang respects copyright in sound recordings, musical compositions, lyrics, and artwork. Tarang does not claim
          ownership over third-party audio, lyrics, or cover art. Note that safe-harbour protections under 17 U.S.C.
          Section 512 and Section 79 of India&apos;s IT Act are conditional and depend on statutory compliance and timely
          notice handling.
        </p>
      </section>

      <section>
        <h2>2. Takedown Workflow</h2>
        <ol>
          <li><strong>Receive Complaint:</strong> Record claimant details, date, and disputed track reference.</li>
          <li><strong>Verify Rights:</strong> Review claimant identity, ownership, or authorization.</li>
          <li><strong>Restrict Access:</strong> Disable disputed track IDs via our server restriction list where legally required.</li>
          <li><strong>Investigate &amp; Record:</strong> Review source metadata and preserve complaint/response logs.</li>
          <li><strong>Respond:</strong> Communicate the outcome to the claimant and process counter-notifications where applicable.</li>
        </ol>
      </section>

      <section>
        <h2>3. Submit a Copyright / Takedown Notice</h2>
        <TakedownForm kind="dmca" />
      </section>
    </LegalPageShell>
  );
}
