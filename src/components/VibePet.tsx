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
  reaction: "koi gaana lagao, vibe shuru karein",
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
      <g stroke="#2c1608" strokeWidth="2.6" strokeLinecap="round" fill="none">
        <path d="M49.5 64 Q56 69 62.5 64" />
        <path d="M77.5 64 Q84 69 90.5 64" />
      </g>
    );
  }
  if (eyes === "happy") {
    return (
      <g stroke="#2c1608" strokeWidth="2.8" strokeLinecap="round" fill="none">
        <path d="M49.5 65.5 Q56 57.5 62.5 65.5" />
        <path d="M77.5 65.5 Q84 57.5 90.5 65.5" />
        <path d="M48 61.5 l-2.2 -1.6 M92 61.5 l2.2 -1.6" stroke="#c2410c" strokeWidth="1.5" opacity="0.55" />
      </g>
    );
  }
  if (eyes === "heart") {
    return (
      <g className="cat-heart-eyes">
        <path
          d="M56 68 C56 68 48.2 63 48.2 58.6 C48.2 55.9 50.4 54.1 52.8 54.1 C54.5 54.1 55.5 55.1 56 56.1 C56.5 55.1 57.5 54.1 59.2 54.1 C61.6 54.1 63.8 55.9 63.8 58.6 C63.8 63 56 68 56 68 Z"
          fill="#fb7185"
        />
        <path
          d="M84 68 C84 68 76.2 63 76.2 58.6 C76.2 55.9 78.4 54.1 80.8 54.1 C82.5 54.1 83.5 55.1 84 56.1 C84.5 55.1 85.5 54.1 87.2 54.1 C89.6 54.1 91.8 55.9 91.8 58.6 C91.8 63 84 68 84 68 Z"
          fill="#fb7185"
        />
        <circle cx="52.3" cy="57.4" r="1.45" fill="#fff" opacity="0.9" />
        <circle cx="80.3" cy="57.4" r="1.45" fill="#fff" opacity="0.9" />
      </g>
    );
  }
  if (eyes === "cry") {
    return (
      <g>
        <path d="M47 56 Q53 52.4 59.5 54.8" stroke="#7c2d12" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        <path d="M93 56 Q87 52.4 80.5 54.8" stroke="#7c2d12" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        <ellipse cx="56" cy="63.5" rx="5.5" ry="6" fill="#1e1614" />
        <ellipse cx="84" cy="63.5" rx="5.5" ry="6" fill="#1e1614" />
        <ellipse cx="56" cy="67.2" rx="4.4" ry="2.2" fill="#60a5fa" opacity="0.45" />
        <ellipse cx="84" cy="67.2" rx="4.4" ry="2.2" fill="#60a5fa" opacity="0.45" />
        <circle cx="54" cy="61.2" r="2.3" fill="#fff" />
        <circle cx="82" cy="61.2" r="2.3" fill="#fff" />
        <circle cx="57.9" cy="65.7" r="1.2" fill="#bae6fd" />
        <circle cx="85.9" cy="65.7" r="1.2" fill="#bae6fd" />
        <path className="cat-tear t1" d="M51 67 C51 67 48 72.2 48 74.6 A3 3 0 0 0 54 74.6 C54 72.2 51 67 51 67 Z" fill="#60a5fa" />
        <path className="cat-tear t2" d="M89 67 C89 67 86 72.2 86 74.6 A3 3 0 0 0 92 74.6 C92 72.2 89 67 89 67 Z" fill="#60a5fa" />
      </g>
    );
  }
  if (eyes === "chill") {
    return (
      <g className="cat-blink">
        <ellipse cx="56" cy="64.5" rx="4.8" ry="4" fill="#1e1614" />
        <ellipse cx="84" cy="64.5" rx="4.8" ry="4" fill="#1e1614" />
        <circle cx="54.2" cy="63" r="1.6" fill="#fff" />
        <circle cx="82.2" cy="63" r="1.6" fill="#fff" />
        <path d="M49.5 61.5 Q56 59.5 62.5 61.5" stroke="#f5822a" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M77.5 61.5 Q84 59.5 90.5 61.5" stroke="#f5822a" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M50 61.8 Q56 60 62 61.8" stroke="#2c1608" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        <path d="M78 61.8 Q84 60 90 61.8" stroke="#2c1608" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      </g>
    );
  }
  if (eyes === "wide") {
    return (
      <g className="cat-blink">
        <circle cx="56" cy="62" r="6.4" fill="#1e1614" />
        <circle cx="84" cy="62" r="6.4" fill="#1e1614" />
        <circle cx="53.6" cy="59.4" r="2.6" fill="#fff" />
        <circle cx="81.6" cy="59.4" r="2.6" fill="#fff" />
        <circle cx="58.4" cy="64.7" r="1.25" fill="#fff" opacity="0.8" />
        <circle cx="86.4" cy="64.7" r="1.25" fill="#fff" opacity="0.8" />
      </g>
    );
  }
  // sparkle
  return (
    <g className="cat-blink">
      <ellipse cx="56" cy="62.5" rx="5.5" ry="6" fill="#1e1614" />
      <ellipse cx="84" cy="62.5" rx="5.5" ry="6" fill="#1e1614" />
      <path d="M54 57.8 l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" fill="#fff" />
      <path d="M82 57.8 l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" fill="#fff" />
      <circle cx="58.2" cy="65.2" r="1.15" fill="#fff" opacity="0.8" />
      <circle cx="86.2" cy="65.2" r="1.15" fill="#fff" opacity="0.8" />
    </g>
  );
}

