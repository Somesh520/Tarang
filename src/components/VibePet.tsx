"use client";

import React, { useEffect, useRef, useState } from "react";
import { useTarang } from "@/context/TarangContext";

type VibeMood = "sad" | "happy" | "romantic" | "chill" | "energetic" | "party";
type VibeGesture = "headbang" | "bounce" | "sway" | "droop" | "purr" | "jump" | "vibing" | "sleep";
type VibeEyes = "heart" | "sparkle" | "happy" | "cry" | "chill" | "closed" | "wide";
type VibeMouth = "smile" | "sing" | "frown" | "smirk" | "ooh" | "sleep";

interface VibeState {
  mood: VibeMood;
  label: string;
  reaction: string;
  gesture: VibeGesture;
  eyes: VibeEyes;
  mouth: VibeMouth;
  emojis: string[];
  blush: number;
  earTilt: number;
  headphones: boolean;
  scale: number;
  tempoMs: number;
  color: string;
  source: "groq" | "local";
}

const DEFAULT_VIBE: VibeState = {
  mood: "chill",
  label: "Idle",
  reaction: "play a song to vibe",
  gesture: "sleep",
  eyes: "closed",
  mouth: "sleep",
  emojis: ["♪", "✨"],
  blush: 0.25,
  earTilt: -8,
  headphones: false,
  scale: 0.96,
  tempoMs: 2600,
  color: "#d9ff4b",
  source: "local",
};

function CatEyes({ eyes }: { eyes: VibeEyes }) {
  if (eyes === "closed") {
    return (
      <g stroke="#2a160c" strokeWidth="2.4" strokeLinecap="round" fill="none">
        <path d="M51 64 Q56 68 61 64" />
        <path d="M79 64 Q84 68 89 64" />
      </g>
    );
  }
  if (eyes === "happy") {
    return (
      <g stroke="#2a160c" strokeWidth="2.6" strokeLinecap="round" fill="none">
        <path d="M50 65 Q56 58 62 65" />
        <path d="M78 65 Q84 58 90 65" />
      </g>
    );
  }
  if (eyes === "heart") {
    return (
      <g className="cat-heart-eyes">
        <path
          d="M56 67 C56 67 49 62.5 49 58.6 C49 56.2 51 54.6 53.2 54.6 C54.7 54.6 55.6 55.5 56 56.4 C56.4 55.5 57.3 54.6 58.8 54.6 C61 54.6 63 56.2 63 58.6 C63 62.5 56 67 56 67 Z"
          fill="#fb7185"
        />
        <path
          d="M84 67 C84 67 77 62.5 77 58.6 C77 56.2 79 54.6 81.2 54.6 C82.7 54.6 83.6 55.5 84 56.4 C84.4 55.5 85.3 54.6 86.8 54.6 C89 54.6 91 56.2 91 58.6 C91 62.5 84 67 84 67 Z"
          fill="#fb7185"
        />
        <circle cx="52.5" cy="57.5" r="1.3" fill="#fff" opacity="0.85" />
        <circle cx="80.5" cy="57.5" r="1.3" fill="#fff" opacity="0.85" />
      </g>
    );
  }
  if (eyes === "cry") {
    return (
      <g>
        <path d="M48 56 Q53 53 59 55" stroke="#7c2d12" strokeWidth="2.1" strokeLinecap="round" fill="none" />
        <path d="M92 56 Q87 53 81 55" stroke="#7c2d12" strokeWidth="2.1" strokeLinecap="round" fill="none" />
        <ellipse cx="56" cy="63.5" rx="5.2" ry="5.6" fill="#1e1614" />
        <ellipse cx="84" cy="63.5" rx="5.2" ry="5.6" fill="#1e1614" />
        <circle cx="54.2" cy="61.5" r="2.1" fill="#fff" />
        <circle cx="82.2" cy="61.5" r="2.1" fill="#fff" />
        <circle cx="57.8" cy="65.8" r="1.1" fill="#93c5fd" />
        <circle cx="85.8" cy="65.8" r="1.1" fill="#93c5fd" />
        <path className="cat-tear t1" d="M51.5 67 C51.5 67 48.5 72 48.5 74.2 A3 3 0 0 0 54.5 74.2 C54.5 72 51.5 67 51.5 67 Z" fill="#60a5fa" />
        <path className="cat-tear t2" d="M88.5 67 C88.5 67 85.5 72 85.5 74.2 A3 3 0 0 0 91.5 74.2 C91.5 72 88.5 67 88.5 67 Z" fill="#60a5fa" />
      </g>
    );
  }
  if (eyes === "chill") {
    return (
      <g className="cat-blink">
        <ellipse cx="56" cy="64" rx="4.6" ry="3.8" fill="#1e1614" />
        <ellipse cx="84" cy="64" rx="4.6" ry="3.8" fill="#1e1614" />
        <circle cx="54.4" cy="62.7" r="1.5" fill="#fff" />
        <circle cx="82.4" cy="62.7" r="1.5" fill="#fff" />
        <path d="M50 61.5 Q56 60 62 61.5" stroke="#f97316" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M78 61.5 Q84 60 90 61.5" stroke="#f97316" strokeWidth="3.5" strokeLinecap="round" />
      </g>
    );
  }
  if (eyes === "wide") {
    return (
      <g className="cat-blink">
        <circle cx="56" cy="62" r="6.2" fill="#1e1614" />
        <circle cx="84" cy="62" r="6.2" fill="#1e1614" />
        <circle cx="53.8" cy="59.6" r="2.4" fill="#fff" />
        <circle cx="81.8" cy="59.6" r="2.4" fill="#fff" />
        <circle cx="58.2" cy="64.5" r="1.2" fill="#fff" opacity="0.75" />
        <circle cx="86.2" cy="64.5" r="1.2" fill="#fff" opacity="0.75" />
      </g>
    );
  }
  // sparkle
  return (
    <g className="cat-blink">
      <ellipse cx="56" cy="62.5" rx="5.2" ry="5.6" fill="#1e1614" />
      <ellipse cx="84" cy="62.5" rx="5.2" ry="5.6" fill="#1e1614" />
      <circle cx="54.2" cy="60.4" r="2.2" fill="#fff" />
      <circle cx="82.2" cy="60.4" r="2.2" fill="#fff" />
      <circle cx="57.7" cy="64.6" r="1.1" fill="#fff" opacity="0.78" />
      <circle cx="85.7" cy="64.6" r="1.1" fill="#fff" opacity="0.78" />
    </g>
  );
}

