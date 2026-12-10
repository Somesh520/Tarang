import type { Metadata } from "next";
import { LegalPageShell } from "@/components/LegalPageShell";
import { TakedownForm } from "@/components/TakedownForm";

export const metadata: Metadata = {
  title: "Grievance Redressal — Tarang",
  description: "Grievance officer contact, timelines, and complaint submission under India's IT Act, 2000.",
};

export default function GrievancePage() {
  return (
    <LegalPageShell
      eyebrow="Legal · India IT Rules"
      title="Grievance Redressal"
      subtitle="Complaint submission and redressal procedure under Section 79 of India's Information Technology Act, 2000 and IT Rules, 2021."
      activeHref="/grievance"
    >
      <section>
        <h2>1. Grievance Contact</h2>
        <ul>
          <li><strong>Platform / Operator:</strong> Tarang — Somesh Tiwari</li>
          <li><strong>Website:</strong> <code>https://tarang.somesh.tech</code></li>
          <li><strong>Submission Channel:</strong> Use the verified grievance form below (logged with a unique reference ID).</li>
        </ul>
      </section>

      <section>
        <h2>2. Review &amp; Response Procedure</h2>
        <ul>
          <li><strong>Acknowledgement:</strong> Grievances are logged immediately with a tracking reference ID and reviewed promptly (targeting within 24 hours).</li>
          <li><strong>Resolution:</strong> Valid complaints are investigated and resolved in accordance with applicable IT Rules timelines (targeting within 7 days, or faster for urgent statutory removal categories).</li>
          <li><strong>Escalation:</strong> If you are dissatisfied with the resolution, reply referencing your tracking ID for secondary review.</li>
        </ul>
      </section>

      <section>
        <h2>3. Submit a Grievance</h2>
        <TakedownForm kind="grievance" />
      </section>
    </LegalPageShell>
  );
}
