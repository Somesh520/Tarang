import type { Metadata } from "next";
import { AuthorView } from "@/components/AuthorView";

export const metadata: Metadata = {
  title: "Author & Legal — Tarang",
  description:
    "Creator profile (Somesh Tiwari), social links, non-commercial research notice, DMCA takedown policy, privacy disclosure, and limitation of liability for Tarang.",
};

export default function AuthorPage() {
  return (
    <div className="author-standalone-wrap">
      <div className="author-standalone-inner">
        <AuthorView standalone />
      </div>
    </div>
  );
}
