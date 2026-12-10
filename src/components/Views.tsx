"use client";

import React, { useEffect, useMemo, useState } from "react";
import { HOME_QUICK, useTarang } from "@/context/TarangContext";
import { api } from "@/lib/api";
import { AVOIDED_RECOMMENDATION_VARIANTS, fmtTime, loadStore, sameRecommendedSong, upgradeThumbnail } from "@/lib/store";
import { buildJournalOnRepeat, buildJournalTopArtists, splitArtistNames, taste } from "@/lib/taste";
import type { ShelfData, Track } from "@/lib/types";
import { CheckIcon, HeartIcon, ListIcon, MoreIcon, PlayIcon, TrashIcon } from "./Icons";
import { AuthorView } from "./AuthorView";
import { FeedbackView } from "./FeedbackView";
import { SupportView } from "./SupportView";

function ThumbImg({ src, className }: { src: string; className?: string }) {
  const [imgSrc, setImgSrc] = useState(() => upgradeThumbnail(src));
  useEffect(() => {
    setImgSrc(upgradeThumbnail(src));
  }, [src]);

  return (
    <img
      className={className}
      src={imgSrc}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => {
        if (imgSrc.includes("/maxresdefault.jpg")) {
          setImgSrc(imgSrc.replace("/maxresdefault.jpg", "/hqdefault.jpg"));
        }
      }}
    />
  );
}

function Shelf({
  tracks,
  listKey,
  onPlayTrack,
}: {
  tracks: Track[];
  listKey: string;
  onPlayTrack?: (index: number) => void;
}) {
  const { current, playFromList } = useTarang();

  return (
    <div className="shelf" data-list={listKey}>
      {tracks.map((track, i) => (
        <div
          key={`${listKey}-${track.id}-${i}`}
          className={`card${current?.id === track.id ? " playing" : ""}`}
          tabIndex={0}
          role="button"
          aria-label={`Play ${track.title}`}
          onClick={() => (onPlayTrack ? onPlayTrack(i) : playFromList(tracks, i, listKey))}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              if (onPlayTrack) onPlayTrack(i);
              else playFromList(tracks, i, listKey);
            }
          }}
        >
          <div className="cover-wrap">
            <ThumbImg src={track.thumbnail} />
            <span className="play-fab">
              <PlayIcon />
            </span>
          </div>
          <p className="c-title">{track.title}</p>
          <p className="c-sub">{track.artist}</p>
        </div>
      ))}
    </div>
  );
}

function SearchSimilarDrawer({ track }: { track: Track }) {
  const { toast } = useTarang();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [similar, setSimilar] = useState<Track[]>([]);

  const toggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const opening = !open;
    setOpen(opening);
    if (!opening || loaded || loading) return;

    setLoading(true);
    try {
      const data = await api<{ tracks?: Track[] }>(`/api/related?id=${encodeURIComponent(track.id)}&limit=18`);
      const ranked = taste.rank(data.tracks || [], { seed: track, excludeIds: [track.id], limit: 8 });
      setSimilar(ranked);
      setLoaded(true);
    } catch (err: any) {
      setOpen(false);
      toast(err?.message || "Couldn't load similar tracks.", "err");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="similar-recommendation">
      <button className="similar-toggle" type="button" aria-expanded={open} onClick={(e) => void toggle(e)}>
        {loading ? "Finding similar tracks…" : open ? "Hide similar" : "More like this"}
      </button>
      {open && (
        <div className="similar-content">
          {loading ? (
            <p className="similar-empty">Finding tracks from this song’s radio…</p>
          ) : similar.length ? (
            <Shelf tracks={similar} listKey={`search-similar-${track.id}`} />
          ) : (
            <p className="similar-empty">No similar tracks found for this song.</p>
          )}
        </div>
      )}
    </div>
  );
}

