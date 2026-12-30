"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { fetchReplayData } from "@/lib/api";
import type { ReplayResponse } from "@/lib/types";

interface ReplayPlaybackContextValue {
  replay: ReplayResponse | null;
  loadingReplay: boolean;
  replayError: string | null;
  isPlaying: boolean;
  playbackSpeed: number;
  currentTime: number;
  setPlaybackSpeed: (speed: number) => void;
  setCurrentTime: (t: number) => void;
  togglePlay: () => void;
  reset: () => void;
  ensureSessionLoaded: (year: number, roundNumber: number, sessionName: string) => void;
}

const ReplayPlaybackContext = createContext<ReplayPlaybackContextValue | null>(
  null
);

export function ReplayPlaybackProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [replay, setReplay] = useState<ReplayResponse | null>(null);
  const [loadingReplay, setLoadingReplay] = useState<boolean>(false);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(10);
  const [currentTime, setCurrentTime] = useState<number>(0);

  const loadedKeyRef = useRef<string | null>(null);
  const lastRafRef = useRef<number | null>(null);

  const ensureSessionLoaded = useCallback(
    (year: number, roundNumber: number, sessionName: string) => {
      const key = `${year}:${roundNumber}:${sessionName}`;
      if (loadedKeyRef.current === key) return;

      loadedKeyRef.current = key;
      setIsPlaying(false);
      setCurrentTime(0);
      setLoadingReplay(true);
      setReplayError(null);

      fetchReplayData(year, roundNumber, sessionName)
        .then((data) => {
          if (loadedKeyRef.current !== key) return;
          setReplay(data);
        })
        .catch((err) => {
          if (loadedKeyRef.current !== key) return;
          setReplay(null);
          setReplayError(
            err instanceof Error
              ? err.message
              : "Failed to load driver replay positions."
          );
        })
        .finally(() => {
          if (loadedKeyRef.current === key) {
            setLoadingReplay(false);
          }
        });
    },
    []
  );

  useEffect(() => {
    if (!isPlaying || !replay) {
      lastRafRef.current = null;
      return;
    }

    let rafId = 0;
    const step = (timestamp: number) => {
      if (lastRafRef.current === null) {
        lastRafRef.current = timestamp;
      }
      const dtSec = (timestamp - lastRafRef.current) / 1000;
      lastRafRef.current = timestamp;

      setCurrentTime((prev) => {
        const next = prev + dtSec * playbackSpeed;
        if (next >= replay.durationSeconds) {
          setIsPlaying(false);
          return replay.durationSeconds;
        }
        return next;
      });

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      lastRafRef.current = null;
    };
  }, [isPlaying, playbackSpeed, replay]);

  const togglePlay = useCallback(() => {
    if (!replay) return;
    if (!isPlaying && currentTime >= replay.durationSeconds) {
      setCurrentTime(0);
    }
    setIsPlaying((prev) => !prev);
  }, [replay, isPlaying, currentTime]);

  const reset = useCallback(() => {
    setIsPlaying(false);
    setCurrentTime(0);
  }, []);

  return (
    <ReplayPlaybackContext.Provider
      value={{
        replay,
        loadingReplay,
        replayError,
        isPlaying,
        playbackSpeed,
        currentTime,
        setPlaybackSpeed,
        setCurrentTime,
        togglePlay,
        reset,
        ensureSessionLoaded,
      }}
    >
      {children}
    </ReplayPlaybackContext.Provider>
  );
}

export function useReplayPlayback(): ReplayPlaybackContextValue {
  const ctx = useContext(ReplayPlaybackContext);
  if (!ctx) {
    throw new Error(
      "useReplayPlayback must be used within a ReplayPlaybackProvider"
    );
  }
  return ctx;
}
