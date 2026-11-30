/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Track } from '../types/music';
import { triggerHaptic } from '../services/audioEngine';

interface UseDragPickOptions {
  tracks: Track[];
}

export function useDragPick({ tracks }: UseDragPickOptions) {
  const [isPickMode, setIsPickMode] = useState(false);
  const [pickedIds, setPickedIds] = useState<Set<string>>(() => new Set());
  const [isDraggingPick, setIsDraggingPick] = useState(false);

  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;

  const pickedIdsRef = useRef(pickedIds);
  pickedIdsRef.current = pickedIds;

  const isPickModeRef = useRef(isPickMode);
  isPickModeRef.current = isPickMode;

  const dragActiveRef = useRef(false);
  const dragModeRef = useRef<'select' | 'deselect'>('select');
  const anchorIndexRef = useRef<number>(-1);
  const lastHoveredIndexRef = useRef<number>(-1);
  const preDragSetRef = useRef<Set<string>>(new Set());
  const pointerYRef = useRef<number>(0);
  const pointerXRef = useRef<number>(0);
  const scrollRafRef = useRef<number | null>(null);

  // Long-press state for entering drag-pick directly from normal list view
  const longPressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number; index: number; id: string } | null>(null);

  // Keep picked IDs pruned to tracks currently existing in the library/view if needed
  useEffect(() => {
    const validIds = new Set(tracks.map((t) => t.id));
    setPickedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [tracks]);

  const stopAutoScroll = useCallback(() => {
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
  }, []);

  const applyRangeToSelection = useCallback((currentIdx: number) => {
    const list = tracksRef.current;
    const anchor = anchorIndexRef.current;
    if (anchor < 0 || currentIdx < 0 || currentIdx >= list.length) return;
    if (currentIdx === lastHoveredIndexRef.current) return;

    lastHoveredIndexRef.current = currentIdx;
    const lo = Math.min(anchor, currentIdx);
    const hi = Math.max(anchor, currentIdx);

    const next = new Set(preDragSetRef.current);
    const mode = dragModeRef.current;
    for (let i = lo; i <= hi; i++) {
      const id = list[i]?.id;
      if (!id) continue;
      if (mode === 'select') {
        next.add(id);
      } else {
        next.delete(id);
      }
    }

    setPickedIds(next);
    triggerHaptic(6);
  }, []);

  const hitTestIndexAtPoint = useCallback((x: number, y: number): number => {
    const el = document.elementFromPoint(x, y);
    const card = el?.closest('[data-pick-index]') as HTMLElement | null;
    if (!card) return -1;
    const raw = card.dataset.pickIndex;
    if (raw === undefined) return -1;
    const idx = Number(raw);
    return Number.isFinite(idx) ? idx : -1;
  }, []);

  const runEdgeAutoScroll = useCallback(() => {
    if (!dragActiveRef.current) {
      scrollRafRef.current = null;
      return;
    }

    const y = pointerYRef.current;
    const vh = window.innerHeight || 800;
    const topZone = 135;
    const bottomZone = vh - 135;
    let delta = 0;

    if (y < topZone) {
      delta = -Math.max(4, Math.round(((topZone - y) / topZone) * 16));
    } else if (y > bottomZone) {
      delta = Math.max(4, Math.round(((y - bottomZone) / 135) * 16));
    }

    if (delta !== 0) {
      window.scrollBy(0, delta);
      const idx = hitTestIndexAtPoint(pointerXRef.current, pointerYRef.current);
      if (idx >= 0) {
        applyRangeToSelection(idx);
      }
    }

    scrollRafRef.current = requestAnimationFrame(runEdgeAutoScroll);
  }, [applyRangeToSelection, hitTestIndexAtPoint]);

  const startDragSweep = useCallback(
    (trackId: string, index: number, clientX: number, clientY: number) => {
      const preSet = new Set(pickedIdsRef.current);
      const mode: 'select' | 'deselect' = preSet.has(trackId) ? 'deselect' : 'select';

      preDragSetRef.current = preSet;
      dragModeRef.current = mode;
      anchorIndexRef.current = index;
      lastHoveredIndexRef.current = -1;
      dragActiveRef.current = true;
      pointerXRef.current = clientX;
      pointerYRef.current = clientY;

      setIsPickMode(true);
      setIsDraggingPick(true);
      applyRangeToSelection(index);

      if (scrollRafRef.current === null) {
        scrollRafRef.current = requestAnimationFrame(runEdgeAutoScroll);
      }
    },
    [applyRangeToSelection, runEdgeAutoScroll]
  );

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  }, []);

  const endDragSweep = useCallback(() => {
    cancelLongPress();
    if (dragActiveRef.current) {
      dragActiveRef.current = false;
      setIsDraggingPick(false);
    }
    stopAutoScroll();
  }, [cancelLongPress, stopAutoScroll]);

  useEffect(() => {
    const onGlobalPointerMove = (e: PointerEvent) => {
      if (dragActiveRef.current) {
        pointerXRef.current = e.clientX;
        pointerYRef.current = e.clientY;
        const idx = hitTestIndexAtPoint(e.clientX, e.clientY);
        if (idx >= 0) {
          applyRangeToSelection(idx);
        }
        return;
      }

      if (pressOriginRef.current && longPressTimerRef.current !== null) {
        const dx = Math.abs(e.clientX - pressOriginRef.current.x);
        const dy = Math.abs(e.clientY - pressOriginRef.current.y);
        if (dx > 10 || dy > 10) {
          cancelLongPress();
        }
      }
    };

    const onGlobalPointerUp = () => {
      endDragSweep();
    };

    window.addEventListener('pointermove', onGlobalPointerMove, { passive: true });
    window.addEventListener('pointerup', onGlobalPointerUp);
    window.addEventListener('pointercancel', onGlobalPointerUp);

    return () => {
      window.removeEventListener('pointermove', onGlobalPointerMove);
      window.removeEventListener('pointerup', onGlobalPointerUp);
      window.removeEventListener('pointercancel', onGlobalPointerUp);
      stopAutoScroll();
      cancelLongPress();
    };
  }, [applyRangeToSelection, cancelLongPress, endDragSweep, hitTestIndexAtPoint, stopAutoScroll]);

  // Triggered when pointer goes down on the left Drag-Pick Rail (works immediately when isPickMode = true)
  const handlePickRailPointerDown = useCallback(
    (trackId: string, index: number, e: React.PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.stopPropagation();
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
      } catch {
        // Ignore if not captured
      }
      startDragSweep(trackId, index, e.clientX, e.clientY);
    },
    [startDragSweep]
  );

  // Triggered on normal row pointerdown -> enables seamless Long-Press + Drag right out of normal mode!
  const handleItemPointerDown = useCallback(
    (trackId: string, index: number, e: React.PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (isPickModeRef.current) return;

      cancelLongPress();
      const startX = e.clientX;
      const startY = e.clientY;
      pressOriginRef.current = { x: startX, y: startY, index, id: trackId };

      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        if (!pressOriginRef.current) return;
        triggerHaptic(25);
        startDragSweep(trackId, index, startX, startY);
      }, 310);
    },
    [cancelLongPress, startDragSweep]
  );

  const togglePick = useCallback((trackId: string) => {
    triggerHaptic(10);
    setPickedIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  }, []);

  const enterPickMode = useCallback(() => {
    triggerHaptic(15);
    setIsPickMode(true);
  }, []);

  const exitPickMode = useCallback(() => {
    triggerHaptic(10);
    endDragSweep();
    setIsPickMode(false);
    setPickedIds(new Set());
  }, [endDragSweep]);

  const clearPicked = useCallback(() => {
    triggerHaptic(10);
    setPickedIds(new Set());
  }, []);

  const pickAll = useCallback(() => {
    triggerHaptic(15);
    setIsPickMode(true);
    setPickedIds(new Set(tracksRef.current.map((t) => t.id)));
  }, []);

  /**
   * Smart +12 Dozen picker: picks the next 12 unpicked songs starting after the last currently picked track.
   */
  const pickDozen = useCallback((count = 12) => {
    const list = tracksRef.current;
    if (list.length === 0) return;
    triggerHaptic(18);
    setIsPickMode(true);
    setPickedIds((prev) => {
      const next = new Set(prev);
      let startAt = 0;
      for (let i = list.length - 1; i >= 0; i--) {
        if (next.has(list[i].id)) {
          startAt = (i + 1) % list.length;
          break;
        }
      }
      let added = 0;
      for (let step = 0; step < list.length && added < count; step++) {
        const idx = (startAt + step) % list.length;
        const id = list[idx].id;
        if (!next.has(id)) {
          next.add(id);
          added++;
        }
      }
      return next;
    });
  }, []);

  /**
   * Smart Artist match: expands selection to all songs by the same artist(s) as currently picked tracks.
   */
  const pickSameArtist = useCallback(() => {
    const list = tracksRef.current;
    const current = pickedIdsRef.current;
    if (current.size === 0) return;
    const targetArtists = new Set(
      list
        .filter((t) => current.has(t.id) && t.artist)
        .map((t) => t.artist.toLowerCase().trim())
    );
    if (targetArtists.size === 0) return;
    triggerHaptic(15);
    setPickedIds((prev) => {
      const next = new Set(prev);
      list.forEach((t) => {
        if (targetArtists.has((t.artist || '').toLowerCase().trim())) {
          next.add(t.id);
        }
      });
      return next;
    });
  }, []);

  /**
   * Smart Album match: expands selection to all songs sharing album(s) with currently picked tracks.
   */
  const pickSameAlbum = useCallback(() => {
    const list = tracksRef.current;
    const current = pickedIdsRef.current;
    if (current.size === 0) return;
    const targetAlbums = new Set(
      list
        .filter((t) => current.has(t.id) && t.album)
        .map((t) => t.album.toLowerCase().trim())
    );
    if (targetAlbums.size === 0) return;
    triggerHaptic(15);
    setPickedIds((prev) => {
      const next = new Set(prev);
      list.forEach((t) => {
        if (targetAlbums.has((t.album || '').toLowerCase().trim())) {
          next.add(t.id);
        }
      });
      return next;
    });
  }, []);

  return {
    isPickMode,
    isDraggingPick,
    pickedIds,
    pickedCount: pickedIds.size,
    enterPickMode,
    exitPickMode,
    togglePick,
    clearPicked,
    pickAll,
    pickDozen,
    pickSameArtist,
    pickSameAlbum,
    handlePickRailPointerDown,
    handleItemPointerDown,
  };
}