function TrackRows({
  tracks,
  listKey,
  showIndex = true,
  showViews = true,
  showSimilar = false,
  showPlayedAt = false,
  showPlayCount = false,
  showDelete = false,
  playlistId = null,
}: {
  tracks: Track[];
  listKey: string;
  showIndex?: boolean;
  showViews?: boolean;
  showSimilar?: boolean;
  showPlayedAt?: boolean;
  showPlayCount?: boolean;
  showDelete?: boolean;
  playlistId?: string | null;
}) {
  const { store, current, playFromList, openTrackMenu, removeDownload } = useTarang();

  return (
    <div className="track-list" data-list={listKey}>
      {tracks.map((track, i) => {
        const isPlayingThis = current?.id === track.id;
        const isDl = Boolean(store.downloads[track.id]);
        const row = (
          <div
            key={`${listKey}-${track.id}-${i}`}
            className={`trow${isPlayingThis ? " playing" : ""}`}
            tabIndex={0}
            role="button"
            onClick={() => playFromList(tracks, i, listKey)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                playFromList(tracks, i, listKey);
              }
            }}
          >
            <span className="idx">
              {showIndex && <span className="idx-num">{i + 1}</span>}
              <span className="idx-play">
                <PlayIcon />
              </span>
            </span>
            <ThumbImg className="thumb" src={track.thumbnail} />
            <div className="t-main">
              <div className="t-title">
                {track.title}
                {isDl && (
                  <span className="t-offline" title="Downloaded">
                    <CheckIcon />
                  </span>
                )}
              </div>
              <div className="t-artist">
                {track.artist}
                {showPlayCount && typeof track.playCount === "number" && track.playCount > 1 && (
                  <span className="journal-time"> · {track.playCount} plays</span>
                )}
                {showPlayedAt && track.playedAt && (
                  <span className="journal-time"> · {new Date(track.playedAt).toLocaleString()}</span>
                )}
              </div>
            </div>
            <div className="t-views">{showViews ? track.views || "" : ""}</div>
            <div className="t-dur">{fmtTime(track.duration)}</div>
            {showDelete && (
              <button
                className="icon-btn sm t-del"
                title="Delete download"
                aria-label="Delete download"
                onClick={(e) => {
                  e.stopPropagation();
                  void removeDownload(track);
                }}
              >
                <TrashIcon />
              </button>
            )}
            <button
              className="icon-btn sm t-more"
              aria-label="More options"
              onClick={(e) => {
                e.stopPropagation();
                openTrackMenu(track, e.currentTarget.getBoundingClientRect(), playlistId);
              }}
            >
              <MoreIcon />
            </button>
          </div>
        );

        if (showSimilar) {
          return (
            <div key={`${listKey}-res-${track.id}-${i}`} className="track-result">
              {row}
              <SearchSimilarDrawer track={track} />
            </div>
          );
        }
        return row;
      })}
    </div>
  );
}

function SkeletonCards({ count = 6 }: { count?: number }) {
  return (
    <div className="shelf">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="card sk-card">
          <div className="cover-wrap skeleton" />
          <div className="sk-line skeleton" style={{ width: "76%" }} />
          <div className="sk-line skeleton" style={{ width: "44%", height: 9 }} />
        </div>
      ))}
    </div>
  );
}

function SkeletonRows({ count = 8 }: { count?: number }) {
  return (
    <div className="track-list">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="trow">
          <span />
          <div className="thumb skeleton" style={{ border: 0 }} />
          <div>
            <div className="sk-line skeleton" style={{ width: "46%" }} />
            <div className="sk-line skeleton" style={{ width: "26%", height: 9 }} />
          </div>
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}

function CoverMosaic({ tracks }: { tracks: Track[] }) {
  const tiles = tracks.slice(0, 4);
  if (!tiles.length) {
    return (
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#8b9099" }}>
        <ListIcon />
      </div>
    );
  }
  if (tiles.length < 4) {
    return <ThumbImg src={tiles[0].thumbnail} />;
  }
  return (
    <div className="collage-2x2" aria-hidden="true">
      {tiles.map((t, i) => (
        <ThumbImg key={`${t.id}-${i}`} src={t.thumbnail} />
      ))}
    </div>
  );
}

type SponsorEntry = {
  id: string;
  name: string;
  amountInr?: number;
  note?: string;
  createdAt?: string;
};

const SPONSOR_TONES = [
  "linear-gradient(135deg,#6366f1,#4338ca)",
  "linear-gradient(135deg,#ec4899,#be185d)",
  "linear-gradient(135deg,#10b981,#047857)",
  "linear-gradient(135deg,#f59e0b,#b45309)",
  "linear-gradient(135deg,#06b6d4,#0e7490)",
  "linear-gradient(135deg,#8b5cf6,#6d28d9)",
];

function sponsorInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "S";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
}

function sponsorTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return SPONSOR_TONES[Math.abs(hash) % SPONSOR_TONES.length];
}

