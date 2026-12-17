import React from "react";
import { Link } from "react-router-dom";
import { Headphones, Play, Pause, X } from "lucide-react";
import { useAudioPlayer } from "../context/AudioPlayerContext";
import { formatTime } from "./PlayerBar";
import { useI18n } from "../i18n";

export function NowPlayingPanel({ onClose = null }) {
  const {
    track,
    currentChapter,
    playing,
    currentTime,
    duration,
    togglePlay,
    selectChapter,
    seekTo,
  } = useAudioPlayer();
  const { t } = useI18n();

  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 13 }}>
          <Headphones size={16} color="var(--amber)" />
          <span>{t("player.nowPlaying")}</span>
        </div>
        {onClose && (
          <button type="button" className="btn-ghost btn-sm" aria-label={t("common.close")} onClick={onClose}>
            <X size={16} />
          </button>
        )}
      </div>

      {!track || !currentChapter ? (
        <p className="muted" style={{ fontSize: 13, margin: 0 }}>{t("player.nothingPlaying")}</p>
      ) : (
        <>
          <img
            src={track.book.cover_url || "/covers/book-001.jpg"}
            alt={track.book.title}
            style={{ width: "100%", borderRadius: 10, aspectRatio: "2 / 3", objectFit: "cover", border: "1px solid var(--border)" }}
          />
          <div>
            <Link to={`/books/${track.book.id}`} className="font-serif" style={{ fontWeight: 700, fontSize: 17 }}>
              {track.book.title}
            </Link>
            <div className="muted" style={{ fontSize: 13 }}>{track.edition?.narrator || ""}</div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button
              type="button"
              className="btn-amber"
              onClick={togglePlay}
              style={{ flex: 1 }}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
              {playing ? t("player.pause") : t("player.play")}
            </button>
          </div>

          <div>
            <input
              type="range"
              className="player-progress-track"
              min={0}
              max={Math.max(duration || currentChapter.duration_seconds || 1, 1)}
              step={0.5}
              value={Math.min(currentTime, duration || currentChapter.duration_seconds || 1)}
              onChange={(e) => seekTo(Number(e.target.value))}
              aria-label="Chapter progress"
            />
            <div className="muted tabular-nums" style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginTop: 4 }}>
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration || currentChapter.duration_seconds)}</span>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div className="dim" style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase" }}>
              {t("book.chaptersTitle")}
            </div>
            {track.chapters.map((ch, idx) => (
              <button
                key={ch.id}
                type="button"
                className={idx === track.index ? "btn-amber btn-sm" : "btn-ghost btn-sm"}
                style={{ justifyContent: "space-between", textAlign: "left", width: "100%" }}
                onClick={() => selectChapter(idx)}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {ch.chapter_number}. {ch.title}
                </span>
                <span className="tabular-nums" style={{ opacity: 0.75, fontSize: 11 }}>{formatTime(ch.duration_seconds)}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
