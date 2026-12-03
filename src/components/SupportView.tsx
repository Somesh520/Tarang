"use client";

import React, { useState } from "react";
import { apiPost } from "@/lib/api";
import { BrandIcon, CheckIcon, HeartIcon, ShieldIcon } from "./Icons";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, any>) => {
      open: () => void;
      on: (event: string, cb: (res: any) => void) => void;
    };
  }
}

const PRESETS = [49, 99, 249, 499];

function loadRazorpayScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser required"));
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Failed to load Razorpay Checkout.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Couldn't load Razorpay Checkout. Check your connection."));
    document.body.appendChild(script);
  });
}

export function SupportView({ standalone = false, onBackHome }: { standalone?: boolean; onBackHome?: () => void }) {
  const [amount, setAmount] = useState<number>(99);
  const [customVal, setCustomVal] = useState<string>("");
  const [supporter, setSupporter] = useState<string>("");
  const [note, setNote] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [receipt, setReceipt] = useState<{
    paymentId: string;
    amountInr: number;
    supporter: string;
    note: string;
  } | null>(null);

  const effectiveAmount = customVal.trim() ? Math.round(Number(customVal)) : amount;

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSupporter = supporter.trim();
    if (cleanSupporter.length < 2) {
      setErrorMsg("Please enter your name or @handle so we can feature you on Sponsors.");
      return;
    }
    if (!Number.isFinite(effectiveAmount) || effectiveAmount < 5 || effectiveAmount > 50_000) {
      setErrorMsg("Please choose or enter an amount between ₹5 and ₹50,000.");
      return;
    }

    setLoading(true);
    setErrorMsg("");
    setReceipt(null);

    try {
      const [order] = await Promise.all([
        apiPost<{ ok: boolean; keyId: string; orderId: string; amount: number; currency: string }>(
          "/api/support/order",
          {
            amountInr: effectiveAmount,
            supporter: cleanSupporter,
            note: note.trim(),
          },
        ),
        loadRazorpayScript(),
      ]);

      if (!window.Razorpay) throw new Error("Razorpay Checkout is unavailable.");

      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: "Tarang",
        description: "Voluntary Server & Domain Cost Support",
        image: `${window.location.origin}/icons/icon-512.png`,
        order_id: order.orderId,
        theme: { color: "#d9ff4b" },
        notes: {
          purpose: "Server Cost Contribution",
          ...(supporter.trim() ? { supporter: supporter.trim() } : {}),
        },
        prefill: supporter.trim() ? { name: supporter.trim() } : undefined,
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const cleanSupporter = supporter.trim();
            const cleanNote = note.trim();
            await apiPost("/api/support/verify", {
              ...response,
              amountInr: effectiveAmount,
              supporter: cleanSupporter,
              note: cleanNote,
            });
            setReceipt({
              paymentId: response.razorpay_payment_id,
              amountInr: effectiveAmount,
              supporter: cleanSupporter || "Kind Listener",
              note: cleanNote,
            });
            setNote("");
          } catch (verifyErr: any) {
            setErrorMsg(verifyErr?.message || "Payment verification failed. Contact Somesh with your payment ID.");
          } finally {
            setLoading(false);
          }
        },
        modal: {
          ondismiss: () => setLoading(false),
        },
      });

      rzp.on("payment.failed", (resp: any) => {
        setErrorMsg(resp?.error?.description || "Payment was not completed.");
        setLoading(false);
      });

      rzp.open();
    } catch (err: any) {
      setErrorMsg(err?.message || "Couldn't initialize Razorpay payment.");
      setLoading(false);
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
        <span className="eyebrow">Support Our Work</span>
        <h1>
          Help cover <span className="serif">server costs.</span>
        </h1>
        <p>
          Tarang stays completely free with zero ads, zero paywalls, and no logins. If you enjoy using Tarang, a small
          voluntary contribution helps pay for hosting, domain renewal, and infrastructure uptime.
        </p>
      </div>

      <section className="section support-card" aria-label="Support Server Costs">
        <div className="support-head">
          <div>
            <h2>Choose an amount (INR)</h2>
            <p>Voluntary tip via UPI, Cards, Wallets, or NetBanking — powered by Razorpay.</p>
          </div>
          <span className="legal-updated">
            <ShieldIcon />
            <span>100% Voluntary · Zero Paywall</span>
          </span>
        </div>

        <form className="feedback-form" onSubmit={(e) => void handlePay(e)}>
          <div className="support-presets" role="group" aria-label="Preset support amounts">
            {PRESETS.map((val) => {
              const active = !customVal.trim() && amount === val;
              return (
                <button
                  key={val}
                  type="button"
                  className={`sup-chip${active ? " active" : ""}`}
                  onClick={() => {
                    setAmount(val);
                    setCustomVal("");
                    setErrorMsg("");
                  }}
                >
                  <span>₹{val}</span>
                  {val === 99 && <small>Popular</small>}
                </button>
              );
            })}
            <label className={`sup-custom${customVal.trim() ? " active" : ""}`}>
              <span>₹</span>
              <input
                type="number"
                min={5}
                max={50000}
                step={1}
                placeholder="Custom (min ₹5)"
                value={customVal}
                onChange={(e) => {
                  setCustomVal(e.target.value);
                  setErrorMsg("");
                }}
              />
            </label>
          </div>

          <div className="support-fields-grid">
            <label className="fb-field">
              <span>Your name or @handle *</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                placeholder="e.g. Rohan / @rohan (shown on Sponsors)"
                value={supporter}
                onChange={(e) => {
                  setSupporter(e.target.value);
                  if (errorMsg) setErrorMsg("");
                }}
              />
            </label>
            <label className="fb-field">
              <span>Message for Somesh (optional)</span>
              <input
                type="text"
                maxLength={200}
                placeholder="e.g. Keep building Tarang!"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </div>

          {errorMsg && <p className="fb-status err">{errorMsg}</p>}
          {receipt && (
            <div className="support-thanks-card" role="status" aria-live="polite">
              <div className="support-thanks-top">
                <span className="support-thanks-icon">
                  <CheckIcon />
                </span>
                <div>
                  <span className="support-thanks-badge">Verified Sponsor · ₹{receipt.amountInr}</span>
                  <h3>Thank you, {receipt.supporter}!</h3>
                </div>
              </div>
              <p className="support-thanks-msg">
                Your generous contribution helps keep Tarang 100% free, ad-free, and fast for everyone. Your name is
                now live on the <b>Tarang Sponsors</b> wall on the Home page!
              </p>
              {receipt.note && <blockquote className="support-thanks-quote">“{receipt.note}”</blockquote>}
              <div className="support-thanks-foot">
                <span className="support-thanks-id">
                  Payment ID: <code>{receipt.paymentId}</code>
                </span>
                {standalone || !onBackHome ? (
                  <a className="sponsor-cta-btn" href="/">
                    See Your Name on Home →
                  </a>
                ) : (
                  <button className="sponsor-cta-btn" type="button" onClick={onBackHome}>
                    See Your Name on Home →
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="feedback-actions">
            <span className="fb-count">Secured by Razorpay · Voluntary contribution (non-commercial)</span>
            <button className="btn primary sup-pay-btn" type="submit" disabled={loading}>
              <HeartIcon filled />
              <span>
                {loading
                  ? "Opening Checkout…"
                  : `Support ₹${Number.isFinite(effectiveAmount) && effectiveAmount > 0 ? effectiveAmount : 99}`}
              </span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
