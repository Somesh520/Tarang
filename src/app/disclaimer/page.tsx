import type { Metadata } from "next";
import Link from "next/link";
import { LegalPageShell } from "@/components/LegalPageShell";

export const metadata: Metadata = {
  title: "Disclaimer — Tarang",
  description: "AS-IS service disclaimer, third-party limitations, and liability notice for Tarang.",
};

export default function DisclaimerPage() {
  return (
    <LegalPageShell
      eyebrow="Legal · Disclaimer"
      title="Disclaimer"
      subtitle="Service scope, third-party content limitations, and liability notice."
      activeHref="/disclaimer"
    >
      <section>
        <h2>1. AS-IS &amp; AS-AVAILABLE Service</h2>
        <p>
          Tarang is a personal, non-commercial technical project provided strictly on an &ldquo;AS-IS&rdquo; and
          &ldquo;AS-AVAILABLE&rdquo; basis without express or implied warranties of uptime, uninterrupted playback, or
          fitness for a particular purpose.
        </p>
      </section>

      <section>
        <h2>2. Third-Party Content &amp; Accuracy</h2>
        <p>
          Track metadata, lyrics, and external audio streams originate from third-party services. Tarang does not
          guarantee the accuracy, completeness, or continued availability of any third-party track, lyric line, or
          external API.
        </p>
      </section>

      <section>
        <h2>3. No Automatic Legal Immunity</h2>
        <p>
          Nothing on this website grants a copyright licence or guarantees statutory immunity. Concerns regarding content
          or intermediary obligations can be reported immediately via{" "}
          <Link href="/dmca">Copyright &amp; DMCA</Link> or <Link href="/grievance">Grievance Redressal</Link>.
        </p>
      </section>
    </LegalPageShell>
  );
}
