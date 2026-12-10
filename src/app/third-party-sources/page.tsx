import type { Metadata } from "next";
import { LegalPageShell } from "@/components/LegalPageShell";

export const metadata: Metadata = {
  title: "Third-Party Sources — Tarang",
  description: "External music, lyrics, hosting, and payment providers used by Tarang.",
};

export default function ThirdPartySourcesPage() {
  return (
    <LegalPageShell
      eyebrow="Legal · Providers"
      title="Third-Party Sources"
      subtitle="External providers, attribution, and platform limitations."
      activeHref="/third-party-sources"
    >
      <section>
        <h2>1. Audio &amp; Catalog Metadata</h2>
        <ul>
          <li>
            <strong>JioSaavn:</strong> Used for catalog search, regional charts, and stream resolution, subject to
            applicable platform terms and licensing boundaries.
          </li>
          <li>
            <strong>YouTube / InnerTube:</strong> Used for search and fallback stream resolution, subject to YouTube
            platform terms and caching/redistribution restrictions.
          </li>
        </ul>
      </section>

      <section>
        <h2>2. Lyrics &amp; Artwork</h2>
        <ul>
          <li>
            <strong>LRCLIB &amp; lyrics.ovh:</strong> Used for time-synced LRC and plain lyrics lookup, with source
            attribution shown in the Lyrics player.
          </li>
          <li>
            <strong>Artwork &amp; Metadata:</strong> Track titles, artist names, and album thumbnails remain the property
            of their respective rights holders.
          </li>
        </ul>
      </section>

      <section>
        <h2>3. Infrastructure &amp; Payments</h2>
        <ul>
          <li>
            <strong>Cloudflare:</strong> Edge DNS, HTTPS termination, and tunnel routing.
          </li>
          <li>
            <strong>Razorpay:</strong> Processes optional, voluntary server-cost contributions under Razorpay&apos;s
            checkout and privacy terms.
          </li>
        </ul>
      </section>
    </LegalPageShell>
  );
}