function CatMouth({ mouth }: { mouth: VibeMouth }) {
  if (mouth === "frown") {
    return <path d="M65 75 Q70 70.5 75 75" stroke="#2c1608" strokeWidth="2.1" strokeLinecap="round" fill="none" />;
  }
  if (mouth === "sing") {
    return (
      <g>
        <path d="M63.5 71.5 Q66.7 74.4 70 71.5 Q73.3 74.4 76.5 71.5" stroke="#2c1608" strokeWidth="2" strokeLinecap="round" fill="none" />
        <ellipse cx="70" cy="75.6" rx="3.7" ry="4" fill="#be123c" />
        <ellipse cx="70" cy="77.2" rx="2.3" ry="1.5" fill="#fda4af" />
      </g>
    );
  }
  if (mouth === "smirk") {
    return <path d="M64 73 Q70 75.2 76.5 70.6" stroke="#2c1608" strokeWidth="2.1" strokeLinecap="round" fill="none" />;
  }
  if (mouth === "ooh") {
    return (
      <g>
        <ellipse cx="70" cy="74.4" rx="2.8" ry="3.4" fill="#2c1608" />
        <ellipse cx="70" cy="75.7" rx="1.6" ry="1" fill="#fb7185" opacity="0.7" />
      </g>
    );
  }
  if (mouth === "sleep") {
    return <circle cx="70" cy="73.4" r="1.7" fill="#2c1608" opacity="0.72" />;
  }
  return <path d="M63.2 71.5 Q66.6 75.4 70 72 Q73.4 75.4 76.8 71.5" stroke="#2c1608" strokeWidth="2.1" strokeLinecap="round" fill="none" />;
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
        flashTimerRef.current = setTimeout(() => setBubbleFlash(false), 5500);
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
        <span className="vibe-dot" />
        <span className="vibe-label-text">
          {isPlaying ? vibe.label : current ? "Paused" : "Ready"}
        </span>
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

        {/* Groq-chosen floating emojis kept clear of the cat's face */}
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
          title={bubblePinned ? "Hide vibe note" : "Pin vibe note"}
          onClick={() => {
            setBubblePinned((p) => !p);
            setBubbleFlash(false);
          }}
        >
          <svg
            className="vibe-cat-svg"
            viewBox="0 0 140 132"
            width="104"
            height="98"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <linearGradient id="catFurHead" x1="40" y1="22" x2="100" y2="92" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#ffcf8c" />
                <stop offset="38%" stopColor="#ff9a3c" />
                <stop offset="82%" stopColor="#ea6a17" />
                <stop offset="100%" stopColor="#c2490c" />
              </linearGradient>
              <linearGradient id="catFurBody" x1="46" y1="74" x2="96" y2="118" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#ffa44e" />
                <stop offset="60%" stopColor="#ed721e" />
                <stop offset="100%" stopColor="#be460b" />
              </linearGradient>
              <linearGradient id="catBelly" x1="70" y1="79" x2="70" y2="117" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#fff9f0" />
                <stop offset="100%" stopColor="#fbd9b0" />
              </linearGradient>
              <linearGradient id="catEarInner" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fecdd3" />
                <stop offset="100%" stopColor="#fb7185" />
              </linearGradient>
              <linearGradient id="catBand" x1="36" y1="30" x2="104" y2="55" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#2c3340" />
                <stop offset="50%" stopColor="#141820" />
                <stop offset="100%" stopColor="#262c38" />
              </linearGradient>
              <radialGradient id="catAura" cx="50%" cy="56%" r="50%">
                <stop offset="0%" stopColor={moodColor} stopOpacity="0.38" />
                <stop offset="65%" stopColor={moodColor} stopOpacity="0.08" />
                <stop offset="100%" stopColor={moodColor} stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Ambient glow & floor shadow */}
            <ellipse className="cat-aura" cx="70" cy="76" rx="56" ry="44" fill="url(#catAura)" />
            <ellipse className="cat-shadow" cx="70" cy="117.5" rx="35" ry="6.5" fill="#000" opacity="0.58" />

            {/* Fluffy striped wagging tail */}
            <g className="cat-tail">
              <path
                d="M93 102 C117 103 128 83 120 66 C117 60 109 62 111 69 C116 82 107 92 92 93 Z"
                fill="url(#catFurBody)"
              />
              <path d="M113 84 l7 3" stroke="#9a3412" strokeWidth="2.5" strokeLinecap="round" opacity="0.45" />
              <path d="M116 76 l7 1" stroke="#9a3412" strokeWidth="2.4" strokeLinecap="round" opacity="0.45" />
              <circle cx="115.6" cy="65.8" r="5.3" fill="#fff5e6" />
            </g>

            {/* Cozy body with subtle rim & chest fluff */}
            <g className="cat-body">
              <path
                d="M41 106 C41 83 52 73 70 73 C88 73 99 83 99 106 C99 114.5 91.5 116.5 70 116.5 C48.5 116.5 41 114.5 41 106 Z"
                fill="url(#catFurBody)"
              />
              {/* Belly & chest tuft */}
              <ellipse cx="70" cy="102" rx="17" ry="13.5" fill="url(#catBelly)" />
              <path d="M63 89 L66.5 93 L70 88.5 L73.5 93 L77 89" fill="#fff9f0" />
              {/* Tabby side stripes */}
              <path d="M43 92.5 Q48.5 94 52 92.5" stroke="#9a3412" strokeWidth="2.4" strokeLinecap="round" opacity="0.42" />
              <path d="M42.5 99.5 Q48 101 51.5 99.5" stroke="#9a3412" strokeWidth="2.4" strokeLinecap="round" opacity="0.42" />
              <path d="M97 92.5 Q91.5 94 88 92.5" stroke="#9a3412" strokeWidth="2.4" strokeLinecap="round" opacity="0.42" />
              <path d="M97.5 99.5 Q92 101 88.5 99.5" stroke="#9a3412" strokeWidth="2.4" strokeLinecap="round" opacity="0.42" />
              {/* Neck shadow under chin */}
              <ellipse cx="70" cy="84" rx="18" ry="4" fill="#9a3412" opacity="0.22" />
            </g>

            {/* Cute tapping paws */}
            <g className="cat-paw-l">
              <ellipse cx="55" cy="113.5" rx="9" ry="5.6" fill="#fff5e6" />
              <ellipse cx="55" cy="112" rx="6" ry="2.2" fill="#fff" opacity="0.65" />
              <path d="M51.8 113.5 v2.8 M55 113.8 v2.8 M58.2 113.5 v2.8" stroke="#d99b66" strokeWidth="1.25" strokeLinecap="round" />
            </g>
            <g className="cat-paw-r">
              <ellipse cx="85" cy="113.5" rx="9" ry="5.6" fill="#fff5e6" />
              <ellipse cx="85" cy="112" rx="6" ry="2.2" fill="#fff" opacity="0.65" />
              <path d="M81.8 113.5 v2.8 M85 113.8 v2.8 M88.2 113.5 v2.8" stroke="#d99b66" strokeWidth="1.25" strokeLinecap="round" />
            </g>

            {/* Head group (grooves independently!) */}
            <g className="cat-head">
              {/* Left & right ears */}
              <g className="cat-ear-l">
                <path d="M41 53 L35.5 24.5 Q37 20 42 22.8 L59 36.5 Z" fill="url(#catFurHead)" />
                <path d="M44 47.5 L40.8 29.5 L53.5 38.5 Z" fill="url(#catEarInner)" />
              </g>
              <g className="cat-ear-r">
                <path d="M99 53 L104.5 24.5 Q103 20 98 22.8 L81 36.5 Z" fill="url(#catFurHead)" />
                <path d="M96 47.5 L99.2 29.5 L86.5 38.5 Z" fill="url(#catEarInner)" />
              </g>

              {/* Subtle cheek fluff tufts */}
              <path d="M39 62 L33.5 64 L39 67.5 L34.5 70.5 L42 72.5 Z" fill="#f5822a" />
              <path d="M101 62 L106.5 64 L101 67.5 L105.5 70.5 L98 72.5 Z" fill="#ea6a17" />

              {/* Head base + soft top rim light */}
              <ellipse cx="70" cy="61" rx="31.5" ry="26.5" fill="url(#catFurHead)" />
              <ellipse cx="70" cy="40.5" rx="16" ry="4.5" fill="#ffe5bd" opacity="0.28" />

              {/* Tabby forehead stripes */}
              <path d="M70 35.5 v9 M62.5 37.5 l2.2 6.8 M77.5 37.5 l-2.2 6.8" stroke="#9a3412" strokeWidth="2.9" strokeLinecap="round" opacity="0.52" />

              {/* Cream muzzle patch */}
              <ellipse cx="70" cy="72.2" rx="14" ry="9.8" fill="#fff8ee" />

              {/* Rosy blush cheeks */}
              <ellipse cx="48.5" cy="69.8" rx="6" ry="3.2" fill="#fb7185" opacity={activeBlush} />
              <ellipse cx="91.5" cy="69.8" rx="6" ry="3.2" fill="#fb7185" opacity={activeBlush} />

              {/* Fine whiskers */}
              <g stroke="#7c2d12" strokeWidth="1.25" strokeLinecap="round" opacity="0.45">
                <path d="M44 68.5 H31.5 M44 73 L32.5 76" />
                <path d="M96 68.5 H108.5 M96 73 L107.5 76" />
              </g>

              {/* Eyes */}
              <CatEyes eyes={activeEyes} />

              {/* Glossy pink nose */}
              <path d="M66.6 68.5 Q70 66.5 73.4 68.5 Q70 72.6 66.6 68.5 Z" fill="#fb7185" />
              <ellipse cx="69" cy="68.3" rx="1.2" ry="0.65" fill="#fff" opacity="0.7" />

              {/* Mouth */}
              <CatMouth mouth={activeMouth} />

              {/* Cushioned studio headphones with mood LEDs */}
              {showHeadphones && (
                <g className="cat-headphones">
                  <path d="M35.5 60 C35.5 31 104.5 31 104.5 60" stroke="url(#catBand)" strokeWidth="6" strokeLinecap="round" fill="none" />
                  <path d="M41.5 45 C54 34.5 86 34.5 98.5 45" stroke={moodColor} strokeWidth="2" strokeLinecap="round" fill="none" opacity="0.92" />
                  {/* Cushion inner rings */}
                  <rect x="35" y="51.5" width="4.5" height="18" rx="2.2" fill="#0b0d11" />
                  <rect x="100.5" y="51.5" width="4.5" height="18" rx="2.2" fill="#0b0d11" />
                  {/* Outer shells */}
                  <rect x="28" y="49.5" width="10" height="22" rx="5" fill="#171b23" stroke="#353d4d" strokeWidth="1" />
                  <rect x="30.5" y="54.5" width="3" height="12" rx="1.5" fill={moodColor} />
                  <rect x="102" y="49.5" width="10" height="22" rx="5" fill="#171b23" stroke="#353d4d" strokeWidth="1" />
                  <rect x="106.5" y="54.5" width="3" height="12" rx="1.5" fill={moodColor} />
                </g>
              )}
            </g>

            {/* Sleep zZz */}
            {activeGesture === "sleep" && (
              <g className="cat-fx-zzz" fill="#9ca3af" fontFamily="system-ui, sans-serif" fontWeight="700">
                <text className="cat-z z1" x="104" y="42" fontSize="11">z</text>
                <text className="cat-z z2" x="112" y="31" fontSize="13">z</text>
                <text className="cat-z z3" x="121" y="20" fontSize="10">z</text>
              </g>
            )}

            {/* Mini equalizer bars next to paw */}
            {isPlaying && (
              <g className="cat-eq" fill={moodColor}>
                <rect className="eq b1" x="12" y="102" width="3.5" height="13" rx="1.75" />
                <rect className="eq b2" x="17.8" y="95" width="3.5" height="20" rx="1.75" />
                <rect className="eq b3" x="23.6" y="105" width="3.5" height="10" rx="1.75" />
              </g>
            )}
          </svg>
        </button>
      </div>
    </div>
  );
}
