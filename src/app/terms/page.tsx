import type { Metadata } from "next";
import Link from "next/link";
import { LegalPageShell } from "@/components/LegalPageShell";

export const metadata: Metadata = {
  title: "Terms of Service — Tarang",
  description: "Terms of Service governing access and use of Tarang (tarang.somesh.tech).",
};

export default function TermsPage() {
  return (
    <LegalPageShell
      eyebrow="Legal · Terms"
      title="Terms of Service"
      subtitle="Rules and conditions for using Tarang (tarang.somesh.tech)."
      activeHref="/terms"
    >
      <section>
        <h2>1. Platform Description</h2>
        <p>
          Tarang is a personal, non-commercial music discovery and streaming web application maintained by Somesh Tiwari
          at <code>https://tarang.somesh.tech</code>. The service is provided without advertisements, paid subscriptions,
          or paid downloads.
        </p>
      </section>

      <section>
        <h2>2. User Responsibilities</h2>
        <ul>
          <li>Use Tarang only for lawful, personal, non-commercial listening.</li>
          <li>Do not abuse rate limits, scrape endpoints, redistribute streams commercially, or circumvent technical restrictions.</li>
          <li>When using Live Lounge chat or Jam rooms, do not post unlawful, abusive, infringing, or harmful content.</li>
        </ul>
      </section>

      <section>
        <h2>3. Copyright Policy &amp; Repeat Infringers</h2>
        <p>
          Tarang respects intellectual property rights in sound recordings, musical compositions, lyrics, and artwork.
          Rights holders may submit takedown notices via our{" "}
          <Link href="/dmca">Copyright &amp; DMCA Policy</Link>. Access to disputed track references may be restricted
          or disabled where legally required, and repeat misuse may result in access restrictions.
        </p>
      </section>

      <section>
        <h2>4. Third-Party Services</h2>
        <p>
          Metadata, lyrics, audio streams, edge routing, and optional voluntary contributions rely on external services
          (see <Link href="/third-party-sources">Third-Party Sources</Link>). Availability and terms of those providers
          remain subject to their respective policies.
        </p>
      </section>

      <section>
        <h2>5. Service Availability &amp; Liability</h2>
        <p>
          Tarang is provided on an &ldquo;AS-IS&rdquo; and &ldquo;AS-AVAILABLE&rdquo; basis without warranties of
          uninterrupted availability. To the fullest extent permitted by applicable law, the developer shall not be
          liable for indirect, incidental, or consequential damages arising from use of the service.
        </p>
      </section>

      <section>
        <h2>6. Complaints &amp; Governing Law</h2>
        <p>
          Grievances and legal notices may be submitted through our{" "}
          <Link href="/grievance">Grievance Redressal</Link> or <Link href="/dmca">DMCA</Link> pages. These Terms are
          governed by the laws of India, subject to applicable mandatory local consumer or copyright laws.
        </p>
      </section>
    </LegalPageShell>
  );
}
