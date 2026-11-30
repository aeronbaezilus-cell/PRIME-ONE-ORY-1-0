/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  Play,
  Trash2,
  ArrowUp,
  ArrowDown,
  ArrowUpToLine,
  Shuffle,
  Activity,
  Search,
  MoreVertical,
  Tag,
  ListMusic,
} from 'lucide-react';
import { Track } from '../types/music';
import { triggerHaptic } from '../services/audioEngine';
import { VisualizerCanvas } from './VisualizerCanvas';

interface QueueViewProps {
  queue: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  onSelectTrack: (track: Track) => void;
  onRemoveFromQueue: (trackId: string) => void;
  onMoveToTop: (index: number) => void;
  onMoveTrack?: (fromIndex: number, toIndex: number) => void;
  onEditTags?: (track: Track) => void;
  onShuffleQueue: () => void;
  onClearQueue: () => void;
}

export const QueueView: React.FC<QueueViewProps> = React.memo(({
  queue,
  currentTrack,
  isPlaying,
  onSelectTrack,
  onRemoveFromQueue,
  onMoveToTop,
  onMoveTrack,
  onEditTags,
  onShuffleQueue,
  onClearQueue,
}) => {
  const [showVisualizer, setShowVisualizer] = useState(false);
  const [queueQuery, setQueueQuery] = useState('');
  const [openMenuIdx, setOpenMenuIdx] = useState<number | null>(null);

  const indexedQueue = useMemo(() => {
    const q = queueQuery.trim().toLowerCase();
    return queue
      .map((track, idx) => ({ track, idx }))
      .filter(({ track }) => {
        if (!q) return true;
        return (
          track.title.toLowerCase().includes(q) ||
          track.artist.toLowerCase().includes(q) ||
          track.album.toLowerCase().includes(q)
        );
      });
  }, [queue, queueQuery]);

  return (
    <div className="space-y-4" onClick={() => openMenuIdx !== null && setOpenMenuIdx(null)}>
      {/* Header + Visualizer Quick Launch */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
        <div className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-xl glass-btn flex items-center justify-center text-cyan-400">
            <ListMusic className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-100">Playing Queue</h2>
            <p className="text-[11px] font-mono text-slate-400 tabular-nums">
              {queue.length} queued songs
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(15);
            setShowVisualizer((p) => !p);
          }}
          className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition min-h-[40px] ${
            showVisualizer
              ? 'glass-panel-active text-cyan-200'
              : 'glass-btn text-slate-200'
          }`}
        >
          <Activity className="w-3.5 h-3.5 text-cyan-400" />
          <span>Visualizer</span>
        </button>
      </div>

      {/* Expandable 4-Mode Real-Time Audio Visualizer Canvas */}
      {showVisualizer && (
        <div className="h-56 sm:h-72 lg:h-80 w-full rounded-2xl overflow-hidden shadow-2xl border border-white/15">
          <VisualizerCanvas />
        </div>
      )}

      {/* Queue Controls & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              onShuffleQueue();
            }}
            className="px-3 py-2 rounded-xl glass-btn text-xs font-semibold text-slate-100 flex items-center gap-1.5 min-h-[40px]"
          >
            <Shuffle className="w-3.5 h-3.5 text-cyan-400" />
            <span>Shuffle Queue</span>
          </button>

          {queue.length > 0 && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                onClearQueue();
              }}
              className="px-3 py-2 rounded-xl glass-btn hover:border-red-500/60 text-xs font-semibold text-slate-300 hover:text-red-300 flex items-center gap-1.5 min-h-[40px]"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Queue</span>
            </button>
          )}
        </div>

        <div className="relative flex items-center modern-search-shell rounded-xl px-1 flex-1 min-w-[200px]">
          <Search className="w-4 h-4 ml-2.5 text-cyan-400 pointer-events-none flex-shrink-0" />
          <input
            type="text"
            value={queueQuery}
            onChange={(e) => setQueueQuery(e.target.value)}
            placeholder="Search in this queue..."
            className="w-full bg-transparent py-2 px-2.5 text-xs text-slate-100 placeholder-slate-400 focus:outline-none"
          />
        </div>
      </div>

      {/* Queued Song Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5">
        {indexedQueue.length > 0 ? (
          indexedQueue.map(({ track, idx }) => {
            const isCur = currentTrack?.id === track.id;
            const isMenuOpen = openMenuIdx === idx;
            return (
              <div
                key={`${track.id}-${idx}`}
                onClick={() => onSelectTrack(track)}
                className={`relative p-2.5 rounded-xl flex items-center justify-between gap-2.5 cursor-pointer transition ${
                  isCur
                    ? 'glass-panel-active'
                    : 'glass-panel hover:border-cyan-400/55'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span
                    className={`text-[11px] font-mono w-6 text-center tabular-nums flex-shrink-0 ${
                      isCur ? 'text-cyan-300 font-bold' : 'text-slate-400'
                    }`}
                  >
                    {isCur && isPlaying ? '▶' : idx + 1}
                  </span>

                  <div className="w-11 h-11 rounded-lg overflow-hidden border border-white/15 bg-slate-900 flex-shrink-0 shadow-inner">
                    <img
                      src={track.coverUrl || './icon.svg'}
                      alt={track.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs sm:text-sm font-bold truncate ${
                        isCur ? 'text-cyan-200' : 'text-slate-100'
                      }`}
                    >
                      {track.title}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{track.artist}</div>
                  </div>
                </div>

                {/* Reorder Controls & Context Menu */}
                <div
                  className="flex items-center gap-1 flex-shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  {idx > 0 && onMoveTrack && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        onMoveTrack(idx, idx - 1);
                      }}
                      className="p-2 rounded-lg glass-btn text-slate-300 hover:text-white"
                      title="Move up"
                      aria-label="Move up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {idx < queue.length - 1 && onMoveTrack && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        onMoveTrack(idx, idx + 1);
                      }}
                      className="p-2 rounded-lg glass-btn text-slate-300 hover:text-white"
                      title="Move down"
                      aria-label="Move down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {idx > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(12);
                        onMoveToTop(idx);
                      }}
                      className="p-2 rounded-lg glass-btn text-cyan-300 hover:text-white hidden sm:flex"
                      title="Move to top (Play next)"
                      aria-label="Move to top"
                    >
                      <ArrowUpToLine className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        setOpenMenuIdx(isMenuOpen ? null : idx);
                      }}
                      className="p-2 rounded-lg glass-btn text-slate-300 hover:text-white"
                      title="Queue song options"
                      aria-label="Queue song options"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                    {isMenuOpen && (
                      <div className="absolute right-0 top-10 z-40 w-48 rounded-xl glass-panel border-white/15 shadow-2xl p-1.5 text-xs text-slate-100">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuIdx(null);
                            onSelectTrack(track);
                          }}
                          className="w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-2 text-left"
                        >
                          <Play className="w-3.5 h-3.5 text-cyan-400" />
                          <span>Play now</span>
                        </button>

                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuIdx(null);
                              onMoveToTop(idx);
                            }}
                            className="w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-2 text-left"
                          >
                            <ArrowUpToLine className="w-3.5 h-3.5 text-cyan-400" />
                            <span>Move to top</span>
                          </button>
                        )}

                        {idx > 0 && onMoveTrack && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuIdx(null);
                              onMoveTrack(idx, idx - 1);
                            }}
                            className="w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-2 text-left"
                          >
                            <ArrowUp className="w-3.5 h-3.5 text-slate-300" />
                            <span>Move up</span>
                          </button>
                        )}

                        {idx < queue.length - 1 && onMoveTrack && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuIdx(null);
                              onMoveTrack(idx, idx + 1);
                            }}
                            className="w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-2 text-left"
                          >
                            <ArrowDown className="w-3.5 h-3.5 text-slate-300" />
                            <span>Move down</span>
                          </button>
                        )}

                        {onEditTags && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuIdx(null);
                              onEditTags(track);
                            }}
                            className="w-full px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-2 text-left"
                          >
                            <Tag className="w-3.5 h-3.5 text-cyan-400" />
                            <span>Edit Tags &amp; Art</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuIdx(null);
                            onRemoveFromQueue(track.id);
                          }}
                          className="w-full px-3 py-2 rounded-lg hover:bg-red-500/20 text-red-300 flex items-center gap-2 text-left mt-1 border-t border-white/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove from queue</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <div className="col-span-full py-12 text-center text-xs text-slate-400 glass-panel rounded-2xl">
            {queueQuery.trim()
              ? `No queued songs match "${queueQuery}".`
              : 'Queue is empty. Tap any song, album, or folder to enqueue tracks.'}
          </div>
        )}
      </div>
    </div>
  );
});

QueueView.displayName = 'QueueView';
