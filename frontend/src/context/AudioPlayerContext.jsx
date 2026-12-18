import React, { createContext, useContext, useState, useRef, useEffect, useCallback } from "react";
import { apiFetch } from "../api";
import { useAuth } from "./AuthContext";

import { useI18n } from "../i18n";

const AudioPlayerContext = createContext(null);

export function AudioPlayerProvider({ children }) {
  const { user } = useAuth();
  return <Player key={user?.id ?? "guest"} user={user}>{children}</Player>;
}

function Player({ children, user }) {
  const { t } = useI18n();
  const [saveFailed, setSaveFailed] = useState(false);
  const audioRef = useRef(null);

  const [track, setTrack] = useState(null); // { book, edition, chapters, index }
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [sleepMode, setSleepMode] = useState("off"); // off | 5 | 15 | 30 | chapter
  const [muted, setMuted] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const pendingSeekRef = useRef(0);
  const lastSavedAtRef = useRef(0);

  const currentChapter = track ? track.chapters[track.index] || null : null;

  const saveProgress = useCallback(
    async (chapterId, sec, dur) => {
      if (!user || !chapterId) return;
      const total = dur || 1;
      const pct = Math.min(100, Math.max(0, (sec / total) * 100));
      try {
        await apiFetch(`/me/progress/${chapterId}`, {
          method: "PUT",
          body: {
            position_value: Math.round(sec * 10) / 10,
            progress_percent: Number(pct.toFixed(2)),
            completed: pct >= 98,
          },
        });
        setSaveFailed(false);
      } catch {
        setSaveFailed(true);
      }
    },
    [user],
  );

  // Restore last listened audiobook on login when nothing is active
  useEffect(() => {
    if (!user || track) return;
    let cancelled = false;
    (async () => {
      try {
        const { items } = await apiFetch("/me/progress");
        const lastAudio = items.find((i) => i.format === "audiobook");
        if (!lastAudio || cancelled) return;
        const { edition, chapters } = await apiFetch(`/editions/${lastAudio.edition_id}/chapters`);
        const idx = chapters.findIndex((c) => c.id === lastAudio.chapter_id);
        if (idx === -1 || cancelled) return;
        pendingSeekRef.current = Number(lastAudio.position_value || 0);
        setTrack({
          book: {
            id: lastAudio.book_id,
            title: lastAudio.book_title,
            cover_url: lastAudio.cover_url,
            cover_color: lastAudio.cover_color,
          },
          edition,
          chapters,
          index: idx,
        });
        setCurrentTime(Number(lastAudio.position_value || 0));
      } catch {
        // ignore if no saved progress
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, track]);

  const loadAudiobook = useCallback(
    async ({ book, editionId, chapterId = null, autoPlay = true }) => {
      const data = await apiFetch(`/editions/${editionId}/chapters`);
      const chapters = data.chapters || [];
      if (!chapters.length) return;

      let idx = 0;
      if (chapterId) {
        const found = chapters.findIndex((c) => c.id === chapterId);
        if (found >= 0) idx = found;
      } else {
        // Find most recently updated chapter progress if user has one
        const withProg = chapters
          .map((c, i) => ({ c, i }))
          .filter((x) => x.c.progress)
          .sort((a, b) => new Date(b.c.progress.updated_at) - new Date(a.c.progress.updated_at));
        if (withProg.length) idx = withProg[0].i;
      }

      const targetCh = chapters[idx];
      let resumeSec = Number(targetCh.progress?.position_value || 0);
      if (user && !targetCh.progress) {
        try {
          const p = await apiFetch(`/me/progress/${targetCh.id}`);
          resumeSec = Number(p.progress?.position_value || 0);
        } catch {
          resumeSec = 0;
        }
      }

      pendingSeekRef.current = resumeSec;
      setTrack({
        book: book || {
          id: data.edition.book_id,
          title: data.edition.book_title,
          cover_url: data.edition.cover_url,
          cover_color: data.edition.cover_color,
        },
        edition: data.edition,
        chapters,
        index: idx,
      });
      setCurrentTime(resumeSec);
      setPlaying(autoPlay);
    },
    [user],
  );

  // Sync audio element source when chapter changes
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !currentChapter?.audio_url) return;
    if (el.getAttribute("src") !== currentChapter.audio_url) {
      el.setAttribute("src", currentChapter.audio_url);
      el.load();
    }
    el.playbackRate = playbackRate;
    if (playing) {
      el.play().catch(() => setPlaying(false));
    } else {
      el.pause();
    }
  }, [currentChapter, playing, playbackRate]);

  // Sleep timer for minute presets
  useEffect(() => {
    if (!playing || sleepMode === "off" || sleepMode === "chapter") return;
    const mins = Number(sleepMode);
    if (!Number.isFinite(mins) || mins <= 0) return;
    const timer = setTimeout(() => {
      setPlaying(false);
      setSleepMode("off");
    }, mins * 60_000);
    return () => clearTimeout(timer);
  }, [playing, sleepMode]);

  const togglePlay = useCallback(() => {
    const el = audioRef.current;
    if (!el || !currentChapter) return;
    if (playing) {
      el.pause();
      setPlaying(false);
      saveProgress(currentChapter.id, el.currentTime, el.duration || currentChapter.duration_seconds);
    } else {
      el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  }, [playing, currentChapter, saveProgress]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (audioRef.current) audioRef.current.muted = next;
      return next;
    });
  }, []);

  const seekTo = useCallback(
    (seconds) => {
      const el = audioRef.current;
      if (!el || !currentChapter) return;
      const clamped = Math.max(0, Math.min(seconds, el.duration || currentChapter.duration_seconds || 9999));
      el.currentTime = clamped;
      setCurrentTime(clamped);
      saveProgress(currentChapter.id, clamped, el.duration || currentChapter.duration_seconds);
    },
    [currentChapter, saveProgress],
  );

  const skipBy = useCallback(
    (delta) => {
      const el = audioRef.current;
      if (!el) return;
      seekTo((el.currentTime || 0) + delta);
    },
    [seekTo],
  );

  const selectChapter = useCallback(
    (index) => {
      if (!track || index < 0 || index >= track.chapters.length) return;
      if (currentChapter && audioRef.current) {
        saveProgress(
          currentChapter.id,
          audioRef.current.currentTime,
          audioRef.current.duration || currentChapter.duration_seconds,
        );
      }
      pendingSeekRef.current = 0;
      setCurrentTime(0);
      setTrack((prev) => (prev ? { ...prev, index } : null));
      setPlaying(true);
    },
    [track, currentChapter, saveProgress],
  );

  const handleLoadedMetadata = () => {
    const el = audioRef.current;
    if (!el) return;
    setDuration(el.duration || currentChapter?.duration_seconds || 0);
    if (pendingSeekRef.current > 0 && pendingSeekRef.current < (el.duration || 9999)) {
      el.currentTime = pendingSeekRef.current;
      setCurrentTime(pendingSeekRef.current);
      pendingSeekRef.current = 0;
    }
  };

  const handleTimeUpdate = () => {
    const el = audioRef.current;
    if (!el || !currentChapter) return;
    setCurrentTime(el.currentTime);
    const now = Date.now();
    if (now - lastSavedAtRef.current >= 4500) {
      lastSavedAtRef.current = now;
      saveProgress(currentChapter.id, el.currentTime, el.duration || currentChapter.duration_seconds);
    }
  };

  const handleEnded = () => {
    if (!track || !currentChapter) return;
    saveProgress(currentChapter.id, currentChapter.duration_seconds || duration, currentChapter.duration_seconds || duration);
    if (sleepMode === "chapter") {
      setPlaying(false);
      setSleepMode("off");
      return;
    }
    if (track.index + 1 < track.chapters.length) {
      selectChapter(track.index + 1);
    } else {
      setPlaying(false);
    }
  };

  return (
    <AudioPlayerContext.Provider
      value={{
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
        mobileOpen,
        setMobileOpen,
        loadAudiobook,
        togglePlay,
        seekTo,
        skipBy,
        selectChapter,
      }}
    >
      {saveFailed && <div role="alert">{t("reader.failed")}</div>}
      {children}
      {/* Single persistent audio element mounted at root layout level */}
      <audio
        ref={audioRef}
        preload="metadata"
        onLoadedMetadata={handleLoadedMetadata}
        onTimeUpdate={handleTimeUpdate}
        onEnded={handleEnded}
        aria-label="Folio Audiobook Player"
      />
    </AudioPlayerContext.Provider>
  );
}

export function useAudioPlayer() {
  const ctx = useContext(AudioPlayerContext);
  if (!ctx) throw new Error("useAudioPlayer must be inside AudioPlayerProvider");
  return ctx;
}
