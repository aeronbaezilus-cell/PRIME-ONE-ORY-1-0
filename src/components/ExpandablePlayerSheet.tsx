import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Repeat1,
  Shuffle,
  Heart,
  Volume2,
  VolumeX,
  Sliders,
  Moon,
  FileText,
  SunMedium,
  Gauge,
  Disc,
  Palette,
  Maximize2,
  Image as ImageIcon,
  X,
  Tag,
} from 'lucide-react';
import { Track, PlaybackMode } from '../types/music';
import { DEFAULT_DIY_STYLE, DiyPlayerStyle } from '../types/themeLandscape';
import { audioEngine, triggerHaptic } from '../services/audioEngine';
import { WaveformPreview } from './WaveformPreview';
import { useSpringDriver, PointerVelocityTracker } from '../hooks/useSpringPhysics';

interface ExpandablePlayerSheetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  track: Track | null;
  isPlaying: boolean;
  playbackMode: PlaybackMode;
  isShuffle: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleRepeat: () => void;
  onToggleShuffle: () => void;
  onToggleFavorite: (trackId: string) => void;
  onOpenEQ: () => void;
  onOpenSleepTimer: () => void;
  onOpenWallpaper?: () => void;
  onEditTags?: (track: Track) => void;
  useAlbumArtBackground?: boolean;
  onToggleSongArtBackground?: () => void;
  diyStyle?: DiyPlayerStyle;
  accentHex?: string;
}

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];
const COLLAPSED_BAR_HEIGHT = 78;

/**
 * Unified GPU Gesture-Driven Mini Player <-> Bottom Sheet <-> Full-Screen Player.
 * Powered strictly by Pointer Events, CSS touch-action, transform: translate3d / scale / opacity,
 * will-change: transform, requestAnimationFrame damped springs, velocity-based snapping,
 * interruptible gestures, and live cover-art Container Transform.
 */
