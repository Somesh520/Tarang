"use client";

import React, { useState } from "react";

export function TakedownForm({ kind = "dmca" }: { kind?: "dmca" | "grievance" }) {
  const [rightsHolderName, setRightsHolderName] = useState("");
  const [companyOrOrg, setCompanyOrOrg] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [workDescription, setWorkDescription] = useState("");
  const [trackUrl, setTrackUrl] = useState("");
  const [trackId, setTrackId] = useState("");
  const [explanation, setExplanation] = useState("");
  const [proof, setProof] = useState("");
  const [goodFaith, setGoodFaith] = useState(false);
  const [signature, setSignature] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refId, setRefId] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/takedown", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          rights_holder_name: rightsHolderName,
          company_or_organisation: companyOrOrg,
          contact_email: contactEmail,
          copyrighted_work_description: workDescription,
          tarang_track_url: trackUrl,
          track_id: trackId,
          infringement_explanation: explanation,
          proof_of_ownership_or_authority: proof,
          good_faith_declaration: goodFaith,
          electronic_signature: signature,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; referenceId?: string; message?: string };
      if (!res.ok || !data?.ok) {
        throw new Error(data?.message || "Submission failed.");
      }
      setRefId(data.referenceId || "submitted");
    } catch (err) {
      setError((err as Error)?.message || "Could not submit notice.");
    } finally {
      setBusy(false);
    }
  };

  if (refId) {
    return (
      <div className="legal-callout success">
        <h3>Notice Recorded</h3>
        <p>
          Your {kind === "dmca" ? "copyright / DMCA takedown" : "grievance"} notice has been logged with reference ID{" "}
          <code>{refId}</code>. Valid notices are reviewed and acted upon promptly.
        </p>
      </div>
    );
  }

  return (
    <form className="legal-form" onSubmit={handleSubmit}>
      <div className="legal-form-grid">
        <label>
          <span>{kind === "dmca" ? "Rights Holder / Claimant Name *" : "Complainant Name *"}</span>
          <input
            type="text"
            required
            value={rightsHolderName}
            onChange={(e) => setRightsHolderName(e.target.value)}
            placeholder="Full legal name"
          />
        </label>
        <label>
          <span>Company / Organisation (optional)</span>
          <input
            type="text"
            value={companyOrOrg}
            onChange={(e) => setCompanyOrOrg(e.target.value)}
            placeholder="Label, publisher, or company"
          />
        </label>
        <label>
          <span>Contact Email *</span>
          <input
            type="email"
            required
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
            placeholder="you@domain.com"
          />
        </label>
        <label>
          <span>Tarang Track ID (optional)</span>
          <input
            type="text"
            value={trackId}
            onChange={(e) => setTrackId(e.target.value)}
            placeholder="e.g. jsv_... or 11-char ID"
          />
        </label>
      </div>

      <label>
        <span>Tarang Track URL (optional)</span>
        <input
          type="url"
          value={trackUrl}
          onChange={(e) => setTrackUrl(e.target.value)}
          placeholder="https://tarang.somesh.tech/?track=..."
        />
      </label>

      {kind === "dmca" && (
        <label>
          <span>Copyrighted Work Description *</span>
          <textarea
            rows={2}
            required
            value={workDescription}
            onChange={(e) => setWorkDescription(e.target.value)}
            placeholder="Title, artist, ISRC/registration details of the copyrighted work"
          />
        </label>
      )}

      <label>
        <span>{kind === "dmca" ? "Infringement Explanation *" : "Complaint / Grievance Details *"}</span>
        <textarea
          rows={3}
          required
          value={explanation}
          onChange={(e) => setExplanation(e.target.value)}
          placeholder="Describe the issue and requested action"
        />
      </label>

      <label>
        <span>Proof of Ownership or Authority (URL / Details)</span>
        <input
          type="text"
          value={proof}
          onChange={(e) => setProof(e.target.value)}
          placeholder="Link to official release, copyright record, or authorization statement"
        />
      </label>

      <label className="legal-checkbox">
        <input
          type="checkbox"
          required={kind === "dmca"}
          checked={goodFaith}
          onChange={(e) => setGoodFaith(e.target.checked)}
        />
        <span>
          I have a good-faith belief that the disputed use is not authorized by the rights holder, its agent, or the law, and the information in this notice is accurate.
        </span>
      </label>

      <label>
        <span>Electronic Signature (Type your full name) *</span>
        <input
          type="text"
          required
          value={signature}
          onChange={(e) => setSignature(e.target.value)}
          placeholder="/s/ Full Name"
        />
      </label>

      {error && <p className="legal-form-err">{error}</p>}

      <button type="submit" className="legal-submit-btn" disabled={busy}>
        {busy ? "Submitting…" : kind === "dmca" ? "Submit Copyright Notice" : "Submit Grievance"}
      </button>
    </form>
  );
}
