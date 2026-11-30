import React, { useState, useEffect } from 'react';
import { Lock, ChevronUp } from 'lucide-react';
import { Track } from '../types/music';
import { triggerHaptic } from '../services/audioEngine';
import { MediaNotificationCard } from './MediaNotificationCard';

interface LockScreenOverlayProps {
  isOpen: boolean;
  onUnlock: () => void;
  track: Track | null;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleFavorite?: (trackId: string) => void;
  onDismissNotification?: () => void;
}

export const LockScreenOverlay: React.FC<LockScreenOverlayProps> = ({
  isOpen,
  onUnlock,
  track,
  isPlaying,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleFavorite,
  onDismissNotification,
}) => {
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    if (!isOpen) return;
    const t = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(t);
  }, [isOpen]);

  if (!isOpen || !track) return null;

  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateStr = now.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });

  return (
    <div className="fixed inset-0 z-[65] bg-[#04060c]/96 backdrop-blur-3xl text-white flex flex-col justify-between px-5 sm:px-8 py-10 select-none pt-safe pb-safe">
      {/* Subtle HD artwork backdrop */}
      {track.coverUrl && (
        <div
          className="absolute inset-0 -z-10 opacity-25 bg-cover bg-center blur-2xl scale-110"
          style={{ backgroundImage: `url(${track.coverUrl})` }}
        />
      )}

      {/* Clock Header */}
      <div className="text-center mt-2">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-cyan-300 mb-2">
          <Lock className="w-3.5 h-3.5" />
          <span>Prime One Lock-Screen</span>
        </div>
        <div className="text-5xl font-extrabold tracking-tight font-mono">{timeStr}</div>
        <div className="text-xs text-slate-300 mt-1">{dateStr}</div>

        {/* Android-Style Lock-Screen Media Notification Card */}
        <div className="max-w-md w-full mx-auto mt-6 text-left">
          <MediaNotificationCard
            track={track}
            isPlaying={isPlaying}
            onTogglePlay={onTogglePlay}
            onPrev={onPrev}
            onNext={onNext}
            onToggleFavorite={(id) => onToggleFavorite?.(id)}
            onDismiss={() => {
              onDismissNotification?.();
              onUnlock();
            }}
            onOpenPlayer={onUnlock}
          />
        </div>
      </div>

      {/* Unlock Button */}
      <div className="text-center">
        <button
          type="button"
          onClick={() => {
            triggerHaptic(15);
            onUnlock();
          }}
          className="px-6 py-3 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-white inline-flex items-center gap-2 min-h-[44px]"
        >
          <ChevronUp className="w-4 h-4" />
          <span>Unlock Player</span>
        </button>
      </div>
    </div>
  );
};