export const ExpandablePlayerSheet: React.FC<ExpandablePlayerSheetProps> = React.memo(({
  isOpen,
  onOpenChange,
  track,
  isPlaying,
  playbackMode,
  isShuffle,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleRepeat,
  onToggleShuffle,
  onToggleFavorite,
  onOpenEQ,
  onOpenSleepTimer,
  onOpenWallpaper,
  onEditTags,
  useAlbumArtBackground = false,
  onToggleSongArtBackground,
  diyStyle,
  accentHex = '#38bdf8',
}) => {
  const diy = { ...DEFAULT_DIY_STYLE, ...(diyStyle || {}) };
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isSeeking, setIsSeeking] = useState(false);
  const [seekVal, setSeekVal] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [speed, setSpeed] = useState(1.0);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [vinylSpin, setVinylSpin] = useState(diy.heroArtMode === 'vinyl');
  const [showOriginalArtModal, setShowOriginalArtModal] = useState(false);

  useEffect(() => {
    setVinylSpin(diy.heroArtMode === 'vinyl');
  }, [diy.heroArtMode]);

  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  // GPU-composited DOM refs
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetBgRef = useRef<HTMLDivElement | null>(null);
  const miniBarRef = useRef<HTMLDivElement | null>(null);
  const miniProgressBarRef = useRef<HTMLDivElement | null>(null);
  const miniCoverAnchorRef = useRef<HTMLDivElement | null>(null);
  const topHeaderRef = useRef<HTMLDivElement | null>(null);
  const heroCoverSlotRef = useRef<HTMLDivElement | null>(null);
  const modeSwitcherRef = useRef<HTMLDivElement | null>(null);
  const sharedCoverRef = useRef<HTMLDivElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const controlsGroupRef = useRef<HTMLDivElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const vinylOverlayRef = useRef<HTMLDivElement | null>(null);

  // Pre-measured layout vectors (measured at rest relative to sheetRef)
  const metricsRef = useRef({
    travelY: 640,
    miniCx: 40,
    miniCy: 38,
    heroCx: 200,
    heroCy: 240,
    heroSize: 280,
    minScale: 0.16,
  });

  const dragRef = useRef({
    active: false,
    pointerId: -1,
    startY: 0,
    startX: 0,
    startProgress: 0,
    moved: false,
    allowScrollFirst: false,
  });

  const velocityTrackerRef = useRef(new PointerVelocityTracker());
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const measureGeometry = useCallback(() => {
    const vh = window.innerHeight || 800;
    const travelY = Math.max(240, vh - COLLAPSED_BAR_HEIGHT);
    const sheetEl = sheetRef.current;
    const miniAnchor = miniCoverAnchorRef.current;
    const heroSlot = heroCoverSlotRef.current;

    if (sheetEl && miniAnchor && heroSlot) {
      const sRect = sheetEl.getBoundingClientRect();
      const mRect = miniAnchor.getBoundingClientRect();
      const hRect = heroSlot.getBoundingClientRect();

      if (mRect.width > 0 && hRect.width > 0) {
        const heroSize = Math.round(hRect.width);
        const miniCx = mRect.left - sRect.left + mRect.width / 2;
        const miniCy = mRect.top - sRect.top + mRect.height / 2;
        const heroCx = hRect.left - sRect.left + hRect.width / 2;
        const heroCy = hRect.top - sRect.top + hRect.height / 2;

        metricsRef.current = {
          travelY,
          miniCx,
          miniCy,
          heroCx,
          heroCy,
          heroSize,
          minScale: Math.max(0.08, mRect.width / heroSize),
        };

        if (sharedCoverRef.current) {
          sharedCoverRef.current.style.width = `${heroSize}px`;
          sharedCoverRef.current.style.height = `${heroSize}px`;
        }
        return;
      }
    }
    metricsRef.current.travelY = travelY;
  }, []);

  const applyProgress = useCallback((rawP: number) => {
    // Allow subtle damped rubber-band at ends while clamping visuals cleanly
    const p = Math.max(-0.03, Math.min(1.02, rawP));
    const clamped = Math.max(0, Math.min(1, p));
    const m = metricsRef.current;
    const translateY = (1 - p) * m.travelY;

    const isVisibleSheet = clamped > 0.001;
    if (sheetRef.current) {
      sheetRef.current.style.transform = `translate3d(0, ${translateY.toFixed(2)}px, 0)`;
    }
    if (backdropRef.current) {
      backdropRef.current.style.opacity = String(Math.min(1, clamped * 1.15));
      backdropRef.current.style.pointerEvents = clamped > 0.15 ? 'auto' : 'none';
      backdropRef.current.style.visibility = isVisibleSheet ? 'visible' : 'hidden';
    }
    if (sheetBgRef.current) {
      sheetBgRef.current.style.opacity = String(Math.max(0, Math.min(1, clamped * 1.4)));
      sheetBgRef.current.style.visibility = isVisibleSheet ? 'visible' : 'hidden';
    }
    if (miniBarRef.current) {
      const miniOpacity = Math.max(0, 1 - clamped * 4.2);
      miniBarRef.current.style.opacity = String(miniOpacity);
      miniBarRef.current.style.pointerEvents = clamped < 0.25 ? 'auto' : 'none';
      miniBarRef.current.style.visibility = miniOpacity > 0.005 ? 'visible' : 'hidden';
    }

    const fullOpacity = Math.max(0, Math.min(1, (clamped - 0.12) / 0.48));
    const fullVisible = fullOpacity > 0.005 ? 'visible' : 'hidden';
    if (topHeaderRef.current) {
      topHeaderRef.current.style.opacity = String(fullOpacity);
      topHeaderRef.current.style.pointerEvents = clamped > 0.3 ? 'auto' : 'none';
      topHeaderRef.current.style.visibility = fullVisible;
    }
    if (modeSwitcherRef.current) {
      modeSwitcherRef.current.style.opacity = String(fullOpacity);
      modeSwitcherRef.current.style.pointerEvents = clamped > 0.35 ? 'auto' : 'none';
      modeSwitcherRef.current.style.visibility = fullVisible;
    }
    if (controlsGroupRef.current) {
      controlsGroupRef.current.style.opacity = String(fullOpacity);
      controlsGroupRef.current.style.pointerEvents = clamped > 0.35 ? 'auto' : 'none';
      controlsGroupRef.current.style.visibility = fullVisible;
    }
    if (haloRef.current) {
      haloRef.current.style.opacity = String(0.5 * fullOpacity);
    }
    if (vinylOverlayRef.current) {
      vinylOverlayRef.current.style.opacity = String(Math.max(0, (clamped - 0.6) * 2.5));
    }

    // Shared Element Container Transform on Cover Art (100% GPU translate3d + scale, unclipped)
    if (sharedCoverRef.current) {
      const covP = clamped;
      const cx = m.miniCx + (m.heroCx - m.miniCx) * covP;
      const cy = m.miniCy + (m.heroCy - m.miniCy) * covP;
      const tx = cx - m.heroSize / 2;
      const ty = cy - m.heroSize / 2;
      const s = m.minScale + (1 - m.minScale) * covP;
      sharedCoverRef.current.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${s.toFixed(4)})`;
      sharedCoverRef.current.style.pointerEvents = clamped > 0.5 ? 'auto' : 'none';
    }
  }, []);

  const spring = useSpringDriver({
    initialValue: isOpen ? 1 : 0,
    defaultConfig: { stiffness: 360, damping: 34, mass: 1 },
    onUpdate: (val) => applyProgress(val),
    onRest: (finalVal) => {
      const nextOpen = finalVal >= 0.5;
      if (nextOpen !== isOpenRef.current) {
        onOpenChangeRef.current(nextOpen);
      }
      measureGeometry();
    },
  });

  // Synchronously apply resting GPU transforms before paint and re-measure on resize/vinyl toggle (NOT scroll)
  useLayoutEffect(() => {
    measureGeometry();
    applyProgress(spring.getValue());

    const ro = new ResizeObserver(() => {
      measureGeometry();
      applyProgress(spring.getValue());
    });
    if (sheetRef.current) ro.observe(sheetRef.current);
    if (heroCoverSlotRef.current) ro.observe(heroCoverSlotRef.current);
    window.addEventListener('resize', measureGeometry, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measureGeometry);
    };
  }, [track?.id, showLyrics, vinylSpin, measureGeometry, applyProgress, spring]);

  // Synchronize external isOpen prop changes (e.g. clicking PlayCircle tab in top bar or Back arrow)
  useEffect(() => {
    if (dragRef.current.active) return;
    const target = isOpen ? 1 : 0;
    if (Math.abs(spring.getTarget() - target) > 0.01) {
      measureGeometry();
      spring.animateTo(target, spring.getVelocity());
    }
  }, [isOpen, measureGeometry, spring]);

  // Playback polling: zero React re-renders when collapsed (direct GPU scaleX), active polling only while playing
  useEffect(() => {
    if (!track) return;

    const syncOnce = () => {
      const cur = audioEngine.getCurrentTime();
      const dur = audioEngine.getDuration();
      const ratio = dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0;

      if (miniProgressBarRef.current) {
        miniProgressBarRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
      }
      if (isOpen && !isSeeking) {
        setCurrentTime(cur);
        setDuration(dur);
      }
    };

    syncOnce();

    if (!isPlaying) return;
    const interval = setInterval(syncOnce, isOpen ? 250 : 500);
    return () => clearInterval(interval);
  }, [track, isOpen, isPlaying, isSeeking]);

  // Keyboard Escape to minimize when expanded
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onOpenChange]);

  const toggleWakeLock = async () => {
    triggerHaptic(20);
    if ('wakeLock' in navigator) {
      try {
        if (!wakeLockActive) {
          const lock = await navigator.wakeLock.request('screen');
          wakeLockRef.current = lock;
          setWakeLockActive(true);
          lock.addEventListener('release', () => setWakeLockActive(false));
        } else if (wakeLockRef.current) {
          await wakeLockRef.current.release();
          wakeLockRef.current = null;
          setWakeLockActive(false);
        }
      } catch (e) {
        console.warn('Wake Lock request:', e);
      }
    }
  };

  const handleSeekChange = (val: number) => {
    setIsSeeking(true);
    setSeekVal(val);
  };

  const handleSeekCommit = () => {
    setIsSeeking(false);
    audioEngine.seek(seekVal);
    setCurrentTime(seekVal);
  };

  const handleSpeedSelect = (val: number) => {
    triggerHaptic(15);
    setSpeed(val);
    audioEngine.setPlaybackRate(val);
    setShowSpeedMenu(false);
  };

  const handleToggleMute = () => {
    triggerHaptic(15);
    if (isMuted) {
      audioEngine.setVolume(volume);
      setIsMuted(false);
    } else {
      audioEngine.setVolume(0);
      setIsMuted(true);
    }
  };

  const formatTime = (secs: number) => {
    if (Number.isNaN(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const parsedLyrics = React.useMemo(() => {
    if (!track?.lyrics) return [];
    const lines = track.lyrics.split('\n');
    return lines
      .map((line) => {
        const match = line.match(/\[(\d{2}):(\d{2}\.?\d*)\](.*)/);
        if (match) {
          const minutes = parseInt(match[1], 10);
          const seconds = parseFloat(match[2]);
          return { time: minutes * 60 + seconds, text: match[3].trim() };
        }
        return { time: 0, text: line.trim() };
      })
      .filter((l) => l.text.length > 0);
  }, [track?.lyrics]);

  // Unified Pointer Events drag controller (interruptible, direct manipulation, velocity snapping)
  const beginDrag = (e: React.PointerEvent<HTMLElement>, allowScrollCheck: boolean) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, a, [data-no-drag]')) {
      return;
    }

    measureGeometry();
    const currentP = spring.getValue();
    // Interrupt running spring immediately on finger contact!
    spring.setImmediate(currentP);

    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      startX: e.clientX,
      startProgress: currentP,
      moved: false,
      allowScrollFirst: allowScrollCheck,
    };
    velocityTrackerRef.current.reset(currentP);
  };

  const handleSheetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;

    const dy = e.clientY - d.startY;
    const dx = e.clientX - d.startX;

    if (!d.moved) {
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      // If user is swiping horizontally more than vertically, cancel sheet drag
      if (Math.abs(dx) > Math.abs(dy) * 1.15) {
        d.active = false;
        return;
      }
      // Inside expanded scroll area: let internal list scroll unless already at top & dragging down
      if (d.allowScrollFirst && scrollBodyRef.current) {
        const scTop = scrollBodyRef.current.scrollTop;
        if (scTop > 2 || dy < 0) {
          d.active = false;
          return;
        }
      }
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }

    const travel = Math.max(220, metricsRef.current.travelY);
    const deltaP = -dy / travel; // Drag UP = negative dy = positive deltaProgress
    let nextP = d.startProgress + deltaP;

    // Gentle rubber-band resistance past [0..1]
    if (nextP < 0) nextP *= 0.25;
    if (nextP > 1) nextP = 1 + (nextP - 1) * 0.22;

    velocityTrackerRef.current.addSample(nextP);
    spring.setImmediate(nextP);
  };

  const handleSheetPointerEnd = (e: React.PointerEvent<HTMLDivElement>, wasTapOnMini: boolean) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    d.active = false;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (!d.moved) {
      if (wasTapOnMini && d.startProgress < 0.3) {
        triggerHaptic(12);
        onOpenChange(true);
        spring.animateTo(1);
      } else {
        // Restore target cleanly after accidental tap interruption during flight
        spring.animateTo(isOpen ? 1 : 0);
      }
      return;
    }

    const p = spring.getValue();
    const vel = velocityTrackerRef.current.getVelocity(); // progress units / sec

    let target: 0 | 1;
    if (vel > 0.65) {
      target = 1; // Fast upward flick -> expand
    } else if (vel < -0.65) {
      target = 0; // Fast downward flick -> minimize
    } else {
      // Velocity-projected threshold check
      target = p + vel * 0.14 >= 0.45 ? 1 : 0;
    }

    triggerHaptic(12);
    onOpenChange(target === 1);
    spring.animateTo(target, vel);
  };

  if (!track) return null;

  const progressPercent = duration > 0 ? ((isSeeking ? seekVal : currentTime) / duration) * 100 : 0;

  const miniContainerRadius =
    diy.widgetStyle === 'floating-pill'
      ? 'rounded-full px-3.5'
      : diy.widgetStyle === 'minimal-slim'
      ? 'rounded-xl px-2.5'
      : 'rounded-2xl px-2.5';

  const miniSurfaceStyle: React.CSSProperties = {
    backgroundColor:
      diy.customSurfaceHex ||
      (diy.screenStyle === 'amoled-black' ? '#000000' : 'rgba(9, 14, 26, 0.78)'),
    backdropFilter: 'blur(20px)',
    WebkitBackdropFilter: 'blur(20px)',
    opacity: diy.widgetOpacity,
    borderColor:
      diy.widgetStyle === 'glass-card' || diy.screenStyle === 'neon-hud'
        ? `${accentHex}75`
        : diy.screenStyle === 'comic-panel'
        ? '#000000'
        : diy.screenStyle === 'borderless-air'
        ? 'transparent'
        : 'rgba(255, 255, 255, 0.14)',
    borderWidth: diy.screenStyle === 'comic-panel' ? '2px' : undefined,
    boxShadow:
      diy.screenStyle === 'comic-panel'
        ? '3px 3px 0px #000000'
        : diy.widgetStyle === 'glass-card'
        ? `0 12px 30px ${accentHex}30`
        : '0 10px 30px rgba(0, 0, 0, 0.45)',
  };

  const miniAnchorShapeClass =
    diy.widgetArtShape === 'circle' || diy.widgetStyle === 'vinyl-dock'
      ? 'rounded-full'
      : diy.widgetArtShape === 'square'
      ? 'rounded-md'
      : 'rounded-xl';

  const sharedCoverShapeClass = vinylSpin
    ? 'rounded-full border-4 border-white/20'
    : !isOpen && diy.widgetArtShape === 'circle'
    ? 'rounded-full border border-white/20'
    : !isOpen && diy.widgetArtShape === 'square'
    ? 'rounded-lg border border-white/20'
    : diy.heroArtMode === 'framed'
    ? 'rounded-xl hd-artwork-frame'
    : 'rounded-2xl border border-white/15 shadow-2xl';

  return (
    <>
      {/* Dimmed Scrim behind sliding sheet */}
      <div
        ref={backdropRef}
        style={{ willChange: 'opacity', visibility: 'hidden' }}
        onClick={() => onOpenChange(false)}
        className="fixed inset-0 z-30 bg-black/75"
      />

      {/* Unified GPU Sliding Sheet (`translate3d` + `will-change: transform`) */}
      <div
        ref={sheetRef}
        style={{
          willChange: 'transform',
          pointerEvents: 'none',
        }}
        onPointerMove={handleSheetPointerMove}
        onPointerUp={(e) => handleSheetPointerEnd(e, spring.getValue() < 0.25)}
        onPointerCancel={(e) => handleSheetPointerEnd(e, false)}
        className="fixed inset-0 z-40 flex flex-col overflow-visible"
      >
        {/* Fullscreen Sheet Surface Background: Renders crisp HD song cover art directly behind controls */}
        <div
          ref={sheetBgRef}
          style={{
            willChange: 'opacity',
            visibility: 'hidden',
            backgroundColor:
              diy.customSurfaceHex ||
              (diy.screenStyle === 'amoled-black' ? '#000000' : '#050811'),
          }}
          className="absolute inset-0 pointer-events-none overflow-hidden"
        >
          {useAlbumArtBackground && track.coverUrl ? (
            <>
              <img
                src={track.coverUrl}
                alt=""
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(to bottom, rgba(6, 10, 19, 0.42) 0%, rgba(6, 10, 19, 0.58) 52%, rgba(4, 7, 14, 0.88) 100%)',
                }}
              />
            </>
          ) : (
            <div
              className="w-full h-full"
              style={{
                background:
                  diy.screenStyle === 'amoled-black'
                    ? 'rgba(0,0,0,0.88)'
                    : 'rgba(6, 10, 19, 0.72)',
                backdropFilter: 'blur(20px)',
                WebkitBackdropFilter: 'blur(20px)',
              }}
            />
          )}
        </div>

        {/* DOCKED MINI PLAYER BAR (Anchored at top of sheet = resting at bottom when collapsed!) */}
        <div
          ref={miniBarRef}
          style={{
            height: COLLAPSED_BAR_HEIGHT,
            willChange: 'opacity',
            touchAction: 'none',
          }}
          onPointerDown={(e) => beginDrag(e, false)}
          className={`absolute top-0 left-0 right-0 z-20 pb-2 pt-1 w-full max-w-[1920px] mx-auto ${
            diy.widgetStyle === 'floating-pill' ? 'px-4 lg:px-10' : 'px-3 lg:px-10'
          }`}
        >
          <div
            style={miniSurfaceStyle}
            className={`relative group w-full h-full border ${miniContainerRadius} shadow-xl flex items-center justify-between cursor-grab active:cursor-grabbing`}
          >
            {/* Subtle Bottom-Sheet Drag Pill Hint */}
            <div className="absolute top-1 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-white/30 pointer-events-none" />

            {/* Top Playback Progress Line (GPU scaleX, zero layout recalc) */}
            {diy.widgetShowProgress && (
              <div className="absolute top-0 left-2 right-2 h-1 bg-black/55 rounded-t-2xl overflow-hidden pointer-events-none">
                <div
                  ref={miniProgressBarRef}
                  className="h-full w-full"
                  style={{
                    transform: 'scaleX(0)',
                    transformOrigin: 'left center',
                    willChange: 'transform',
                    backgroundColor: accentHex,
                  }}
                />
              </div>
            )}

            {/* Left Zone: Shared-Element Spacer + Track Info */}
            <div className="flex items-center gap-3 min-w-0 pr-2">
              <div
                ref={miniCoverAnchorRef}
                className={`w-11 h-11 ${miniAnchorShapeClass} flex-shrink-0 border border-white/15 bg-slate-900`}
              />

              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-slate-100 truncate transition-colors">
                  {track.title}
                </div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                  {track.artist}
                </div>
              </div>
            </div>

            {/* Right Zone: Playback Buttons (excluded from swipe capture) */}
            <div className="flex items-center gap-1" data-no-drag>
              {diy.widgetShowFavorite && (
                <button
                  type="button"
                  data-no-drag
                  onClick={() => {
                    triggerHaptic(15);
                    onToggleFavorite(track.id);
                  }}
                  className={`prime-icon-btn p-2 rounded-full transition active:scale-90 min-w-[38px] min-h-[38px] flex items-center justify-center ${
                    track.isFavorite ? 'text-rose-400' : 'text-slate-400 hover:text-white'
                  }`}
                  aria-label="Favorite track"
                >
                  <Heart className={`w-4 h-4 ${track.isFavorite ? 'fill-current' : ''}`} />
                </button>
              )}

              <button
                type="button"
                data-no-drag
                onClick={() => {
                  triggerHaptic(20);
                  onTogglePlay();
                }}
                style={{
                  borderColor: accentHex,
                  backgroundColor: accentHex,
                  boxShadow: `0 4px 16px ${accentHex}55`,
                }}
                className="prime-icon-btn p-2.5 rounded-full border text-slate-950 hover:brightness-110 active:scale-90 transition min-w-[40px] min-h-[40px] flex items-center justify-center"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                data-no-drag
                onClick={() => {
                  triggerHaptic(15);
                  onNext();
                }}
                className="prime-icon-btn p-2 rounded-full text-slate-300 hover:text-white active:scale-90 transition min-w-[40px] min-h-[40px] flex items-center justify-center"
                aria-label="Next track"
              >
                <SkipForward className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>

        {/* PERSISTENT UNCLIPPED SHARED COVER ART LAYER (Container Transform: translate3d + scale) */}
        <div
          ref={sharedCoverRef}
          onPointerDown={(e) => beginDrag(e, false)}
          onClick={() => {
            if (spring.getValue() > 0.6 && !dragRef.current.moved) {
              setShowOriginalArtModal(true);
            }
          }}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            willChange: 'transform',
            transformOrigin: 'center center',
            zIndex: 35,
            touchAction: 'none',
          }}
          className={`group overflow-hidden shadow-2xl flex items-center justify-center cursor-grab active:cursor-grabbing select-none ${sharedCoverShapeClass}`}
          title="Swipe down to minimize or tap to inspect original art"
        >
          <img
            src={track.coverUrl || './icon.svg'}
            alt={track.title}
            decoding="async"
            referrerPolicy="no-referrer"
            className={`w-full h-full object-cover pointer-events-none ${
              (vinylSpin || (!isOpen && diy.widgetStyle === 'vinyl-dock')) && isPlaying
                ? 'animate-spin-slow'
                : ''
            }`}
          />

          {vinylSpin && (
            <div
              ref={vinylOverlayRef}
              className="absolute inset-0 flex items-center justify-center pointer-events-none"
            >
              <div className="w-20 h-20 rounded-full border-4 border-white/20 bg-slate-950/90 flex items-center justify-center shadow-inner">
                <div
                  className="w-6 h-6 rounded-full shadow-lg"
                  style={{ backgroundColor: accentHex }}
                />
              </div>
            </div>
          )}

          {!vinylSpin && (
            <div className="absolute bottom-2.5 right-2.5 px-2 py-1 rounded-lg bg-black/75 border border-white/20 text-[10px] text-slate-100 font-medium flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
              <Maximize2 className="w-3 h-3 text-cyan-400" />
              <span>Original Art</span>
            </div>
          )}
        </div>

        {/* FULL-SCREEN NOW PLAYING CONTENT */}
        <div
          style={{ touchAction: 'pan-y' }}
          onPointerDown={(e) => beginDrag(e, true)}
          className="relative z-10 flex-1 flex flex-col overflow-hidden pb-safe pt-safe"
        >
          {/* Top Drag Handle + App Bar */}
          <div
            ref={topHeaderRef}
            style={{
              willChange: 'opacity',
              visibility: 'hidden',
              touchAction: 'none',
            }}
            onPointerDown={(e) => beginDrag(e, false)}
            className="flex flex-col border-b border-white/10 bg-slate-950/55 backdrop-blur-xl cursor-grab active:cursor-grabbing"
          >
            {/* Bottom Sheet Top Pill Handle */}
            <div className="pt-2 pb-0.5 flex justify-center">
              <div className="w-10 h-1 rounded-full bg-white/30" />
            </div>

            <div className="flex items-center justify-between px-5 lg:px-10 py-2.5 w-full max-w-[1920px] mx-auto">
              <button
                type="button"
                data-no-drag
                onClick={() => {
                  triggerHaptic(15);
                  onOpenChange(false);
                }}
                className="p-2 -ml-2 rounded-full hover:bg-white/10 active:scale-95 transition min-w-[44px] min-h-[44px] flex items-center justify-center"
                aria-label="Minimize player"
              >
                <ChevronDown className="w-6 h-6 text-slate-200" />
              </button>

              <div className="text-center min-w-0 px-2">
                <div className="text-[12px] lg:text-sm font-bold tracking-wide text-slate-100 truncate">
                  {track.album || 'Now Playing'}
                </div>
                <div className="text-[11px] text-slate-400 max-w-[180px] lg:max-w-md truncate">
                  {track.genre || 'Prime One Audio'}
                </div>
              </div>

              <div className="flex items-center gap-1" data-no-drag>
                {onToggleSongArtBackground && (
                  <button
                    type="button"
                    data-no-drag
                    onClick={() => {
                      triggerHaptic(15);
                      onToggleSongArtBackground();
                    }}
                    className={`p-2 rounded-full transition min-w-[38px] min-h-[38px] flex items-center justify-center ${
                      useAlbumArtBackground
                        ? 'text-cyan-200 bg-cyan-500/20 ring-1 ring-cyan-400/70'
                        : 'text-slate-300 hover:text-white bg-white/5'
                    }`}
                    title={
                      useAlbumArtBackground
                        ? 'Background: Song Original Art (HD)'
                        : 'Background: Theme Wallpaper'
                    }
                  >
                    <Disc className="w-5 h-5 text-cyan-400" />
                  </button>
                )}

                {onEditTags && (
                  <button
                    type="button"
                    data-no-drag
                    onClick={() => {
                      triggerHaptic(15);
                      onEditTags(track);
                    }}
                    className="p-2 rounded-full text-slate-300 hover:text-white transition min-w-[38px] min-h-[38px] flex items-center justify-center"
                    title="Edit Tags & Google Photos Cover Art"
                  >
                    <Tag className="w-5 h-5" />
                  </button>
                )}

                {onOpenWallpaper && (
                  <button
                    type="button"
                    data-no-drag
                    onClick={() => {
                      triggerHaptic(15);
                      onOpenWallpaper();
                    }}
                    className="p-2 rounded-full text-slate-300 hover:text-white transition min-w-[38px] min-h-[38px] flex items-center justify-center"
                    title="Change Player Wallpaper & Theme"
                  >
                    <Palette className="w-5 h-5" />
                  </button>
                )}

                <button
                  type="button"
                  data-no-drag
                  onClick={toggleWakeLock}
                  className={`p-2 -mr-1 rounded-full transition min-w-[38px] min-h-[38px] flex items-center justify-center ${
                    wakeLockActive
                      ? 'text-cyan-300 bg-cyan-500/15'
                      : 'text-slate-300 hover:text-white'
                  }`}
                  title={wakeLockActive ? 'Screen will stay awake' : 'Enable Keep Screen Awake'}
                >
                  <SunMedium className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>

          {/* Expanded Scrollable Center Body (16:9 Full-HD Widescreen 2-Column PC Stage) */}
          <div
            ref={scrollBodyRef}
            style={{ touchAction: 'pan-y' }}
            className="flex-1 overflow-y-auto overflow-x-visible flex flex-col lg:grid lg:grid-cols-[minmax(360px,480px)_minmax(440px,740px)] lg:content-center items-center justify-between lg:justify-center lg:gap-12 xl:gap-20 px-6 lg:px-12 py-3 lg:py-8 max-w-md lg:max-w-[1680px] mx-auto w-full"
          >
            {/* Controls Top / Left Stage: Mode Switcher + Hero Cover Target Slot */}
            <div className="w-full flex flex-col items-center">
              <div
                ref={modeSwitcherRef}
                style={{ willChange: 'opacity', visibility: 'hidden' }}
                className="flex items-center justify-between w-full max-w-[310px] lg:max-w-[460px] mb-2 lg:mb-3 px-1"
              >
                <div
                  className="glass-panel flex items-center gap-1 p-1 rounded-xl text-[11px]"
                  data-no-drag
                >
                  <button
                    type="button"
                    data-no-drag
                    onClick={() => {
                      triggerHaptic(10);
                      setVinylSpin(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg font-bold transition flex items-center gap-1 ${
                      !vinylSpin
                        ? 'glass-panel-active text-cyan-200'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <ImageIcon className="w-3 h-3" />
                    <span>Original Art</span>
                  </button>
                  <button
                    type="button"
                    data-no-drag
                    onClick={() => {
                      triggerHaptic(10);
                      setVinylSpin(true);
                    }}
                    className={`px-2.5 py-1 rounded-lg font-bold transition flex items-center gap-1 ${
                      vinylSpin
                        ? 'glass-panel-active text-cyan-200'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Disc className="w-3 h-3" />
                    <span>Vinyl</span>
                  </button>
                </div>

                <button
                  type="button"
                  data-no-drag
                  onClick={() => {
                    triggerHaptic(15);
                    setShowOriginalArtModal(true);
                  }}
                  className="glass-btn flex items-center gap-1 text-[11px] font-bold text-slate-200 px-2.5 py-1 rounded-xl transition"
                  title="Inspect Song Original Artwork"
                >
                  <Maximize2 className="w-3 h-3 text-cyan-400" />
                  <span>View Art</span>
                </button>
              </div>

              {/* HERO COVER TARGET SLOT (Measured anchor for unclipped sharedCoverRef) */}
              <div
                ref={heroCoverSlotRef}
                className="relative w-full aspect-square max-w-[300px] lg:max-w-[420px] xl:max-w-[460px] my-2 flex items-center justify-center pointer-events-none"
              >
                {/* Ambient Halo behind hero cover */}
                <div
                  ref={haloRef}
                  className={`absolute -inset-6 rounded-full pointer-events-none ${
                    diy.heroArtMode === 'aurora-halo' ? 'scale-110' : ''
                  }`}
                  style={{
                    background: `radial-gradient(circle, ${accentHex}40 0%, transparent 68%)`,
                    willChange: 'opacity',
                  }}
                />
              </div>
            </div>

            {/* EXPANDED CONTROLS GROUP (Right PC Column) */}
            <div
              ref={controlsGroupRef}
              style={{
                willChange: 'opacity',
                visibility: 'hidden',
              }}
              className="w-full flex flex-col items-center lg:p-6 lg:rounded-2xl lg:glass-panel"
            >
              {/* Title & Favorite */}
              <div className="w-full mt-2 lg:mt-0 flex items-center justify-between">
                <div className="flex-1 min-w-0 pr-4">
                  <h1 className="text-xl lg:text-3xl font-bold text-white truncate tracking-tight">
                    {track.title}
                  </h1>
                  <p className="text-sm lg:text-base font-medium text-slate-300 truncate mt-0.5 lg:mt-1">
                    {track.artist}
                  </p>
                </div>

                <button
                  type="button"
                  data-no-drag
                  onClick={() => {
                    triggerHaptic(20);
                    onToggleFavorite(track.id);
                  }}
                  className={`prime-icon-btn p-2.5 rounded-full transition active:scale-90 min-w-[44px] min-h-[44px] flex items-center justify-center ${
                    track.isFavorite
                      ? 'glass-panel-active text-rose-400'
                      : 'glass-btn text-slate-300 hover:text-white'
                  }`}
                  aria-label="Favorite"
                >
                  <Heart className={`w-5 h-5 ${track.isFavorite ? 'fill-current' : ''}`} />
                </button>
              </div>

              {/* WaveformPreview & Range Seeker */}
              <div className="w-full mt-4" data-no-drag>
                <div className="mb-2 px-1">
                  <WaveformPreview
                    waveform={track.waveform}
                    seed={track.id + track.title}
                    progress={duration > 0 ? (isSeeking ? seekVal : currentTime) / duration : 0}
                    isCurrent={true}
                    isPlaying={isPlaying}
                    barCount={44}
                    height={28}
                    showDensityBadge={true}
                    onSeek={(ratio) => {
                      const target = ratio * (duration || track.duration || 1);
                      handleSeekChange(target);
                      handleSeekCommit();
                    }}
                  />
                </div>

                <div className="relative w-full h-5 flex items-center group cursor-pointer">
                  <input
                    type="range"
                    min={0}
                    max={duration || 100}
                    step={0.5}
                    value={isSeeking ? seekVal : currentTime}
                    onChange={(e) => handleSeekChange(Number(e.target.value))}
                    onMouseUp={handleSeekCommit}
                    onTouchEnd={handleSeekCommit}
                    aria-label="Seek audio position"
                    className="w-full h-1.5 bg-white/15 rounded-lg appearance-none cursor-pointer"
                  />
                </div>

                <div className="flex items-center justify-between text-xs font-mono text-slate-300 mt-1 tabular-nums">
                  <span>{formatTime(isSeeking ? seekVal : currentTime)}</span>
                  <span className="text-[10px] text-slate-400 font-sans font-medium">
                    Audio density · {Math.round(progressPercent)}%
                  </span>
                  <span>{formatTime(duration)}</span>
                </div>
              </div>

              {/* Primary Playback Transport */}
              <div className="w-full mt-4 flex items-center justify-between px-2" data-no-drag>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    onToggleShuffle();
                  }}
                  style={isShuffle ? { color: accentHex } : undefined}
                  className={`prime-icon-btn w-11 h-11 rounded-full flex items-center justify-center transition ${
                    isShuffle
                      ? 'glass-panel-active text-cyan-200'
                      : 'glass-btn text-slate-300 hover:text-white'
                  }`}
                  title="Shuffle"
                >
                  <Shuffle className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    onPrev();
                  }}
                  className="prime-icon-btn glass-btn w-12 h-12 rounded-full text-slate-200 hover:text-white active:scale-90 transition flex items-center justify-center"
                  aria-label="Previous track"
                >
                  <SkipBack className="w-6 h-6 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(25);
                    onTogglePlay();
                  }}
                  style={{
                    backgroundColor: accentHex,
                    borderColor: accentHex,
                    boxShadow: `0 0 26px ${accentHex}66`,
                  }}
                  className="prime-icon-btn w-16 h-16 rounded-full border-2 text-slate-950 flex items-center justify-center active:scale-95 transition hover:scale-105"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? (
                    <Pause className="w-7 h-7 fill-current" />
                  ) : (
                    <Play className="w-7 h-7 fill-current ml-1" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    onNext();
                  }}
                  className="glass-btn w-12 h-12 rounded-full text-slate-200 hover:text-white active:scale-90 transition flex items-center justify-center"
                  aria-label="Next track"
                >
                  <SkipForward className="w-6 h-6 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    onToggleRepeat();
                  }}
                  className={`w-11 h-11 rounded-full transition flex items-center justify-center ${
                    playbackMode !== 'off'
                      ? 'glass-panel-active text-cyan-200'
                      : 'glass-btn text-slate-300 hover:text-white'
                  }`}
                  title={`Repeat: ${playbackMode}`}
                >
                  {playbackMode === 'repeat-one' ? (
                    <Repeat1 className="w-5 h-5" />
                  ) : (
                    <Repeat className="w-5 h-5" />
                  )}
                </button>
              </div>

              {/* Audio Utility Toolbelt */}
              <div
                className="w-full mt-5 pt-4 border-t border-white/10 flex items-center justify-around"
                data-no-drag
              >
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    onOpenEQ();
                  }}
                  className="flex flex-col items-center gap-1.5 text-slate-300 hover:text-white transition min-w-[52px]"
                >
                  <span className="glass-btn w-10 h-10 rounded-xl flex items-center justify-center">
                    <Sliders className="w-4 h-4 text-cyan-400" />
                  </span>
                  <span className="text-[10px] font-medium">EQ &amp; FX</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    onOpenSleepTimer();
                  }}
                  className="flex flex-col items-center gap-1.5 text-slate-300 hover:text-white transition min-w-[52px]"
                >
                  <span className="glass-btn w-10 h-10 rounded-xl flex items-center justify-center">
                    <Moon className="w-4 h-4 text-cyan-400" />
                  </span>
                  <span className="text-[10px] font-medium">Sleep Timer</span>
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(10);
                      setShowSpeedMenu(!showSpeedMenu);
                    }}
                    className="flex flex-col items-center gap-1.5 text-slate-300 hover:text-white transition min-w-[52px]"
                  >
                    <span className="glass-btn w-10 h-10 rounded-xl flex items-center justify-center">
                      <Gauge className="w-4 h-4 text-cyan-400" />
                    </span>
                    <span className="text-[10px] font-mono tabular-nums">{speed}x Speed</span>
                  </button>

                  {showSpeedMenu && (
                    <div className="absolute bottom-14 left-1/2 -translate-x-1/2 glass-panel border border-white/15 rounded-xl p-1.5 shadow-2xl flex flex-col gap-1 z-50">
                      {SPEED_OPTIONS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => handleSpeedSelect(s)}
                          className={`px-3 py-1 rounded-lg text-xs font-mono transition text-left ${
                            speed === s
                              ? 'glass-panel-active text-cyan-200 font-bold'
                              : 'text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {s}x
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setShowLyrics(!showLyrics);
                  }}
                  className={`flex flex-col items-center gap-1.5 transition min-w-[52px] ${
                    showLyrics ? 'text-cyan-300' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <span
                    className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                      showLyrics ? 'glass-panel-active' : 'glass-btn'
                    }`}
                  >
                    <FileText className="w-4 h-4 text-cyan-400" />
                  </span>
                  <span className="text-[10px] font-medium">Lyrics</span>
                </button>
              </div>

              {/* Volume & Mute Row */}
              <div className="w-full mt-3 flex items-center gap-3 px-2" data-no-drag>
                <button
                  type="button"
                  onClick={handleToggleMute}
                  className="text-slate-400 hover:text-white transition p-1"
                  aria-label="Toggle mute"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setVolume(v);
                    setIsMuted(false);
                    audioEngine.setVolume(v);
                  }}
                  aria-label="Volume"
                  className="w-full h-1 bg-white/15 rounded-lg appearance-none cursor-pointer"
                />
              </div>

              {/* Expandable Synced Lyrics Sheet */}
              {showLyrics && (
                <div
                  data-no-drag
                  className="w-full mt-4 p-4 rounded-xl glass-panel max-h-48 lg:max-h-72 overflow-y-auto space-y-2 text-center"
                >
                  {parsedLyrics.length > 0 ? (
                    parsedLyrics.map((item, idx) => {
                      const isActive =
                        currentTime >= item.time &&
                        (idx === parsedLyrics.length - 1 ||
                          currentTime < parsedLyrics[idx + 1].time);
                      return (
                        <p
                          key={idx}
                          className={`text-xs transition-all duration-300 ${
                            isActive
                              ? 'text-cyan-300 font-bold text-sm scale-105'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {item.text}
                        </p>
                      );
                    })
                  ) : (
                    <p className="text-xs text-slate-400 italic">
                      No lyrics provided for this audio track.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Fullscreen Original Song Artwork Lightbox */}
      {showOriginalArtModal && (
        <div
          onClick={() => setShowOriginalArtModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 cursor-pointer select-none"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl glass-panel border border-white/15 p-5 shadow-2xl text-slate-100 flex flex-col items-center"
          >
            <div className="w-full flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <span className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                Original Song Artwork
              </span>
              <button
                type="button"
                onClick={() => setShowOriginalArtModal(false)}
                className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition"
                aria-label="Close artwork modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative w-full aspect-square rounded-xl overflow-hidden hd-artwork-frame bg-black">
              <img
                src={track.coverUrl || './icon.svg'}
                alt={track.title}
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="w-full mt-4 text-center">
              <h3 className="text-base font-bold text-white truncate">
                {track.title}
              </h3>
              <p className="text-xs text-cyan-300 font-semibold mt-0.5">{track.artist}</p>
              {track.album && <p className="text-[11px] text-slate-400 mt-0.5">{track.album}</p>}
            </div>

            <div className="w-full grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-white/10">
              {onToggleSongArtBackground && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    onToggleSongArtBackground();
                    setShowOriginalArtModal(false);
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                    useAlbumArtBackground
                      ? 'glass-panel-active text-cyan-200'
                      : 'glass-btn text-slate-200'
                  }`}
                >
                  <Disc className="w-3.5 h-3.5" />
                  <span>{useAlbumArtBackground ? 'Art is Background' : 'Set as Background'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowOriginalArtModal(false)}
                className="glass-panel-active py-2 px-3 rounded-xl text-cyan-200 text-xs font-bold active:scale-95 transition"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
});

ExpandablePlayerSheet.displayName = 'ExpandablePlayerSheet';
