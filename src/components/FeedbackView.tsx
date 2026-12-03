"use client";

import React, { useEffect, useRef, useState } from "react";
import { apiPost, apiPostForm } from "@/lib/api";
import { BrandIcon, CheckIcon, CloseIcon, ImageIcon } from "./Icons";

const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;

async function toJpegUnder2MB(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Only image / JPEG files are allowed.");
  }
  if (file.size > MAX_SCREENSHOT_BYTES) {
    throw new Error("Image size must be 2 MB or smaller.");
  }
  const lower = file.type.toLowerCase();
  if (lower === "image/jpeg" || lower === "image/jpg") {
    return file;
  }

  const bmpUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Couldn't read that image."));
      el.src = bmpUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Couldn't process image as JPEG.");
    ctx.fillStyle = "#08090a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob) throw new Error("Couldn't encode image as JPEG.");
    if (blob.size > MAX_SCREENSHOT_BYTES) {
      throw new Error("Converted JPEG is over 2 MB. Please upload a smaller image.");
    }
    return blob;
  } finally {
    URL.revokeObjectURL(bmpUrl);
  }
}

export function FeedbackView({ standalone = false }: { standalone?: boolean }) {
  const [kind, setKind] = useState<"suggestion" | "bug">("suggestion");
  const [contact, setContact] = useState("");
  const [message, setMessage] = useState("");
  const [includeEnv, setIncludeEnv] = useState(true);
  const [shotBlob, setShotBlob] = useState<Blob | null>(null);
  const [shotName, setShotName] = useState("");
  const [shotPreview, setShotPreview] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [sentInfo, setSentInfo] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (shotPreview) URL.revokeObjectURL(shotPreview);
    };
  }, [shotPreview]);

  const clearScreenshot = () => {
    if (shotPreview) URL.revokeObjectURL(shotPreview);
    setShotBlob(null);
    setShotName("");
    setShotPreview("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg("");
    try {
      const jpeg = await toJpegUnder2MB(file);
      if (shotPreview) URL.revokeObjectURL(shotPreview);
      setShotBlob(jpeg);
      setShotName(file.name.replace(/\.[^.]+$/, "") + ".jpg");
      setShotPreview(URL.createObjectURL(jpeg));
    } catch (err: any) {
      clearScreenshot();
      setErrorMsg(err?.message || "Invalid screenshot file.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length < 5) {
      setErrorMsg("Please write at least 5 characters.");
      return;
    }
    setSubmitting(true);
    setErrorMsg("");
    setSentInfo(null);
    try {
      const context =
        kind === "bug" && includeEnv && typeof window !== "undefined"
          ? `${window.innerWidth}x${window.innerHeight} · ${navigator.userAgent.slice(0, 120)}`
          : "";
      if (kind === "bug" && shotBlob) {
        const form = new FormData();
        form.append("kind", "bug");
        form.append("contact", contact.trim());
        form.append("message", trimmed);
        if (context) form.append("context", context);
        form.append("screenshot", shotBlob, shotName || "bug-screenshot.jpg");
        await apiPostForm("/api/feedback", form);
      } else {
        await apiPost("/api/feedback", {
          kind,
          contact: contact.trim(),
          message: trimmed,
          context,
        });
      }
      setMessage("");
      clearScreenshot();
      setSentInfo(
        kind === "bug"
          ? "Bug report sent to Somesh. Thank you for helping fix it!"
          : "Suggestion sent to Somesh. Thanks for the idea!",
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Couldn't send right now. Try again shortly.");
    } finally {
      setSubmitting(false);
    }
  };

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
        <span className="eyebrow">Direct to Somesh</span>
        <h1>
          Suggest &amp; <span className="serif">report bugs.</span>
        </h1>
        <p>
          Share a feature idea or report any glitch you spot. Every submission goes straight to Somesh&apos;s inbox.
        </p>
      </div>

      <section className="section feedback-card" aria-label="Suggestions and Bug Reports">
        <div className="feedback-head">
          <div>
            <h2>{kind === "bug" ? "Report a Bug" : "Send a Suggestion"}</h2>
            <p>
              {kind === "bug"
                ? "Tell us what broke and optionally attach a screenshot (image / JPEG up to 2 MB)."
                : "Got an idea to make Tarang faster, cleaner, or better? Write it below."}
            </p>
          </div>
          <div className="feedback-tabs" role="tablist" aria-label="Feedback type">
            <button
              type="button"
              role="tab"
              aria-selected={kind === "suggestion"}
              className={`fb-tab${kind === "suggestion" ? " active" : ""}`}
              onClick={() => {
                setKind("suggestion");
                clearScreenshot();
                setErrorMsg("");
              }}
            >
              Suggestion
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={kind === "bug"}
              className={`fb-tab${kind === "bug" ? " active" : ""}`}
              onClick={() => {
                setKind("bug");
                setErrorMsg("");
              }}
            >
              Bug Report
            </button>
          </div>
        </div>

        <form className="feedback-form" onSubmit={(e) => void handleSubmit(e)}>
          <div className="feedback-row">
            <label className="fb-field">
              <span>Your name or @handle (optional)</span>
              <input
                type="text"
                maxLength={120}
                placeholder="e.g. @rahul or rahul@example.com"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
              />
            </label>
          </div>

          <label className="fb-field">
            <span>{kind === "bug" ? "What went wrong?" : "What should we build or improve?"}</span>
            <textarea
              rows={5}
              maxLength={2000}
              required
              placeholder={
                kind === "bug"
                  ? "Describe the bug, song/button involved, and device/browser if possible…"
                  : "Share a feature idea, UI polish, or playback suggestion…"
              }
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>

          {kind === "bug" && (
            <>
              <div className="fb-field">
                <span>Screenshot (optional · image/JPEG · max 2 MB)</span>
                <input
                  ref={fileInputRef}
                  id="bugScreenshotInput"
                  type="file"
                  accept="image/jpeg,image/jpg,image/png,image/webp,image/*"
                  hidden
                  onChange={(e) => void handleFileChange(e)}
                />
                {!shotPreview ? (
                  <button
                    type="button"
                    className="fb-upload-btn"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <ImageIcon />
                    <span>Attach screenshot (JPEG / Image · max 2 MB)</span>
                  </button>
                ) : (
                  <div className="fb-shot-preview">
                    <img src={shotPreview} alt="Bug screenshot preview" />
                    <div className="fb-shot-meta">
                      <b>{shotName || "bug-screenshot.jpg"}</b>
                      <span>JPEG · {shotBlob ? `${(shotBlob.size / 1024).toFixed(0)} KB` : ""}</span>
                    </div>
                    <button
                      type="button"
                      className="icon-btn sm"
                      aria-label="Remove screenshot"
                      title="Remove screenshot"
                      onClick={clearScreenshot}
                    >
                      <CloseIcon />
                    </button>
                  </div>
                )}
              </div>

              <label className="fb-check">
                <input type="checkbox" checked={includeEnv} onChange={(e) => setIncludeEnv(e.target.checked)} />
                <span>Attach basic screen size &amp; browser info to help debug</span>
              </label>
            </>
          )}

          {errorMsg && <p className="fb-status err">{errorMsg}</p>}
          {sentInfo && (
            <p className="fb-status ok">
              <CheckIcon />
              <span>{sentInfo}</span>
            </p>
          )}

          <div className="feedback-actions">
            <span className="fb-count">{message.trim().length}/2000</span>
            <button className="btn primary" type="submit" disabled={submitting}>
              {submitting ? "Sending…" : kind === "bug" ? "Send Bug Report" : "Send Suggestion"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