function HomeView() {
  const { store, runSearch, registerList, setView, savePlaylistFromTracks } = useTarang();
  const [shelves, setShelves] = useState<ShelfData[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sponsors, setSponsors] = useState<SponsorEntry[]>([]);
  const [sponsorCount, setSponsorCount] = useState(0);
  const [sponsorsExpanded, setSponsorsExpanded] = useState(false);
  const [isWarm, setIsWarm] = useState(false);

  const onRepeatTracks = useMemo(
    () => buildJournalOnRepeat(store.journal, store.liked, 20),
    [store.journal, store.liked],
  );

  useEffect(() => {
    let active = true;
    void api<{ sponsors: SponsorEntry[]; totalCount: number }>("/api/support/sponsors")
      .then((res) => {
        if (!active) return;
        setSponsors(res.sponsors || []);
        setSponsorCount(res.totalCount || res.sponsors?.length || 0);
      })
      .catch(() => {
        /* ignore optional sponsor wall error */
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const profile = taste.profile();
    const persisted = loadStore();
    const journalSnap = persisted.journal;
    const likedSnap = persisted.liked;
    const warm = profile.plays >= 3 || profile.likes >= 1 || journalSnap.length >= 3;
    setIsWarm(warm);

    const loadHome = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        if (warm) {
          const nowMs = Date.now();
          const recent48h = journalSnap.filter((t) => t.playedAt && nowMs - t.playedAt < 48 * 3600 * 1000);
          const activeJournal = recent48h.length >= 3 ? recent48h : journalSnap.slice(0, 20);
          const topArtists = buildJournalTopArtists(activeJournal, recent48h.length >= 3 ? {} : likedSnap, 3);
          const seeds = topArtists.length ? topArtists.map((a) => a.name) : taste.seedsFor(3);
          const last = taste.lastPlayed() || journalSnap[0] || null;
          const repeatPool = buildJournalOnRepeat(activeJournal, recent48h.length >= 3 ? {} : likedSnap, 5);
          const repeatAnchor = repeatPool.find((t) => t.id !== last?.id) || journalSnap.find((t) => t.id !== last?.id) || null;
          const results = await Promise.all([
            last
              ? api<{ tracks: Track[] }>(`/api/related?id=${encodeURIComponent(last.id)}&limit=26`).catch(() => ({ tracks: [] }))
              : Promise.resolve({ tracks: [] as Track[] }),
            repeatAnchor
              ? api<{ tracks: Track[] }>(`/api/related?id=${encodeURIComponent(repeatAnchor.id)}&limit=20`).catch(() => ({ tracks: [] }))
              : Promise.resolve({ tracks: [] as Track[] }),
            ...seeds.map((name) =>
              api<{ tracks: Track[] }>(`/api/search?q=${encodeURIComponent(`${name} songs`)}&limit=14`).catch(() => ({
                tracks: [] as Track[],
              })),
            ),
            api<{ country?: string; countryName?: string; shelves: { key: string; title: string; query: string; tracks: Track[] }[] }>("/api/home?limit=7").catch(() => ({
              country: "IN",
              countryName: "India",
              shelves: [],
            })),
          ]);
          if (cancelled) return;

          const related = results[0].tracks || [];
          const repeatRelated = results[1].tracks || [];
          const artistPools = results.slice(2, 2 + seeds.length).map((r: any) => (r.tracks as Track[]) || []);
          const homeRes = results[2 + seeds.length] as any;
          const curated = homeRes?.shelves || [];
          const homeCountry = typeof homeRes?.country === "string" && homeRes.country ? homeRes.country : "IN";
          const homeCountryName = typeof homeRes?.countryName === "string" && homeRes.countryName ? homeRes.countryName : "your region";

          const trendingShelf = curated.find((s: any) => s.key === "trending");
          const latestHindiShelf = curated.find((s: any) => s.key === "latest-hindi" || s.key === "pop");
          const freshPool = [...(trendingShelf?.tracks || []), ...(latestHindiShelf?.tracks || [])];

          const rawPool = [...related, ...repeatRelated, ...freshPool, ...artistPools.flat()];
          const seenPool = new Set<string>();
          const seenTitles = new Set<string>();
          const normT = (s: string) =>
            s
              .toLowerCase()
              .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
              .replace(/[^a-z0-9\s]/g, " ")
              .replace(/\s+/g, " ")
              .trim();
          const cleanPool = rawPool.filter((t) => {
            const tn = normT(t?.title || "");
            if (
              !t?.id ||
              seenPool.has(t.id) ||
              (tn && seenTitles.has(tn)) ||
              AVOIDED_RECOMMENDATION_VARIANTS.test(t.title || "")
            ) {
              return false;
            }
            seenPool.add(t.id);
            if (tn) seenTitles.add(tn);
            return true;
          });
          const recentIds = journalSnap.slice(0, 14).map((t) => t.id);
          const rankedForYou = taste.rank(cleanPool, { excludeIds: recentIds, seed: last as Track | null, limit: 32 });
          // Interleave by primary artist so no artist dominates #1 and #2 back-to-back
          const forYou: Track[] = [];
          const fyPool = [...rankedForYou];
          const artistSeen = new Map<string, number>();
          let prevArtist = "";
          while (fyPool.length > 0 && forYou.length < 18) {
            let idx = fyPool.findIndex((t) => {
              const a = (t.artist || "").split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim().toLowerCase();
              return a !== prevArtist && (artistSeen.get(a) || 0) < 2;
            });
            if (idx === -1) {
              idx = fyPool.findIndex((t) => {
                const a = (t.artist || "").split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim().toLowerCase();
                return a !== prevArtist;
              });
            }
            if (idx === -1) idx = 0;
            const [picked] = fyPool.splice(idx, 1);
            forYou.push(picked);
            const a = (picked.artist || "").split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim().toLowerCase();
            if (a) {
              prevArtist = a;
              artistSeen.set(a, (artistSeen.get(a) || 0) + 1);
            }
          }
          const becauseRaw = related.filter(
            (t) =>
              t?.id &&
              (!last || !sameRecommendedSong(t, last as Track)) &&
              !AVOIDED_RECOMMENDATION_VARIANTS.test(t.title || ""),
          );
          const because = last ? taste.rank(becauseRaw, { seed: last as Track, excludeIds: [last.id], limit: 14 }) : [];

          const nextShelves: ShelfData[] = [];
          const pushTrending = () => {
            if (trendingShelf?.tracks?.length) {
              nextShelves.push({
                key: `home-${trendingShelf.key}`,
                title: "🔥 " + trendingShelf.title,
                subtitle: `What ${homeCountryName} is streaming right now`,
                tracks: registerList(`home-${trendingShelf.key}`, trendingShelf.tracks),
                query: trendingShelf.query,
              });
            }
          };
          const pushForYou = () => {
            if (forYou.length) {
              nextShelves.push({
                key: "for-you",
                title: "Made for you",
                subtitle: `${profile.plays} plays · fresh mix tuned to your vibe`,
                tracks: registerList("for-you", forYou),
                query: null,
              });
            }
          };

          // For international regions, feature local country charts at the very top above personal history
          if (homeCountry !== "IN") {
            pushTrending();
            pushForYou();
          } else {
            pushForYou();
            pushTrending();
          }
          if (because.length && last) {
            nextShelves.push({
              key: "because",
              title: `Because you played “${last.title.length > 44 ? `${last.title.slice(0, 44)}…` : last.title}”`,
              subtitle: "Same watch-next graph, ranked by your taste",
              tracks: registerList("because", because),
              query: null,
            });
          }
          artistPools.forEach((tracks: Track[], i: number) => {
            if (!tracks.length || !seeds[i]) return;
            const ranked = taste.rank(tracks, { limit: 14 });
            if (ranked.length < 3) return;
            nextShelves.push({
              key: `artist-${i}`,
              title: `More from ${seeds[i]}`,
              subtitle: "Artist catalogue · taste-ranked",
              tracks: registerList(`artist-${i}`, ranked),
              query: seeds[i],
            });
          });
          const seen = new Set([...forYou, ...because, ...(trendingShelf?.tracks || [])].map((t) => t.id));
          curated
            .filter((s: any) => s.key !== "trending")
            .forEach((shelf: any) => {
              const fresh = (shelf.tracks || []).filter((t: Track) => !seen.has(t.id));
              if (fresh.length < 3) return;
              nextShelves.push({
                key: `home-${shelf.key}`,
                title: shelf.title,
                subtitle: "Trending · curated",
                tracks: registerList(`home-${shelf.key}`, fresh),
                query: shelf.query,
              });
            });

          setShelves(nextShelves);
          setLoading(false);
        } else {
          const data = await api<{ countryName?: string; shelves: { key: string; title: string; query: string; tracks: Track[] }[] }>(
            "/api/home?limit=4",
          );
          if (cancelled) return;
          const initial = (data.shelves || [])
            .filter((s) => s.tracks.length)
            .map((s) => ({
              key: `home-${s.key}`,
              title: s.title,
              subtitle: `${s.tracks.length} tracks · instant stream`,
              tracks: registerList(`home-${s.key}`, s.tracks),
              query: s.query,
            }));
          setShelves(initial);
          setLoading(false);

          try {
            const more = await api<{ shelves: { key: string; title: string; query: string; tracks: Track[] }[] }>(
              `/api/home?offset=${data.shelves.length}&limit=6`,
            );
            if (cancelled) return;
            const extra = (more.shelves || [])
              .filter((s) => s.tracks.length)
              .map((s) => ({
                key: `home-${s.key}`,
                title: s.title,
                subtitle: `${s.tracks.length} tracks · instant stream`,
                tracks: registerList(`home-${s.key}`, s.tracks),
                query: s.query,
              }));
            if (extra.length) setShelves((prev) => [...prev, ...extra]);
          } catch {
            /* ignore secondary shelves */
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err?.message || "Couldn't load the shelves");
          setLoading(false);
        }
      }
    };

    void loadHome();
    return () => {
      cancelled = true;
    };
  }, [registerList]);

  const visibleSponsors = sponsors.slice(0, 5);
  const extraSponsorCount = Math.max(0, sponsorCount - visibleSponsors.length);
  const sponsorsSummary = sponsors
    .slice(0, 4)
    .map((sp) => sp.name.trim())
    .filter(Boolean)
    .join(", ");

  const sponsorsBlock = (
    <section className="section sponsors-section" aria-label="Tarang Sponsors">
      <div className="sponsors-wall">
        <div className="sponsors-top-row">
          <div className="sponsors-inline">
            <span className="sponsors-eyebrow">
              {sponsors.length > 0 ? `★ Sponsors (${sponsorCount})` : "★ Sponsors"}
            </span>
            {sponsors.length > 0 ? (
              <button
                type="button"
                className="sponsor-stack-trigger"
                onClick={() => setSponsorsExpanded((prev) => !prev)}
                aria-expanded={sponsorsExpanded}
                title="View all sponsors"
              >
                <span className="sponsor-stack" aria-label="Supporters">
                  {visibleSponsors.map((sp, i) => (
                    <span
                      key={sp.id}
                      className="sponsor-stack-circle"
                      data-name={sp.note ? `${sp.name} — ${sp.note}` : sp.name}
                      style={{ background: sponsorTone(sp.name), zIndex: visibleSponsors.length - i + 1 }}
                    >
                      {sponsorInitials(sp.name)}
                    </span>
                  ))}
                  {extraSponsorCount > 0 && (
                    <span
                      className="sponsor-stack-circle sponsor-stack-more"
                      data-name={`+${extraSponsorCount} more supporters`}
                      style={{ zIndex: 1 }}
                    >
                      +{extraSponsorCount}
                    </span>
                  )}
                </span>
                {sponsorsSummary && (
                  <span className="sponsors-names-preview">
                    {sponsorsSummary}
                    {sponsorCount > 4 ? ` +${sponsorCount - 4}` : ""}
                  </span>
                )}
              </button>
            ) : (
              <span className="sponsors-empty-copy">
                Support hosting to keep Tarang ad-free &amp; feature your name here.
              </span>
            )}
          </div>
          <button className="sponsor-cta-btn" type="button" onClick={() => setView("support")}>
            <HeartIcon filled />
            <span>Support Server</span>
          </button>
        </div>

        {sponsorsExpanded && sponsors.length > 0 && (
          <div className="sponsors-pills sponsors-expanded-list">
            {sponsors.map((sp) => (
              <span
                key={sp.id}
                className="sponsor-chip"
                title={sp.note ? `${sp.name}: "${sp.note}"` : sp.name}
              >
                <span
                  className="sponsor-avatar"
                  aria-hidden="true"
                  style={{ background: sponsorTone(sp.name), borderColor: "transparent", color: "#fff" }}
                >
                  {sponsorInitials(sp.name)}
                </span>
                <strong>{sp.name}</strong>
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );

  return (
    <>
      {loading ? (
        <div id="shelves">
          {[0, 1, 2].map((i) => (
            <div key={i} className="section">
              <div className="sk-line skeleton" style={{ width: 180, height: 14 }} />
              <SkeletonCards />
            </div>
          ))}
        </div>
      ) : errorMsg ? (
        <>
          <EmptyState title="Couldn't load the shelves" text={errorMsg} />
          {sponsorsBlock}
        </>
      ) : !shelves.length ? (
        <>
          <EmptyState title="Nothing to recommend yet" text="Play a few more tracks and this page will fill in." />
          {sponsorsBlock}
        </>
      ) : (
        <div id="shelves">
          {!isWarm && (
            <section className="section">
              <div className="taste-hint">
                <span className="dot" />
                <div>
                  <b>Recommendations are off until they&apos;re earned.</b>
                  <p>
                    Play three tracks and this page rebuilds around your artists, languages and finish rate. The model runs in
                    this browser — no account, no upload.
                  </p>
                </div>
              </div>
            </section>
          )}
          {shelves.map((shelf, idx) => (
            <div key={shelf.key}>
              <section className="section">
                <div className="section-head">
                  <div>
                    <h2>{shelf.title}</h2>
                    <p>{shelf.subtitle}</p>
                  </div>
                  {shelf.query && (
                    <button className="more" onClick={() => void runSearch(shelf.query!)}>
                      See all
                    </button>
                  )}
                </div>
                <Shelf tracks={shelf.tracks} listKey={shelf.key} />
              </section>
              {idx === 0 && sponsorsBlock}
              {idx === 0 && onRepeatTracks.length >= 3 && (
                <section className="section">
                  <div className="section-head">
                    <div>
                      <h2>On Repeat · Auto Mix</h2>
                      <p>Songs you play most from your journal · auto-updated</p>
                    </div>
                    <div className="pl-actions">
                      <button
                        className="more"
                        type="button"
                        onClick={() => savePlaylistFromTracks("On Repeat · Most Played", onRepeatTracks)}
                      >
                        Save playlist
                      </button>
                      <button className="more" type="button" onClick={() => setView("on-repeat")}>
                        See all
                      </button>
                    </div>
                  </div>
                  <Shelf tracks={registerList("on-repeat-home", onRepeatTracks)} listKey="on-repeat-home" />
                </section>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function SearchView() {
  const { searchQuery, searchResults, searchLoading, searchError, runSearch, playFromList, store } = useTarang();

  const matchedArtists = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of searchResults) {
      for (const name of splitArtistNames(t.artist || "")) {
        const clean = name.trim();
        if (clean.length >= 2) {
          counts.set(clean, (counts.get(clean) || 0) + 1);
        }
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name]) => name);
  }, [searchResults]);

  if (!searchQuery && !searchResults.length && !searchLoading) {
    return (
      <div className="greeting">
        <span className="eyebrow">Search</span>
        <h1>
          Find <span className="serif">anything.</span>
        </h1>
        <p>Search songs, soundtracks, covers and more.</p>
        <div className="chips">
          {HOME_QUICK.map((q) => (
            <button key={q} onClick={() => void runSearch(q)}>
              {q}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="greeting" style={{ paddingBottom: 6 }}>
        <span className="eyebrow">Search</span>
        <h1 style={{ fontSize: 26 }}>“{searchQuery}”</h1>
        <p>
          {searchLoading
            ? "Resolving tracks…"
            : `${searchResults.length} results · instant audio stream`}
        </p>
      </div>
      {searchLoading ? (
        <SkeletonRows count={9} />
      ) : searchError ? (
        <EmptyState title="Search failed" text={searchError} />
      ) : !searchResults.length ? (
        <EmptyState title="No matches" text="Try a song title, an artist, or a film name." />
      ) : (
        <>
          {matchedArtists.length > 0 && (
            <div className="chips" style={{ marginTop: 14, marginBottom: 4 }}>
              {matchedArtists.map((artist) => (
                <button key={artist} onClick={() => void runSearch(artist)}>
                  All by {artist}
                </button>
              ))}
            </div>
          )}
          <div className="section-head" style={{ marginTop: 20 }}>
            <h2>Songs</h2>
            <button
              className="more"
              onClick={() => {
                const list = store.shuffle ? [...searchResults].sort(() => Math.random() - 0.5) : searchResults;
                playFromList(list, 0, "results");
              }}
            >
              Start radio
            </button>
          </div>
          <TrackRows tracks={searchResults} listKey="results" showSimilar />
        </>
      )}
    </>
  );
}

function LibraryView() {
  const { store, playFromList, setView, openNewPlaylistModal, savePlaylistFromTracks, resetTaste, runSearch } = useTarang();
  const liked = Object.values(store.liked).filter(Boolean);
  const downloads = Object.values(store.downloads).filter(Boolean);
  const playlists = store.playlists;
  const journal = store.journal.slice(0, 200);
  const onRepeatTracks = useMemo(() => buildJournalOnRepeat(store.journal, store.liked, 25), [store.journal, store.liked]);
  const topRepeated = useMemo(() => onRepeatTracks.filter((t) => t.playCount >= 2).slice(0, 6), [onRepeatTracks]);

  const profile = taste.profile();
  const stats = taste.stats();
  const artists = buildJournalTopArtists(store.journal, store.liked, 6);
  const scripts = [...profile.scripts.entries()]
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name]) => name);

  return (
    <>
      <div className="greeting">
        <span className="eyebrow">Your library</span>
        <h1>
          Kept <span className="serif">on this device.</span>
        </h1>
        <p>No account, no sync calls. Everything here lives in your browser&apos;s local storage and offline cache.</p>
      </div>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Downloaded songs</h2>
            <p>
              {downloads.length} {downloads.length === 1 ? "track" : "tracks"} · Available offline
            </p>
          </div>
          {downloads.length > 0 && (
            <button className="more" onClick={() => playFromList(downloads, 0, "downloads")}>
              Play downloaded
            </button>
          )}
        </div>
        {downloads.length ? (
          <TrackRows tracks={downloads} listKey="downloads" showViews={false} showDelete />
        ) : (
          <EmptyState
            title="No downloaded songs yet"
            text="Tap the download icon in the player or any track menu to listen offline."
          />
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Liked songs</h2>
            <p>
              {liked.length} {liked.length === 1 ? "track" : "tracks"}
            </p>
          </div>
          {liked.length > 0 && (
            <button className="more" onClick={() => playFromList(liked, 0, "liked")}>
              Play liked
            </button>
          )}
        </div>
        {liked.length ? (
          <TrackRows tracks={liked} listKey="liked" />
        ) : (
          <EmptyState title="No liked songs yet" text="Tap the heart in the player bar while something is playing." />
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Your taste</h2>
            <p>On-device model · {stats.events} signals · never uploaded</p>
          </div>
          <button className="more" id="resetTaste" onClick={resetTaste}>
            Reset
          </button>
        </div>
        <div className="taste-card">
          <div className="taste-stats">
            <div>
              <b>{profile.plays}</b>
              <span>plays</span>
            </div>
            <div>
              <b>{profile.completions}</b>
              <span>finishes</span>
            </div>
            <div>
              <b>{profile.skips}</b>
              <span>skips</span>
            </div>
            <div>
              <b>{profile.likes}</b>
              <span>likes</span>
            </div>
          </div>
          <div className="taste-body">
            <div className="taste-block">
              <span className="taste-label">Top artists</span>
              <div className="taste-tags">
                {artists.length ? (
                  artists.map((a) => (
                    <button key={a.name} className="tag" onClick={() => void runSearch(a.name)}>
                      {a.name}
                    </button>
                  ))
                ) : (
                  <span className="taste-empty">Nothing yet — play a few tracks.</span>
                )}
              </div>
            </div>
            <div className="taste-block">
              <span className="taste-label">Languages in your history</span>
              <div className="taste-tags">
                {scripts.length ? (
                  scripts.map((name) => (
                    <span key={name} className="tag ghost">
                      {name}
                    </span>
                  ))
                ) : (
                  <span className="taste-empty">—</span>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Playlists</h2>
            <p>
              {playlists.length + (onRepeatTracks.length ? 1 : 0)}{" "}
              {playlists.length + (onRepeatTracks.length ? 1 : 0) === 1 ? "playlist" : "playlists"}
            </p>
          </div>
          <button className="more" id="inlineNewPlaylist" onClick={() => openNewPlaylistModal(null)}>
            New playlist
          </button>
        </div>
        {playlists.length || onRepeatTracks.length ? (
          <div className="shelf" style={{ gridAutoColumns: 190 }}>
            {onRepeatTracks.length > 0 && (
              <div
                className="card"
                tabIndex={0}
                role="button"
                onClick={() => setView("on-repeat")}
              >
                <div className="cover-wrap" style={{ background: "linear-gradient(145deg,#252d14,#12151a)" }}>
                  <CoverMosaic tracks={onRepeatTracks} />
                  <span className="pl-auto-badge">AUTO</span>
                </div>
                <p className="c-title">On Repeat</p>
                <p className="c-sub">
                  {onRepeatTracks.length} most-played {onRepeatTracks.length === 1 ? "song" : "songs"}
                </p>
              </div>
            )}
            {playlists.map((pl) => (
              <div
                key={pl.id}
                className="card"
                tabIndex={0}
                role="button"
                onClick={() => setView("playlist", { id: pl.id })}
              >
                <div className="cover-wrap" style={{ background: "linear-gradient(150deg,#232830,#12151a)" }}>
                  <CoverMosaic tracks={pl.tracks} />
                </div>
                <p className="c-title">{pl.name}</p>
                <p className="c-sub">
                  {pl.tracks.length} {pl.tracks.length === 1 ? "track" : "tracks"}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="No playlists yet" text="Create one here, or from any track's menu." />
        )}
      </section>

      <section className="section" id="journalSection">
        <div className="section-head">
          <div>
            <h2>Listening journal</h2>
            <p>{journal.length} individual plays · saved on this device</p>
          </div>
          {onRepeatTracks.length > 0 && (
            <div className="pl-actions">
              <button
                className="more"
                type="button"
                onClick={() => playFromList(onRepeatTracks, 0, "on-repeat-journal")}
              >
                Play top songs
              </button>
              <button
                className="more"
                type="button"
                onClick={() => savePlaylistFromTracks("On Repeat · Most Played", onRepeatTracks)}
              >
                Save as playlist
              </button>
            </div>
          )}
        </div>
        {topRepeated.length > 0 && (
          <div className="journal-top-strip">
            <span className="taste-label" style={{ marginRight: 4 }}>Most played</span>
            {topRepeated.map((t) => (
              <button
                key={`top-${t.id}`}
                type="button"
                className="journal-top-chip"
                onClick={() =>
                  playFromList(
                    onRepeatTracks,
                    Math.max(0, onRepeatTracks.findIndex((x) => x.id === t.id)),
                    "on-repeat-journal",
                  )
                }
              >
                <span>{t.title}</span>
                <b>{t.playCount}×</b>
              </button>
            ))}
          </div>
        )}
        {journal.length ? (
          <TrackRows tracks={journal} listKey="journal" showViews={false} showPlayedAt />
        ) : (
          <EmptyState title="Your journal is empty" text="Each song you play will be recorded here." />
        )}
      </section>
    </>
  );
}

function LikedView() {
  const { store } = useTarang();
  const liked = Object.values(store.liked).filter(Boolean);
  return (
    <>
      <div className="greeting">
        <span className="eyebrow">Playlist</span>
        <h1>
          Liked <span className="serif">songs.</span>
        </h1>
        <p>{liked.length} tracks</p>
      </div>
      {liked.length ? (
        <TrackRows tracks={liked} listKey="liked" showViews={false} />
      ) : (
        <EmptyState title="No liked songs yet" text="Tap the heart in the player bar." />
      )}
    </>
  );
}

function PlaylistView({ id }: { id?: string }) {
  const { store, playFromList, deletePlaylist, setView } = useTarang();
  const playlist = store.playlists.find((pl) => pl.id === id);

  useEffect(() => {
    if (!playlist) setView("library");
  }, [playlist, setView]);

  if (!playlist) return null;
  const key = `playlist-${playlist.id}`;

  return (
    <>
      <div className="greeting" style={{ display: "flex", gap: 22, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div
          style={{
            width: 150,
            height: 150,
            borderRadius: 16,
            background: "linear-gradient(150deg,#2a3038,#12151a)",
            border: "1px solid var(--line)",
            display: "grid",
            placeItems: "center",
            color: "#8b9099",
          }}
        >
          <ListIcon />
        </div>
        <div>
          <span className="eyebrow">Playlist</span>
          <h1 style={{ marginTop: 6 }}>{playlist.name}</h1>
          <p>
            {playlist.tracks.length} {playlist.tracks.length === 1 ? "track" : "tracks"}
          </p>
        </div>
      </div>

      <div className="section-head" style={{ marginTop: 26 }}>
        <div className="pl-actions">
          <button
            className="more"
            onClick={() => {
              if (!playlist.tracks.length) return;
              const list = store.shuffle ? [...playlist.tracks].sort(() => Math.random() - 0.5) : playlist.tracks;
              playFromList(list, 0, key);
            }}
          >
            Play all
          </button>
          <button className="more" onClick={() => deletePlaylist(playlist.id)}>
            Delete playlist
          </button>
        </div>
      </div>

      {playlist.tracks.length ? (
        <TrackRows tracks={playlist.tracks} listKey={key} showViews={false} playlistId={playlist.id} />
      ) : (
        <EmptyState title="Empty playlist" text="Use a track's menu and choose “Add to playlist”." />
      )}
    </>
  );
}

function DownloadsView() {
  const { store, playFromList } = useTarang();
  const tracks = Object.values(store.downloads)
    .filter(Boolean)
    .sort((a, b) => (b.downloadedAt || 0) - (a.downloadedAt || 0));

  const totalBytes = tracks.reduce((sum, t) => sum + (t.sizeBytes || 0), 0);
  const sizeMB = totalBytes ? ` · ${(totalBytes / (1024 * 1024)).toFixed(1)} MB` : "";

  return (
    <>
      <div className="greeting">
        <span className="eyebrow">Offline Storage</span>
        <h1>
          Downloaded <span className="serif">music.</span>
        </h1>
        <p>
          {tracks.length} {tracks.length === 1 ? "song" : "songs"}
          {sizeMB} · saved in your browser cache for offline playback
        </p>
      </div>

      {tracks.length ? (
        <>
          <div className="section-head" style={{ marginTop: 24 }}>
            <div className="pl-actions">
              <button
                className="more"
                onClick={() => {
                  const list = store.shuffle ? [...tracks].sort(() => Math.random() - 0.5) : tracks;
                  playFromList(list, 0, "downloads");
                }}
              >
                Play downloaded
              </button>
            </div>
          </div>
          <TrackRows tracks={tracks} listKey="downloads" showViews={false} showDelete />
        </>
      ) : (
        <EmptyState
          title="No downloaded songs yet"
          text="Tap the download icon in the player or track menu to save songs for offline listening."
        />
      )}
    </>
  );
}

function OnRepeatView() {
  const { store, playFromList, savePlaylistFromTracks, setView } = useTarang();
  const tracks = useMemo(() => buildJournalOnRepeat(store.journal, store.liked, 30), [store.journal, store.liked]);

  return (
    <>
      <div className="greeting" style={{ display: "flex", gap: 22, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div
          className="cover-wrap"
          style={{
            width: 140,
            height: 140,
            flex: "none",
            borderRadius: 14,
            overflow: "hidden",
            position: "relative",
            border: "1px solid var(--line-2)",
            background: "linear-gradient(145deg,#252d14,#12151a)",
          }}
        >
          <CoverMosaic tracks={tracks} />
        </div>
        <div>
          <span className="eyebrow">Auto Playlist · Listening Journal</span>
          <h1 style={{ marginTop: 6 }}>
            On <span className="serif">repeat.</span>
          </h1>
          <p>
            {tracks.length} top {tracks.length === 1 ? "song" : "songs"} ranked automatically from what you listen to most
          </p>
        </div>
      </div>

      <div className="section-head" style={{ marginTop: 26 }}>
        <div className="pl-actions">
          <button
            className="more"
            onClick={() => {
              if (!tracks.length) return;
              const list = store.shuffle ? [...tracks].sort(() => Math.random() - 0.5) : tracks;
              playFromList(list, 0, "on-repeat-full");
            }}
          >
            Play all
          </button>
          {tracks.length > 0 && (
            <button
              className="more"
              onClick={() => {
                const id = savePlaylistFromTracks("On Repeat · Most Played", tracks);
                if (id) setView("playlist", { id });
              }}
            >
              Save to my playlists
            </button>
          )}
        </div>
      </div>

      {tracks.length ? (
        <TrackRows tracks={tracks} listKey="on-repeat-full" showViews={false} showPlayCount />
      ) : (
        <EmptyState title="No top songs yet" text="Listen to a few tracks and your personal On Repeat playlist will appear here automatically." />
      )}
    </>
  );
}

export function ActiveView() {
  const { view, viewParams, setView } = useTarang();
  if (view === "search") return <SearchView />;
  if (view === "library") return <LibraryView />;
  if (view === "liked") return <LikedView />;
  if (view === "playlist") return <PlaylistView id={viewParams.id} />;
  if (view === "on-repeat") return <OnRepeatView />;
  if (view === "downloads") return <DownloadsView />;
  if (view === "author") return <AuthorView />;
  if (view === "feedback") return <FeedbackView />;
  if (view === "support") return <SupportView onBackHome={() => setView("home")} />;
  return <HomeView />;
}
