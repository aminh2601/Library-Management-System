import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Moon,
  Volume2,
  VolumeX,
  ListMusic,
} from "lucide-react";
import { useAudioPlayer } from "../context/AudioPlayerContext";
import { useI18n } from "../i18n";
import { apiFetch } from "../api";

export function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function PlayerBar() {
  const {
    track,
    currentChapter,
    playing,
    currentTime,
    duration,
    playbackRate,
    setPlaybackRate,
    sleepMode,
    setSleepMode,
    muted,
    toggleMute,
    setMobileOpen,
    loadAudiobook,
    togglePlay,
    seekTo,
    skipBy,
    selectChapter,
  } = useAudioPlayer();
  const { t } = useI18n();
  const [featuredAudio, setFeaturedAudio] = useState(null);

  useEffect(() => {
    if (track) return;
    let active = true;
    apiFetch("/books?limit=5&format=audiobook")
      .then((res) => {
        if (!active) return;
        const items = res.items || [];
        const pride = items.find((b) => b.title === "Pride and Prejudice") || items[0] || null;
        setFeaturedAudio(pride);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [track]);

  const handleStartFeatured = async () => {
    if (!featuredAudio?.audiobook_edition_id) return;
    await loadAudiobook({
      book: featuredAudio,
      editionId: featuredAudio.audiobook_edition_id,
      autoPlay: true,
    });
  };

  if (!track || !currentChapter) {
    return (
      <footer className="player-bar" aria-label={t("player.nowPlaying")}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
          {featuredAudio ? (
            <>
              <img
                src={featuredAudio.cover_url || "/covers/book-001.jpg"}
                alt={featuredAudio.title}
                style={{ width: 44, height: 44, borderRadius: 6, objectFit: "cover", flexShrink: 0, border: "1px solid var(--border)" }}
              />
              <div style={{ minWidth: 0 }}>
                <Link
                  to={`/books/${featuredAudio.id}`}
                  className="font-serif"
                  style={{ fontWeight: 700, fontSize: 13.5, display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                >
                  {featuredAudio.title}
                </Link>
                <div className="muted" style={{ fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {t("player.readySubtitle")}
                </div>
              </div>
            </>
          ) : (
            <div className="muted" style={{ fontSize: 13 }}>
              {t("player.nothingPlaying")}
            </div>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button type="button" className="btn-ghost btn-sm player-desktop-extra" disabled aria-label="Previous chapter">
              <SkipBack size={15} />
            </button>
            <button type="button" className="btn-ghost btn-sm player-desktop-extra" disabled aria-label={t("player.back15")}>
              <RotateCcw size={15} />
            </button>
            <button
              type="button"
              className="btn-amber btn-sm"
              aria-label={t("player.play")}
              disabled={!featuredAudio?.audiobook_edition_id}
              onClick={handleStartFeatured}
              style={{ borderRadius: "999px", width: 34, height: 34, padding: 0 }}
            >
              <Play size={15} />
            </button>
            <button type="button" className="btn-ghost btn-sm player-desktop-extra" disabled aria-label={t("player.fwd15")}>
              <RotateCw size={15} />
            </button>
            <button type="button" className="btn-ghost btn-sm player-desktop-extra" disabled aria-label="Next chapter">
              <SkipForward size={15} />
            </button>
            <button
              type="button"
              className="btn-ghost btn-sm"
              aria-label={t("player.expand")}
              onClick={() => setMobileOpen(true)}
            >
              <ListMusic size={15} />
            </button>
          </div>
          <div className="player-desktop-extra tabular-nums" style={{ display: "flex", alignItems: "center", gap: 8, width: "min(440px, 100%)", fontSize: 11 }}>
            <span className="dim" style={{ minWidth: 34, textAlign: "right" }}>0:00</span>
            <div style={{ flex: 1, height: 3, borderRadius: 999, background: "var(--border)" }} />
            <span className="dim" style={{ minWidth: 34 }}>0:00</span>
          </div>
        </div>

        <div className="player-desktop-extra" style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>
          <span className="dim tabular-nums" style={{ fontSize: 12 }}>1.0x</span>
        </div>
      </footer>
    );
  }

  return (
    <footer className="player-bar" aria-label={t("player.nowPlaying")}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        <img
          src={track.book.cover_url || "/covers/book-001.jpg"}
          alt={track.book.title}
          style={{ width: 44, height: 44, borderRadius: 6, objectFit: "cover", flexShrink: 0, border: "1px solid var(--border)" }}
        />
        <div style={{ minWidth: 0 }}>
          <Link
            to={`/books/${track.book.id}`}
            className="font-serif"
            style={{ fontWeight: 700, fontSize: 13.5, display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
          >
            {track.book.title}
          </Link>
          <div className="muted" style={{ fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {currentChapter.title}
            {track.edition?.narrator ? ` · ${track.edition.narrator}` : ""}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            className="btn-ghost btn-sm player-desktop-extra"
            aria-label="Previous chapter"
            disabled={track.index === 0}
            onClick={() => selectChapter(track.index - 1)}
          >
            <SkipBack size={15} />
          </button>
          <button
            type="button"
            className="btn-ghost btn-sm"
            aria-label={t("player.back15")}
            onClick={() => skipBy(-15)}
          >
            <RotateCcw size={15} />
          </button>
          <button
            type="button"
            className="btn-amber btn-sm"
            aria-label={playing ? t("player.pause") : t("player.play")}
            onClick={togglePlay}
            style={{ borderRadius: "999px", width: 34, height: 34, padding: 0 }}
          >
            {playing ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button
            type="button"
            className="btn-ghost btn-sm"
            aria-label={t("player.fwd15")}
            onClick={() => skipBy(15)}
          >
            <RotateCw size={15} />
          </button>
          <button
            type="button"
            className="btn-ghost btn-sm player-desktop-extra"
            aria-label="Next chapter"
            disabled={track.index >= track.chapters.length - 1}
            onClick={() => selectChapter(track.index + 1)}
          >
            <SkipForward size={15} />
          </button>
          <button
            type="button"
            className="btn-ghost btn-sm"
            aria-label={t("player.expand")}
            onClick={() => setMobileOpen(true)}
          >
            <ListMusic size={15} />
          </button>
        </div>

        <div className="player-desktop-extra tabular-nums" style={{ display: "flex", alignItems: "center", gap: 8, width: "min(440px, 100%)", fontSize: 11 }}>
          <span className="muted" style={{ minWidth: 34, textAlign: "right" }}>{formatTime(currentTime)}</span>
          <input
            type="range"
            className="player-progress-track"
            min={0}
            max={Math.max(duration || currentChapter.duration_seconds || 1, 1)}
            step={0.5}
            value={Math.min(currentTime, duration || currentChapter.duration_seconds || 1)}
            onChange={(e) => seekTo(Number(e.target.value))}
            aria-label="Seek audio position"
          />
          <span className="muted" style={{ minWidth: 34 }}>{formatTime(duration || currentChapter.duration_seconds)}</span>
        </div>
      </div>

      <div className="player-desktop-extra" style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6 }}>
        <select
          aria-label={t("player.speed")}
          value={playbackRate}
          onChange={(e) => setPlaybackRate(Number(e.target.value))}
          style={{ width: "auto", padding: "4px 6px", fontSize: 12 }}
        >
          {[0.75, 1, 1.25, 1.5, 2].map((r) => (
            <option key={r} value={r}>{r}x</option>
          ))}
        </select>

        <div style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
          <Moon size={13} className="muted" />
          <select
            aria-label={t("player.sleepTimer")}
            value={sleepMode}
            onChange={(e) => setSleepMode(e.target.value)}
            style={{ width: "auto", padding: "4px 6px", fontSize: 12 }}
          >
            <option value="off">{t("player.off")}</option>
            <option value="5">5m</option>
            <option value="15">15m</option>
            <option value="30">30m</option>
            <option value="chapter">{t("player.endOfChapter")}</option>
          </select>
        </div>

        <button
          type="button"
          className="btn-ghost btn-sm"
          aria-label={muted ? t("player.unmute") : t("player.mute")}
          onClick={toggleMute}
        >
          {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
      </div>
    </footer>
  );
}
