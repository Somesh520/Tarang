import React from "react";
import Link from "next/link";

const LEGAL_NAV = [
  { href: "/terms", label: "Terms of Service" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/dmca", label: "Copyright & DMCA" },
  { href: "/third-party-sources", label: "Third-Party Sources" },
  { href: "/disclaimer", label: "Disclaimer" },
  { href: "/grievance", label: "Grievance Redressal" },
  { href: "/donations", label: "Donations Policy" },
];

export function LegalPageShell({
  eyebrow,
  title,
  subtitle,
  activeHref,
  children,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  activeHref: string;
  children: React.ReactNode;
}) {
  return (
    <div className="author-standalone-wrap">
      <div className="author-standalone-inner">
        <div className="legal-topbar">
          <Link href="/" className="legal-back">
            ← Back to Tarang
          </Link>
          <span className="legal-date">Last updated: December 2026</span>
        </div>

        <nav className="legal-nav" aria-label="Legal & Compliance Pages">
          {LEGAL_NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`legal-nav-pill${activeHref === item.href ? " active" : ""}`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <header className="legal-hero">
          <span className="eyebrow">{eyebrow}</span>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </header>

        <div className="legal-doc">{children}</div>
      </div>
    </div>
  );
}
