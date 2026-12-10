import type { Metadata } from "next";
import Link from "next/link";
import { LegalPageShell } from "@/components/LegalPageShell";

export const metadata: Metadata = {
  title: "Privacy Policy — Tarang",
  description: "How Tarang handles local storage, server logs, third-party APIs, and DPDP Act 2023 compliance.",
};

export default function PrivacyPage() {
  return (
    <LegalPageShell
      eyebrow="Legal · Privacy"
      title="Privacy Policy"
      subtitle="Transparent disclosure of what stays on your device, what touches the server, and your rights under India's DPDP Act, 2023."
      activeHref="/privacy"
    >
      <section>
        <h2>1. Local-First Storage (On Your Device)</h2>
        <p>
          Tarang does not require user accounts or login. Your liked songs, custom playlists, listening journal, volume/EQ
          preferences, Live Lounge nickname, and offline PWA audio cache are stored locally in your browser via{" "}
          <code>localStorage</code> and the Service Worker Cache API. Clearing your browser site data removes them.
        </p>
      </section>

      <section>
        <h2>2. Data Processed by the Server &amp; Hosting</h2>
        <ul>
          <li>
            <strong>IP Addresses &amp; Rate Limiting:</strong> Request IP addresses are processed transiently in server
            memory for rate-limiting, abuse prevention, and country-level chart selection (via edge headers).
          </li>
          <li>
            <strong>Presence, Jam &amp; Live Lounge:</strong> An anonymous browser-generated UUID (<code>tarang.presence.v1</code>),
            optional nickname, currently playing track (if sharing is enabled), and ephemeral Live Lounge chat messages
            (automatically pruned after 1 hour) are held temporarily in server memory.
          </li>
          <li>
            <strong>Voluntary Feedback, Support &amp; Legal Notices:</strong> Information you explicitly submit via{" "}
            <Link href="/feedback">Feedback</Link>, <Link href="/support">Support</Link> (Razorpay order/payment IDs and
            optional supporter name/note), or <Link href="/dmca">DMCA</Link>/<Link href="/grievance">Grievance</Link>{" "}
            forms is recorded for verification, moderation, and compliance records.
          </li>
        </ul>
      </section>

      <section>
        <h2>3. Third-Party Data Processors</h2>
        <p>
          Requests for search, stream resolution, lyrics, edge tunneling, or voluntary contributions may interact with
          third-party providers including Cloudflare (edge proxy/tunnel), JioSaavn, YouTube, LRCLIB / lyrics.ovh, and
          Razorpay. Those providers process network requests under their own privacy policies.
        </p>
      </section>

      <section>
        <h2>4. Retention, Security &amp; Your Rights (DPDP Act, 2023)</h2>
        <p>
          In-memory presence expires after 60 seconds of inactivity, Live Lounge messages expire after 1 hour, and
          communication runs over HTTPS. You may request access, correction, or deletion of any personal information
          you submitted in feedback or grievance records via our <Link href="/grievance">Grievance Redressal</Link>{" "}
          page. We monitor the phased commencement of India&apos;s Digital Personal Data Protection Rules, 2025.
        </p>
      </section>
    </LegalPageShell>
  );
}
