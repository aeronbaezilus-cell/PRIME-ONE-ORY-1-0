import React, { useState, useEffect } from 'react';
import {
  Heart,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  X,
  Smartphone,
  Speaker,
} from 'lucide-react';
import { Track } from '../types/music';
import { audioEngine, triggerHaptic } from '../services/audioEngine';

interface MediaNotificationCardProps {
  track: Track | null;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleFavorite: (trackId: string) => void;
  onDismiss: () => void;
  onOpenPlayer?: () => void;
  compact?: boolean;
  className?: string;
}

function formatMMSS(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Android-style lockscreen / notification-shade media control card with
 * artwork, device output badge, interactive seekbar with timestamps,
 * and [Favorite | Prev | Play/Pause | Next | Dismiss] notification tools.
 */
export const MediaNotificationCard: React.FC<MediaNotificationCardProps> = ({
  track,
  isPlaying,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleFavorite,
  onDismiss,
  onOpenPlayer,
  compact = false,
  className = '',
}) => {
  const [currentTime, setCurrentTime] = useState(() => audioEngine.getCurrentTime());
  const [duration, setDuration] = useState(() => audioEngine.getDuration() || track?.duration || 0);
  const [isDraggingSeek, setIsDraggingSeek] = useState(false);
  const [dragValue, setDragValue] = useState(0);

  useEffect(() => {
    const sync = () => {
      if (isDraggingSeek) return;
      setCurrentTime(audioEngine.getCurrentTime());
      setDuration(audioEngine.getDuration() || track?.duration || 0);
    };
    sync();
    const timer = setInterval(sync, 450);
    return () => clearInterval(timer);
  }, [track?.id, track?.duration, isPlaying, isDraggingSeek]);

  const effectiveDuration = Math.max(1, duration || track?.duration || 1);
  const shownTime = isDraggingSeek ? dragValue : currentTime;
  const pct = Math.max(0, Math.min(100, (shownTime / effectiveDuration) * 100));

  return (
    <div
      className={`rounded-3xl bg-[#18191d]/95 backdrop-blur-2xl border border-white/15 shadow-2xl text-white select-none ${
        compact ? 'p-3.5' : 'p-4'
      } ${className}`}
    >
      {/* Top Row: Album Cover + Title/Artist + Phone Output Badge */}
      <div className="flex items-center gap-3.5">
        <button
          type="button"
          onClick={onOpenPlayer}
          className="relative w-14 h-14 rounded-xl overflow-hidden bg-slate-900 border border-white/10 flex-shrink-0 shadow-md group"
          title="Open Player"
        >
          <img
            src={track?.coverUrl || './android-app-icon.png'}
            alt={track?.title || 'Prime One'}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <span className="absolute bottom-1 left-1 w-4 h-4 rounded-full bg-black/70 border border-white/20 flex items-center justify-center text-[9px] text-slate-200">
            ♪
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenPlayer}
          className="flex-1 min-w-0 text-left"
        >
          <div className="text-sm font-extrabold tracking-tight text-white truncate">
            {track ? track.title : 'Prime One Audio'}
          </div>
          <div className="text-xs text-slate-300/90 truncate mt-0.5">
            {track ? track.artist || '<unknown>' : 'Tap Play to start listening'}
          </div>
        </button>

        <div
          className="w-8 h-8 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-slate-300 flex-shrink-0"
          title="Phone Speaker Output"
        >
          {isPlaying ? <Smartphone className="w-4 h-4 text-cyan-300" /> : <Speaker className="w-4 h-4 text-slate-400" />}
        </div>
      </div>

      {/* Interactive Media Seekbar + MM:SS Timestamps */}
      <div className="mt-3.5 space-y-1">
        <div className="relative flex items-center h-5">
          <div className="w-full h-1 rounded-full bg-white/20 overflow-hidden">
            <div
              className="h-full bg-white rounded-full transition-[width] duration-150"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div
            className="absolute w-3.5 h-3.5 rounded-full bg-white shadow-md pointer-events-none -translate-x-1/2"
            style={{ left: `${pct}%` }}
          />
          <input
            type="range"
            min={0}
            max={effectiveDuration}
            step={0.5}
            value={Math.min(effectiveDuration, shownTime)}
            disabled={!track}
            onPointerDown={() => {
              setIsDraggingSeek(true);
              setDragValue(currentTime);
            }}
            onChange={(e) => {
              const val = Number(e.target.value);
              setDragValue(val);
            }}
            onPointerUp={(e) => {
              const val = Number((e.target as HTMLInputElement).value);
              setIsDraggingSeek(false);
              setCurrentTime(val);
              audioEngine.seek(val);
              triggerHaptic(10);
            }}
            onKeyUp={(e) => {
              const val = Number((e.target as HTMLInputElement).value);
              audioEngine.seek(val);
            }}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            aria-label="Seek track position"
          />
        </div>

        <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums">
          <span>{formatMMSS(shownTime)}</span>
          <span>{formatMMSS(track ? effectiveDuration : 0)}</span>
        </div>
      </div>

      {/* Media Notification Tool Buttons: [ Heart | Prev | Play/Pause | Next | Dismiss X ] */}
      <div className="mt-2.5 flex items-center justify-between px-1">
        <button
          type="button"
          disabled={!track}
          onClick={() => {
            if (!track) return;
            triggerHaptic(15);
            onToggleFavorite(track.id);
          }}
          className={`p-2 rounded-full transition active:scale-90 min-w-[40px] min-h-[40px] flex items-center justify-center disabled:opacity-40 ${
            track?.isFavorite
              ? 'text-rose-400 bg-rose-500/15'
              : 'text-slate-200 hover:bg-white/10'
          }`}
          title={track?.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
          aria-label="Favorite"
        >
          <Heart className={`w-5 h-5 ${track?.isFavorite ? 'fill-current' : ''}`} />
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(15);
            onPrev();
          }}
          className="p-2 rounded-full text-white hover:bg-white/10 active:scale-90 transition min-w-[42px] min-h-[42px] flex items-center justify-center"
          title="Previous track"
          aria-label="Previous track"
        >
          <SkipBack className="w-6 h-6 fill-current" />
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(20);
            onTogglePlay();
          }}
          className="p-2.5 rounded-full text-white hover:bg-white/10 active:scale-90 transition min-w-[46px] min-h-[46px] flex items-center justify-center"
          title={isPlaying ? 'Pause' : 'Play'}
          aria-label={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? (
            <Pause className="w-7 h-7 fill-current" />
          ) : (
            <Play className="w-7 h-7 fill-current ml-0.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(15);
            onNext();
          }}
          className="p-2 rounded-full text-white hover:bg-white/10 active:scale-90 transition min-w-[42px] min-h-[42px] flex items-center justify-center"
          title="Next track"
          aria-label="Next track"
        >
          <SkipForward className="w-6 h-6 fill-current" />
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(15);
            onDismiss();
          }}
          className="p-2 rounded-full text-slate-300 hover:text-white hover:bg-white/10 active:scale-90 transition min-w-[40px] min-h-[40px] flex items-center justify-center"
          title="Close media notification & pause"
          aria-label="Dismiss notification"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