function CatMouth({ mouth }: { mouth: VibeMouth }) {
  if (mouth === "frown") {
    return <path d="M65.5 74.5 Q70 70.5 74.5 74.5" stroke="#2a160c" strokeWidth="2.1" strokeLinecap="round" fill="none" />;
  }
  if (mouth === "sing") {
    return (
      <g>
        <path d="M64 71.5 Q67 74.2 70 71.5 Q73 74.2 76 71.5" stroke="#2a160c" strokeWidth="1.9" strokeLinecap="round" fill="none" />
        <ellipse cx="70" cy="75.2" rx="3.4" ry="3.6" fill="#e11d48" />
        <ellipse cx="70" cy="76.6" rx="2.1" ry="1.4" fill="#fda4af" />
      </g>
    );
  }
  if (mouth === "smirk") {
    return <path d="M64.5 72.5 Q70 74.5 76 70.8" stroke="#2a160c" strokeWidth="2" strokeLinecap="round" fill="none" />;
  }
  if (mouth === "ooh") {
    return <ellipse cx="70" cy="74" rx="2.5" ry="3" fill="#2a160c" />;
  }
  if (mouth === "sleep") {
    return <circle cx="70" cy="73.2" r="1.6" fill="#2a160c" opacity="0.75" />;
  }
  return <path d="M63.5 71.5 Q66.7 75.2 70 72 Q73.3 75.2 76.5 71.5" stroke="#2a160c" strokeWidth="2" strokeLinecap="round" fill="none" />;
}

