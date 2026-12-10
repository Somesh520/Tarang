"use client";

import React, { useEffect, useState } from "react";
import { useTarang } from "@/context/TarangContext";
import {
  BlockIcon,
  DownloadIcon,
  HeartIcon,
  ListIcon,
  PlayIcon,
  PlaylistAddIcon,
  PlusIcon,
  RadioIcon,
  ShareIcon,
  TrashIcon,
} from "./Icons";

export function ModalsAndOverlays() {
  const {
    store,
    current,
    popover,
    closePopover,
    toggleLike,
    downloadTrack,
    removeDownload,
    startRadio,
    addToQueue,
    shareTrack,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    dislikeTrack,
    modal,
    openNewPlaylistModal,
    closeModal,
    createPlaylist,
    toasts,
    jamState,
    createJam,
    joinJam,
    leaveJam,
    copyText,
    toast,
  } = useTarang();

  const [plName, setPlName] = useState("");
  const [jamCodeInput, setJamCodeInput] = useState("");
  const [jamNameInput, setJamNameInput] = useState(jamState.name || "");
  const [jamBusy, setJamBusy] = useState<"join" | "start" | null>(null);

  useEffect(() => {
    if (modal.type === "new-playlist") setPlName("");
    if (modal.type === "jam") {
      setJamCodeInput(modal.prefillCode || "");
      setJamNameInput(jamState.name || "");
      setJamBusy(null);
    }
  }, [modal, jamState.name]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest("#popover")) closePopover();
    };
    const onResize = () => closePopover();
    document.addEventListener("click", onDocClick);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("click", onDocClick);
      window.removeEventListener("resize", onResize);
    };
  }, [closePopover]);

  // Calculate popover coordinates safely inside viewport
  let popStyle: React.CSSProperties = {};
  if (popover.open && popover.rect) {
    const width = 250;
    const left = Math.max(10, Math.min(window.innerWidth - width - 10, popover.rect.right - width));
    const spaceBelow = window.innerHeight - popover.rect.bottom;
    const estHeight = 290;
    const top = spaceBelow > estHeight ? popover.rect.bottom + 8 : Math.max(10, popover.rect.top - estHeight);
    popStyle = { left: `${left}px`, top: `${top}px`, minWidth: `${width}px` };
  }

  const pTrack = popover.track;
  const pLiked = pTrack ? Boolean(store.liked[pTrack.id]) : false;
  const pDl = pTrack ? Boolean(store.downloads[pTrack.id]) : false;

  return (
    <>
      {/* Track Context Popover */}
      <div
        className={`popover${popover.open ? " open" : ""}`}
        id="popover"
        aria-hidden={!popover.open}
        style={popStyle}
        onClick={(e) => e.stopPropagation()}
      >
        {pTrack && (
          <>
            <button
              className="pop-item"
              onClick={() => {
                toggleLike(pTrack);
                closePopover();
              }}
            >
              <HeartIcon filled={pLiked} />
              {pLiked ? "Remove from liked" : "Add to liked songs"}
            </button>
            <button
              className="pop-item"
              onClick={() => {
                closePopover();
                if (pDl) void removeDownload(pTrack);
                else void downloadTrack(pTrack);
              }}
            >
              {pDl ? <TrashIcon /> : <DownloadIcon />}
              {pDl ? "Remove from downloads" : "Download for offline play"}
            </button>
            <button
              className="pop-item"
              onClick={() => {
                addToQueue(pTrack, true);
                closePopover();
              }}
            >
              <PlayIcon />
              Play next
            </button>
            <button
              className="pop-item"
              onClick={() => {
                addToQueue(pTrack, false);
                closePopover();
              }}
            >
              <ListIcon />
              Add to queue
            </button>
            <button className="pop-item" onClick={() => void startRadio(pTrack)}>
              <RadioIcon />
              Start recommendations from here
            </button>
            <button
              className="pop-item"
              onClick={() => {
                closePopover();
                void shareTrack(pTrack);
              }}
            >
              <ShareIcon />
              Share song link
            </button>
            <div className="pop-sep" />
            {popover.playlistId && (
              <>
                <button
                  className="pop-item"
                  onClick={() => {
                    removeTrackFromPlaylist(popover.playlistId!, pTrack.id);
                    closePopover();
                  }}
                >
                  <TrashIcon />
                  Remove from this playlist
                </button>
                <div className="pop-sep" />
              </>
            )}
            <div className="pop-label">Add to playlist</div>
            {store.playlists.length ? (
              store.playlists.map((pl) => (
                <button
                  key={pl.id}
                  className="pop-item"
                  onClick={() => {
                    addTrackToPlaylist(pl.id, pTrack);
                    closePopover();
                  }}
                >
                  <PlusIcon />
                  {pl.name}
                </button>
              ))
            ) : (
              <div className="pop-item" style={{ color: "#7d828a" }}>
                No playlists yet
              </div>
            )}
            <button
              className="pop-item"
              onClick={() => {
                closePopover();
                openNewPlaylistModal(pTrack);
              }}
            >
              <PlusIcon />
              New playlist…
            </button>
            <div className="pop-sep" />
            <button
              className="pop-item"
              onClick={() => {
                closePopover();
                dislikeTrack(pTrack);
              }}
            >
              <BlockIcon />
              Not interested
            </button>
          </>
        )}
      </div>

      {/* Modal Backdrop */}
      <div
        className={`modal${modal.type !== "none" ? " open" : ""}`}
        id="modal"
        aria-hidden={modal.type === "none"}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeModal();
        }}
      >
        <div className="modal-card" id="modalCard">
          {modal.type === "new-playlist" && (
            <>
              <h3>New playlist</h3>
              <p>Give it a name. Tracks are added from any song&apos;s menu.</p>
              <input
                autoFocus
                maxLength={60}
                placeholder="Late night drive"
                value={plName}
                onChange={(e) => setPlName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && plName.trim()) {
                    createPlaylist(plName, modal.track);
                    closeModal();
                  }
                }}
              />
              <div className="modal-actions">
                <button className="btn" onClick={closeModal}>
                  Cancel
                </button>
                <button
                  className="btn primary"
                  onClick={() => {
                    if (!plName.trim()) return;
                    createPlaylist(plName, modal.track);
                    closeModal();
                  }}
                >
                  Create
                </button>
              </div>
            </>
          )}

          {modal.type === "add-to-playlist" && (
            <>
              <h3>Add to playlist</h3>
              <p style={{ marginBottom: 12, color: "var(--text)", fontWeight: 500 }}>
                “{modal.track.title}”{" "}
                <span style={{ color: "var(--muted)", fontWeight: 400 }}>· {modal.track.artist}</span>
              </p>
              <div className="pl-select-list">
                {store.playlists.length ? (
                  store.playlists.map((pl) => {
                    const already = pl.tracks.some((t) => t.id === modal.track.id);
                    return (
                      <button
                        key={pl.id}
                        className="pl-select-item"
                        disabled={already}
                        onClick={() => {
                          addTrackToPlaylist(pl.id, modal.track);
                          closeModal();
                        }}
                      >
                        <span className="pl-select-name">{pl.name}</span>
                        <span className="pl-select-meta">
                          {already ? "Already added" : `${pl.tracks.length} ${pl.tracks.length === 1 ? "track" : "tracks"}`}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <div className="pl-empty-note">You don&apos;t have any playlists yet.</div>
                )}
              </div>
              <div className="modal-actions" style={{ marginTop: 16 }}>
                <button className="btn" type="button" onClick={closeModal}>
                  Cancel
                </button>
                <button
                  className="btn primary"
                  type="button"
                  onClick={() => openNewPlaylistModal(modal.track)}
                >
                  <PlaylistAddIcon />
                  <span>Create new playlist</span>
                </button>
              </div>
            </>
          )}

          {modal.type === "install-help" && (
            <>
              <h3>Install Tarang</h3>
              <p>Add Tarang to your Home Screen or Desktop for instant app-like access:</p>
              <ol className="install-steps">
                <li>
                  Open your browser menu (<b>⋮</b> in Chrome/Android) or tap the <b>Share</b> button (in Safari/iOS).
                </li>
                <li>
                  Select <b>Install app</b> or <b>Add to Home Screen</b>.
                </li>
              </ol>
              <div className="modal-actions">
                <button className="btn primary" onClick={closeModal}>
                  Done
                </button>
              </div>
            </>
          )}

          {modal.type === "jam" && (
            <div data-jam-modal={jamState.active ? "active" : "lobby"}>
              {jamState.active ? (
                <>
                  <h3>Live Jam Session</h3>
                  <p>Share this code or link. Anyone connected plays the exact same song in sync.</p>
                  <div className="jam-hero-code">
                    <b>{jamState.code}</b>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        className="btn"
                        type="button"
                        onClick={() => void copyText(jamState.code, `Copied code ${jamState.code}`)}
                      >
                        Copy code
                      </button>
                      <button
                        className="btn primary"
                        type="button"
                        onClick={() =>
                          void copyText(
                            `${window.location.origin}/?jam=${encodeURIComponent(jamState.code)}`,
                            "Invite link copied!",
                          )
                        }
                      >
                        Copy link
                      </button>
                    </div>
                  </div>
                  <div className="jam-box">
                    {jamState.track ? (
                      <>
                        <h4>Now synced</h4>
                        <p style={{ margin: 0, color: "var(--text)", fontWeight: 500 }}>
                          {jamState.track.title}{" "}
                          <span style={{ color: "var(--muted)", fontWeight: 400 }}>· {jamState.track.artist}</span>
                        </p>
                      </>
                    ) : (
                      <>
                        <h4>Waiting for a song</h4>
                        <p style={{ margin: 0 }}>Search or pick any song to play it together in real time.</p>
                      </>
                    )}
                  </div>
                  <div style={{ marginTop: 12 }}>
                    <div className="pop-label" style={{ paddingLeft: 0 }}>
                      Listeners ({jamState.members.length || 1})
                    </div>
                    <div className="jam-members">
                      {jamState.members.map((m) => (
                        <span key={m.id} className={`jam-member-chip${m.isHost ? " host" : ""}`}>
                          {m.id === jamState.clientId ? `${m.name} (You)` : m.name}
                          {m.isHost ? " · Host" : ""}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="modal-actions">
                    <button
                      className="btn"
                      type="button"
                      style={{ borderColor: "rgba(255,107,107,.4)", color: "#ffc9c9" }}
                      onClick={() => {
                        leaveJam();
                        closeModal();
                        toast("Left Jam session");
                      }}
                    >
                      Leave Jam
                    </button>
                    <button className="btn primary" type="button" onClick={closeModal}>
                      Done
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h3>Tarang Jam</h3>
                  <p>
                    {modal.prefillCode
                      ? `Enter your listener name to join Jam ${modal.prefillCode}.`
                      : "Listen together in real time with a 6-character code."}
                  </p>
                  <div className="jam-modal-grid">
                    <div className="jam-box">
                      <h4>Your listener name</h4>
                      <p>Shown to the host and everyone else in the room.</p>
                      <input
                        autoFocus={!jamNameInput}
                        maxLength={28}
                        placeholder="Enter your name (e.g. Riya)"
                        value={jamNameInput}
                        onChange={(e) => setJamNameInput(e.target.value)}
                        onKeyDown={async (e) => {
                          if (e.key === "Enter" && jamNameInput.trim() && jamCodeInput.trim() && jamBusy === null) {
                            setJamBusy("join");
                            try {
                              await joinJam(jamCodeInput, jamNameInput);
                            } catch (err: any) {
                              toast(err?.message || "Couldn't join Jam", "err");
                            } finally {
                              setJamBusy(null);
                            }
                          }
                        }}
                        style={{ marginBottom: 0 }}
                      />
                    </div>

                    <div className="jam-box">
                      <h4>Join with a code</h4>
                      <p>Enter a friend&apos;s Jam code to sync with their playback.</p>
                      <div className="jam-row">
                        <input
                          className="jam-code-input"
                          maxLength={8}
                          placeholder="ABC123"
                          autoComplete="off"
                          spellCheck={false}
                          value={jamCodeInput}
                          onChange={(e) => setJamCodeInput(e.target.value.toUpperCase())}
                          onKeyDown={async (e) => {
                            if (e.key === "Enter" && jamCodeInput.trim()) {
                              if (!jamNameInput.trim()) {
                                toast("Please enter your listener name", "err");
                                return;
                              }
                              setJamBusy("join");
                              try {
                                await joinJam(jamCodeInput, jamNameInput);
                              } catch (err: any) {
                                toast(err?.message || "Couldn't join Jam", "err");
                              } finally {
                                setJamBusy(null);
                              }
                            }
                          }}
                        />
                        <button
                          className="btn primary"
                          type="button"
                          disabled={jamBusy !== null}
                          onClick={async () => {
                            if (!jamNameInput.trim()) {
                              toast("Please enter your listener name", "err");
                              return;
                            }
                            if (!jamCodeInput.trim()) {
                              toast("Enter a Jam code", "err");
                              return;
                            }
                            setJamBusy("join");
                            try {
                              await joinJam(jamCodeInput, jamNameInput);
                            } catch (err: any) {
                              toast(err?.message || "Couldn't join Jam", "err");
                            } finally {
                              setJamBusy(null);
                            }
                          }}
                        >
                          {jamBusy === "join" ? "Joining…" : "Join"}
                        </button>
                      </div>
                    </div>

                    {!modal.prefillCode && (
                      <div className="jam-box">
                        <h4>Start a new Jam</h4>
                        <p>
                          {current
                            ? `Currently playing “${current.title}” will sync right away.`
                            : "Creates a live room code you can share with friends."}
                        </p>
                        <button
                          className="btn primary"
                          type="button"
                          style={{ width: "100%" }}
                          disabled={jamBusy !== null}
                          onClick={async () => {
                            if (!jamNameInput.trim()) {
                              toast("Please enter your name first", "err");
                              return;
                            }
                            setJamBusy("start");
                            try {
                              await createJam(jamNameInput);
                            } catch (err: any) {
                              toast(err?.message || "Couldn't start Jam", "err");
                            } finally {
                              setJamBusy(null);
                            }
                          }}
                        >
                          {jamBusy === "start" ? "Starting…" : "Start Jam"}
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="modal-actions" style={{ marginTop: 14 }}>
                    <button className="btn" type="button" onClick={closeModal}>
                      Cancel
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Toast Notifications */}
      <div className="toasts" id="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.kind === "downloading" && <span className="toast-spinner" />}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </>
  );
}
