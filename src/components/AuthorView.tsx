"use client";

import React from "react";
import Link from "next/link";
import {
  BrandIcon,
  ExternalLinkIcon,
  InstagramIcon,
  LinkedInIcon,
  ShieldIcon,
  XSocialIcon,
} from "./Icons";

const SOCIAL_LINKS = [
  {
    name: "X (Twitter)",
    handle: "@SOMESHTIWA60883",
    href: "https://x.com/SOMESHTIWA60883",
    note: "Updates & direct contact",
    Icon: XSocialIcon,
  },
  {
    name: "LinkedIn",
    handle: "somesh-tiwari-236555322",
    href: "https://www.linkedin.com/in/somesh-tiwari-236555322/",
    note: "Professional profile",
    Icon: LinkedInIcon,
  },
  {
    name: "Instagram",
    handle: "@someshxd",
    href: "https://www.instagram.com/someshxd/",
    note: "Personal updates",
    Icon: InstagramIcon,
  },
];

const LEGAL_SECTIONS = [
  {
    id: "non-commercial",
    tag: "01 · Non-Commercial",
    title: "Educational & Research Purpose",
    body: "Tarang is a personal, non-commercial technical project by Somesh Tiwari with no ads, subscriptions, or paid downloads. Optional Razorpay contributions are strictly voluntary server-cost tips.",
  },
  {
    id: "no-hosting",
    tag: "02 · Ownership",
    title: "No Media Hosted · Third-Party Sources",
    body: "Tarang does not host, upload, store, or sell copyrighted audio or lyrics. Streams and metadata resolve dynamically on demand from public third-party sources and LRCLIB; all rights belong to their respective owners.",
  },
  {
    id: "dmca",
    tag: "03 · Safe Harbor",
    title: "DMCA & Copyright Takedown Notice",
    body: "Operating strictly as a neutral intermediary (17 U.S.C. § 512 & India IT Act), any rights holder may request prompt removal or blocking of a track reference by messaging @SOMESHTIWA60883 on X or via LinkedIn with the track ID.",
  },
  {
    id: "privacy",
    tag: "04 · Privacy & Liability",
    title: "Local-First Storage & As-Is Disclaimer",
    body: "Library, playlists, and offline browser cache stay strictly in your browser with zero user tracking; Jam rooms are volatile in-memory only. Provided 'AS IS' without warranty, and users are responsible for local compliance.",
  },
];

export function AuthorView({ standalone = false }: { standalone?: boolean }) {
  return (
    <div className="author-page">
      {standalone && (
        <div className="author-standalone-bar">
          <a className="brand" href="/">
            <span className="mark">
              <BrandIcon />
            </span>
            <span>Tarang</span>
          </a>
          <a className="author-back-btn" href="/">
            Open Tarang Player
          </a>
        </div>
      )}

      <div className="greeting">
        <span className="eyebrow">Creator &amp; Legal</span>
        <h1>
          Somesh <span className="serif">Tiwari.</span>
        </h1>
        <p>Independent developer building Tarang — fast, ad-free web music built with Next.js and browser audio APIs.</p>
      </div>

      <section className="author-hero-card" aria-label="Author Profile">
        <div className="author-hero-top">
          <a
            className="author-avatar"
            href="https://www.instagram.com/someshxd/"
            target="_blank"
            rel="noopener noreferrer"
            title="Somesh Tiwari (@someshxd)"
          >
            <img src="/icons/somesh-avatar.jpg" alt="Somesh Tiwari (@someshxd)" />
          </a>
          <div className="author-identity">
            <div className="author-name-row">
              <h2>Somesh Tiwari</h2>
              <span className="author-badge">@someshxd</span>
            </div>
            <p className="author-bio">
              Full-stack &amp; systems developer. Reach out directly for feedback, collaborations, or compliance / DMCA
              inquiries.
            </p>
            <div className="author-pillars">
              <span className="chip">
                <span className="qa-dot" />
                Non-Commercial
              </span>
              <span className="chip">No Media Hosted</span>
              <span className="chip">Zero Tracking</span>
            </div>
          </div>
        </div>

        <div className="author-social-grid">
          {SOCIAL_LINKS.map(({ name, handle, href, note, Icon }) => (
            <a
              key={name}
              className="social-card"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="social-icon">
                <Icon />
              </span>
              <span className="social-meta">
                <b>{name}</b>
                <em>{handle}</em>
                <small>{note}</small>
              </span>
              <span className="social-ext" aria-hidden="true">
                <ExternalLinkIcon />
              </span>
            </a>
          ))}
        </div>
      </section>

      <section className="section" aria-label="Legal Notices">
        <div className="section-head">
          <div>
            <h2>Legal &amp; Safe-Harbor Summary</h2>
            <p>Key notices covering third-party sources, privacy, and DMCA compliance.</p>
          </div>
          <span className="legal-updated">
            <ShieldIcon />
            <span>Dec 2026</span>
          </span>
        </div>

        <div className="legal-grid">
          {LEGAL_SECTIONS.map((sec) => (
            <article key={sec.id} className="legal-card" id={`legal-${sec.id}`}>
              <span className="legal-tag">{sec.tag}</span>
              <h3>{sec.title}</h3>
              <div className="legal-body">
                <p>{sec.body}</p>
              </div>
            </article>
          ))}
        </div>

        <nav className="legal-nav" aria-label="Full Legal Policies" style={{ marginTop: 18 }}>
          <Link href="/terms" className="legal-nav-pill">Terms of Service</Link>
          <Link href="/privacy" className="legal-nav-pill">Privacy Policy</Link>
          <Link href="/dmca" className="legal-nav-pill">Copyright &amp; DMCA Form</Link>
          <Link href="/third-party-sources" className="legal-nav-pill">Third-Party Sources</Link>
          <Link href="/disclaimer" className="legal-nav-pill">Disclaimer</Link>
          <Link href="/grievance" className="legal-nav-pill">Grievance Redressal</Link>
          <Link href="/donations" className="legal-nav-pill">Donations Policy</Link>
        </nav>
      </section>
    </div>
  );
}