export function VibePet() {
  const { current, isPlaying } = useTarang();
  const [vibe, setVibe] = useState<VibeState>(DEFAULT_VIBE);
  const [hidden, setHidden] = useState(false);
  const [bubblePinned, setBubblePinned] = useState(false);
  const [bubbleFlash, setBubbleFlash] = useState(false);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!current?.title) {
      setVibe(DEFAULT_VIBE);
      return;
    }

    let cancelled = false;
    setBubbleFlash(false);
    const qs = new URLSearchParams({
      title: current.title,
      artist: current.artist || "",
    });
    fetch(`/api/vibe?${qs.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: VibeState | null) => {
        if (cancelled || !data?.mood) return;
        setVibe(data);
        setBubbleFlash(true);
        if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
        flashTimerRef.current = setTimeout(() => setBubbleFlash(false), 4500);
      })
      .catch(() => {
        /* keep previous vibe */
      });

    return () => {
      cancelled = true;
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, [current?.id, current?.title, current?.artist]);

  if (hidden) {
    return (
      <button
        type="button"
        className="vibe-pet-restore"
        title="Show Tarang cat"
        aria-label="Show Tarang cat"
        onClick={() => setHidden(false)}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
          <path d="M5 10L7 4l4 3h2l4-3 2 6a7 7 0 1 1-14 0Z" fill="#fb923c" />
          <circle cx="9.5" cy="12" r="1.1" fill="#1e1614" />
          <circle cx="14.5" cy="12" r="1.1" fill="#1e1614" />
        </svg>
      </button>
    );
  }

  const activeGesture: VibeGesture = isPlaying ? vibe.gesture : "sleep";
  const activeEyes: VibeEyes = isPlaying ? vibe.eyes : "closed";
  const activeMouth: VibeMouth = isPlaying ? vibe.mouth : "sleep";
  const moodColor = isPlaying ? vibe.color : "#8e949e";
  const activeEarTilt = isPlaying ? vibe.earTilt : -10;
  const activeBlush = isPlaying ? vibe.blush : 0.22;
  const activeScale = isPlaying ? vibe.scale : 0.96;
  const showHeadphones = isPlaying && vibe.headphones;
  const showBubble = bubblePinned || bubbleFlash;
  const tempo = Math.max(380, Math.min(2800, vibe.tempoMs || 800));
  const emojiList = isPlaying ? vibe.emojis : [];

  return (
    <div
      className={`vibe-pet gesture-${activeGesture}${showBubble ? " show-bubble" : ""}`}
      style={
        {
          "--vibe-color": moodColor,
          "--vibe-tempo": `${tempo}ms`,
          "--cat-scale": activeScale,
          "--ear-tilt-l": `${activeEarTilt}deg`,
          "--ear-tilt-r": `${-activeEarTilt}deg`,
        } as React.CSSProperties
      }
      aria-label="Vibing cat companion"
    >
      <div className="vibe-bubble" role="status">
        <div className="vibe-bubble-top">
          <span className="vibe-dot" />
          <span>{isPlaying ? vibe.label : current ? "Paused" : "Ready"}</span>
          {vibe.source === "groq" && isPlaying && <span className="vibe-ai">AI</span>}
        </div>
        <p className="vibe-reaction">
          {isPlaying ? vibe.reaction : current ? "napping till you play" : "play a song to vibe"}
        </p>
      </div>

      <div className="vibe-stage">
        <button
          type="button"
          className="vibe-close"
          title="Hide cat"
          aria-label="Hide cat"
          onClick={() => setHidden(true)}
        >
          ×
        </button>

        {/* Groq-chosen floating emojis */}
        {emojiList.length > 0 && (
          <div className="vibe-emojis" aria-hidden="true">
            {emojiList.slice(0, 3).map((em, idx) => (
              <span key={`${current?.id}-${em}-${idx}`} className={`vibe-em em-${idx + 1}`}>
                {em}
              </span>
            ))}
          </div>
        )}

        <button
          type="button"
          className="vibe-cat-btn"
          title={bubblePinned ? "Hide mood note" : "Pin mood note"}
          onClick={() => {
            setBubblePinned((p) => !p);
            setBubbleFlash(false);
          }}
        >
          <svg
            className="vibe-cat-svg"
            viewBox="0 0 140 132"
            width="92"
            height="86"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <linearGradient id="catFur" x1="35" y1="20" x2="105" y2="118" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#ffc071" />
                <stop offset="55%" stopColor="#f9842c" />
                <stop offset="100%" stopColor="#d95b14" />
              </linearGradient>
              <linearGradient id="catBelly" x1="70" y1="78" x2="70" y2="118" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#fff7eb" />
                <stop offset="100%" stopColor="#fde1be" />
              </linearGradient>
              <linearGradient id="catEarInner" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fda4af" />
                <stop offset="100%" stopColor="#fb7185" />
              </linearGradient>
              <radialGradient id="catAura" cx="50%" cy="55%" r="50%">
                <stop offset="0%" stopColor={moodColor} stopOpacity="0.34" />
                <stop offset="70%" stopColor={moodColor} stopOpacity="0.06" />
                <stop offset="100%" stopColor={moodColor} stopOpacity="0" />
              </radialGradient>
            </defs>

            <ellipse className="cat-aura" cx="70" cy="76" rx="54" ry="44" fill="url(#catAura)" />
            <ellipse className="cat-shadow" cx="70" cy="117" rx="34" ry="6.5" fill="#000" opacity="0.5" />

            <g className="cat-tail">
              <path
                d="M94 102 C116 102 126 84 118 68 C115 62 108 64 110 70 C115 82 107 92 92 93 Z"
                fill="url(#catFur)"
              />
              <circle cx="114.2" cy="67.5" r="4.8" fill="#fff3e0" />
            </g>

            <g className="cat-body">
              <path
                d="M42 106 C42 84 53 74 70 74 C87 74 98 84 98 106 C98 114 91 116 70 116 C49 116 42 114 42 106 Z"
                fill="url(#catFur)"
              />
              <ellipse cx="70" cy="101" rx="16.5" ry="13.5" fill="url(#catBelly)" />
              <path d="M44 93 Q49 94.5 52 93" stroke="#c2410c" strokeWidth="2.4" strokeLinecap="round" opacity="0.45" />
              <path d="M43 100 Q48 101.5 51 100" stroke="#c2410c" strokeWidth="2.4" strokeLinecap="round" opacity="0.45" />
              <path d="M96 93 Q91 94.5 88 93" stroke="#c2410c" strokeWidth="2.4" strokeLinecap="round" opacity="0.45" />
              <path d="M97 100 Q92 101.5 89 100" stroke="#c2410c" strokeWidth="2.4" strokeLinecap="round" opacity="0.45" />
            </g>

            <g className="cat-paw-l">
              <ellipse cx="55" cy="113" rx="8.5" ry="5.5" fill="#fff4e6" />
              <path d="M52 113.5 v2.8 M55 113.8 v2.8 M58 113.5 v2.8" stroke="#e0a97c" strokeWidth="1.2" strokeLinecap="round" />
            </g>
            <g className="cat-paw-r">
              <ellipse cx="85" cy="113" rx="8.5" ry="5.5" fill="#fff4e6" />
              <path d="M82 113.5 v2.8 M85 113.8 v2.8 M88 113.5 v2.8" stroke="#e0a97c" strokeWidth="1.2" strokeLinecap="round" />
            </g>

            <g className="cat-head">
              <g className="cat-ear-l">
                <path d="M42 52 L37 26 Q38 22 42 24 L58 37 Z" fill="url(#catFur)" />
                <path d="M44.5 47 L41.5 30.5 L53 39 Z" fill="url(#catEarInner)" opacity="0.9" />
              </g>
              <g className="cat-ear-r">
                <path d="M98 52 L103 26 Q102 22 98 24 L82 37 Z" fill="url(#catFur)" />
                <path d="M95.5 47 L98.5 30.5 L87 39 Z" fill="url(#catEarInner)" opacity="0.9" />
              </g>

              <ellipse cx="70" cy="61" rx="31" ry="26" fill="url(#catFur)" />
              <path d="M70 36 v8.5 M63 37.5 l2 6.5 M77 37.5 l-2 6.5" stroke="#c2410c" strokeWidth="2.8" strokeLinecap="round" opacity="0.52" />
              <ellipse cx="70" cy="72" rx="13.5" ry="9.5" fill="#fff6ea" opacity="0.96" />

              <ellipse cx="49" cy="69.5" rx="5.6" ry="3.1" fill="#fb7185" opacity={activeBlush} />
              <ellipse cx="91" cy="69.5" rx="5.6" ry="3.1" fill="#fb7185" opacity={activeBlush} />

              <g stroke="#7c2d12" strokeWidth="1.2" strokeLinecap="round" opacity="0.45">
                <path d="M44 69 H33 M44 73 L34 75.5" />
                <path d="M96 69 H107 M96 73 L106 75.5" />
              </g>

              <CatEyes eyes={activeEyes} />
              <path d="M67 68.5 Q70 66.8 73 68.5 Q70 72.2 67 68.5 Z" fill="#fb7185" />
              <CatMouth mouth={activeMouth} />

              {showHeadphones && (
                <g className="cat-headphones">
                  <path d="M36 60 C36 33 104 33 104 60" stroke="#171b23" strokeWidth="5.2" strokeLinecap="round" fill="none" />
                  <path d="M42 46 C54 36 86 36 98 46" stroke={moodColor} strokeWidth="1.8" strokeLinecap="round" fill="none" opacity="0.9" />
                  <rect x="30.5" y="51" width="11" height="19" rx="5.5" fill="#171b23" stroke="#2c3340" strokeWidth="1" />
                  <rect x="32.5" y="55" width="3" height="11" rx="1.5" fill={moodColor} />
                  <rect x="98.5" y="51" width="11" height="19" rx="5.5" fill="#171b23" stroke="#2c3340" strokeWidth="1" />
                  <rect x="104.5" y="55" width="3" height="11" rx="1.5" fill={moodColor} />
                </g>
              )}
            </g>

            {activeGesture === "sleep" && (
              <g className="cat-fx-zzz" fill="#9ca3af" fontFamily="system-ui, sans-serif" fontWeight="700">
                <text className="cat-z z1" x="102" y="42" fontSize="11">z</text>
                <text className="cat-z z2" x="110" y="32" fontSize="13">z</text>
                <text className="cat-z z3" x="119" y="21" fontSize="10">z</text>
              </g>
            )}

            {isPlaying && (
              <g className="cat-eq" fill={moodColor}>
                <rect className="eq b1" x="16" y="102" width="3.2" height="12" rx="1.6" />
                <rect className="eq b2" x="21.5" y="96" width="3.2" height="18" rx="1.6" />
                <rect className="eq b3" x="27" y="105" width="3.2" height="9" rx="1.6" />
              </g>
            )}
          </svg>
        </button>
      </div>
    </div>
  );
}
