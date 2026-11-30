import React, { useState, useMemo, useRef } from 'react';
import {
  Folder,
  Settings,
  MoreHorizontal,
  Clock,
  Search,
  ArrowLeft,
  Play,
  FolderPlus,
  SortAsc,
} from 'lucide-react';
import { Track, Playlist, SortOption } from '../types/music';
import { formatDurationHMS, triggerHaptic } from '../services/audioEngine';
import { TrackListItem } from './TrackListItem';
import { PredictiveBackContainer, PredictiveBackHandle } from './PredictiveBackContainer';
import { FastScroller } from './FastScroller';
import { useDragPick } from '../hooks/useDragPick';
import { SmartPickBar, SmartPickBatchActions } from './SmartPickBar';

interface FoldersViewProps {
  tracks: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  playbackProgress: number;
  showWaveforms: boolean;
  playlists: Playlist[];
  canUploadToDrive: boolean;
  sortOption: SortOption;
  onOpenSort: () => void;
  onOpenSettings: () => void;
  onOpenImporter: () => void;
  onSelectTrack: (track: Track) => void;
  onPlayFolder: (folderTracks: Track[]) => void;
  onToggleFavorite: (trackId: string) => void;
  onEditTags: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, trackId: string) => void;
  onUploadToDrive?: (track: Track) => void;
  onDeleteLocal?: (trackId: string) => void;
  batchActions?: SmartPickBatchActions;
}

interface FolderGroup {
  fullPath: string;
  label: string;
  tracks: Track[];
  totalDuration: number;
  latestUpdated: number;
}

export const FoldersView: React.FC<FoldersViewProps> = React.memo(({
  tracks,
  currentTrack,
  isPlaying,
  playbackProgress,
  showWaveforms,
  playlists,
  canUploadToDrive,
  sortOption,
  onOpenSort,
  onOpenSettings,
  onOpenImporter,
  onSelectTrack,
  onPlayFolder,
  onToggleFavorite,
  onEditTags,
  onAddToQueue,
  onAddToPlaylist,
  onUploadToDrive,
  onDeleteLocal,
  batchActions,
}) => {
  const [selectedFolderPath, setSelectedFolderPath] = useState<string | null>(null);
  const [listSearch, setListSearch] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const backHandleRef = useRef<PredictiveBackHandle | null>(null);

  const folderGroups = useMemo<FolderGroup[]>(() => {
    const map = new Map<string, Track[]>();
    tracks.forEach((tr) => {
      const rawPath = (tr.folderPath || 'Internal Storage/Music').trim();
      const parts = rawPath.split('/').filter(Boolean);
      const normalized = parts.length > 0 ? parts.join('/') : 'Internal Storage/Music';
      const existing = map.get(normalized) || [];
      existing.push(tr);
      map.set(normalized, existing);
    });

    const groups: FolderGroup[] = Array.from(map.entries()).map(([fullPath, list]) => {
      const segments = fullPath.split('/');
      const label = segments[segments.length - 1] || fullPath;
      const totalDuration = list.reduce((acc, t) => acc + (t.duration || 0), 0);
      const latestUpdated = list.reduce((acc, t) => Math.max(acc, t.dateAdded || 0), 0);
      return {
        fullPath,
        label,
        tracks: list,
        totalDuration,
        latestUpdated,
      };
    });

    groups.sort((a, b) => {
      switch (sortOption) {
        case 'name-desc':
          return b.label.localeCompare(a.label);
        case 'songs-asc':
          return a.tracks.length - b.tracks.length;
        case 'songs-desc':
          return b.tracks.length - a.tracks.length;
        case 'duration-asc':
          return a.totalDuration - b.totalDuration;
        case 'duration-desc':
          return b.totalDuration - a.totalDuration;
        case 'updated-asc':
          return a.latestUpdated - b.latestUpdated;
        case 'updated-desc':
          return b.latestUpdated - a.latestUpdated;
        default:
          return a.label.localeCompare(b.label);
      }
    });

    return groups;
  }, [tracks, sortOption]);

  const totalDurationAll = useMemo(
    () => tracks.reduce((acc, t) => acc + (t.duration || 0), 0),
    [tracks]
  );

  const filteredFolders = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return folderGroups;
    return folderGroups.filter(
      (f) => f.label.toLowerCase().includes(q) || f.fullPath.toLowerCase().includes(q)
    );
  }, [folderGroups, listSearch]);

  const activeFolder = selectedFolderPath
    ? folderGroups.find((f) => f.fullPath === selectedFolderPath) || null
    : null;

  const filteredFolderTracks = useMemo(() => {
    if (!activeFolder) return [];
    const q = listSearch.trim().toLowerCase();
    if (!q) return activeFolder.tracks;
    return activeFolder.tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q)
    );
  }, [activeFolder, listSearch]);

  const dragPick = useDragPick({ tracks: filteredFolderTracks });

  const handleCloseFolder = () => {
    dragPick.exitPickMode();
    setSelectedFolderPath(null);
    setListSearch('');
  };

  const renderFolderHeader = (folder: FolderGroup | null) => (
    <div className="flex items-center justify-between px-1 pb-2">
      <div className="flex items-center gap-2.5 min-w-0">
        {folder ? (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              if (backHandleRef.current) {
                backHandleRef.current.triggerBack();
              } else {
                handleCloseFolder();
              }
            }}
            className="glass-btn p-2 rounded-xl text-cyan-300 min-w-[44px] min-h-[44px] flex items-center justify-center"
            aria-label="Back to Internal Storage"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        ) : (
          <Folder className="w-5 h-5 text-cyan-400 flex-shrink-0" />
        )}
        <h2 className="text-base font-bold text-slate-100 truncate">
          {folder ? folder.label : 'Internal Storage'}
        </h2>
      </div>

      <button
        type="button"
        onClick={() => {
          triggerHaptic(10);
          onOpenSettings();
        }}
        className="glass-btn p-2 rounded-xl text-slate-300 hover:text-white min-w-[44px] min-h-[44px] flex items-center justify-center"
        title="Folder & Scanner Settings"
        aria-label="Folder Settings"
      >
        <Settings className="w-4 h-4" />
      </button>
    </div>
  );

  const rootFoldersScreen = (
    <div className="flex flex-col min-h-[68vh] relative">
      {renderFolderHeader(null)}

      {/* Path Breadcrumb & Summary Row */}
      <div className="px-1 pb-3 border-b border-white/10 flex items-center justify-between gap-2 relative">
        <div>
          <div className="text-xs text-slate-400 truncate max-w-[260px] sm:max-w-md">
            Internal Storage
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-200 font-medium tabular-nums">
            <span>
              {folderGroups.length} subfolders, {tracks.length} songs
            </span>
            <span className="text-slate-600">|</span>
            <span className="inline-flex items-center gap-1 font-mono text-slate-300">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              {formatDurationHMS(totalDurationAll)}
            </span>
          </div>
        </div>

        {/* Folder Actions Button */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setMenuOpen((p) => !p);
            }}
            className="glass-btn w-9 h-8 rounded-lg text-slate-200 flex items-center justify-center transition active:scale-95"
            title="Folder actions"
            aria-label="Folder actions"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {menuOpen && !activeFolder && (
            <div className="absolute right-0 top-10 z-40 w-52 rounded-xl glass-panel border border-white/15 shadow-2xl p-1.5 text-xs text-slate-100">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenImporter();
                }}
                className="w-full px-3 py-2.5 rounded-lg hover:bg-white/10 flex items-center gap-2.5 text-left"
              >
                <FolderPlus className="w-4 h-4 text-cyan-400" />
                <span>Scan Music Folder</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSort();
                }}
                className="w-full px-3 py-2.5 rounded-lg hover:bg-white/10 flex items-center gap-2.5 text-left"
              >
                <SortAsc className="w-4 h-4 text-cyan-400" />
                <span>Sort folders by...</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Folder List */}
      <div className="flex-1 py-2.5 grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5 content-start">
        {filteredFolders.length > 0 ? (
          filteredFolders.map((folder) => (
            <button
              key={folder.fullPath}
              type="button"
              onClick={() => {
                triggerHaptic(10);
                setSelectedFolderPath(folder.fullPath);
                setListSearch('');
              }}
              className="w-full px-3 py-3 rounded-xl glass-panel hover:border-cyan-400/55 flex items-center justify-between gap-3 transition text-left min-h-[54px]"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="w-9 h-9 rounded-lg glass-btn flex items-center justify-center flex-shrink-0">
                  <Folder className="w-5 h-5 text-cyan-400" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-100 truncate">
                    {folder.label}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">{folder.fullPath}</div>
                </div>
              </div>
              <div className="text-[11px] text-slate-300 font-mono flex-shrink-0 tabular-nums">
                {folder.tracks.length} {folder.tracks.length === 1 ? 'song' : 'songs'}
              </div>
            </button>
          ))
        ) : (
          <div className="col-span-full py-12 text-center rounded-xl glass-panel text-xs text-slate-400">
            No folders match &ldquo;{listSearch}&rdquo;.
          </div>
        )}
      </div>

      {/* Bottom List Search Bar */}
      <div className="mt-3 pt-2 border-t border-white/10">
        <div className="modern-search-shell rounded-xl relative flex items-center">
          <Search className="w-4 h-4 absolute left-3 text-cyan-400 pointer-events-none" />
          <input
            type="text"
            value={listSearch}
            onChange={(e) => setListSearch(e.target.value)}
            placeholder="Search in this list..."
            className="w-full bg-transparent py-2.5 pl-10 pr-4 text-xs text-slate-100 placeholder-slate-400 focus:outline-none"
          />
          {listSearch && (
            <button
              type="button"
              onClick={() => setListSearch('')}
              className="absolute right-3 text-[11px] text-cyan-300 hover:text-white"
            >
              Clear
            </button>
          )}
        </div>
      </div>
    </div>
  );

  const detailFolderScreen = activeFolder ? (
    <div className="flex flex-col min-h-[68vh] relative">
      {renderFolderHeader(activeFolder)}

      <div className="px-1 pb-3 border-b border-white/10 flex items-center justify-between gap-2 relative">
        <div>
          <div className="text-xs text-slate-400 truncate max-w-[260px] sm:max-w-md">
            {activeFolder.fullPath}
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-200 font-medium tabular-nums">
            <span>{activeFolder.tracks.length} songs</span>
            <span className="text-slate-600">|</span>
            <span className="inline-flex items-center gap-1 font-mono text-slate-300">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              {formatDurationHMS(activeFolder.totalDuration)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {batchActions && filteredFolderTracks.length > 0 && !dragPick.isPickMode && (
            <button
              type="button"
              onClick={dragPick.enterPickMode}
              className="glass-btn px-2.5 py-2 rounded-xl text-xs font-semibold text-slate-200"
            >
              Pick
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              triggerHaptic(12);
              onPlayFolder(filteredFolderTracks);
            }}
            className="glass-panel-active px-3.5 py-2 rounded-xl text-cyan-200 text-xs font-bold flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Play All</span>
          </button>
        </div>
      </div>

      {dragPick.isPickMode && batchActions && (
        <div className="pt-2">
          <SmartPickBar
            pickedCount={dragPick.pickedCount}
            totalCount={filteredFolderTracks.length}
            playlists={playlists}
            hasLocalInPicked={filteredFolderTracks.some(
              (t) => dragPick.pickedIds.has(t.id) && t.isLocal
            )}
            onClose={dragPick.exitPickMode}
            onPickDozen={() => dragPick.pickDozen(12)}
            onPickSameArtist={dragPick.pickSameArtist}
            onPickSameAlbum={dragPick.pickSameAlbum}
            onPickAll={dragPick.pickAll}
            onClear={dragPick.clearPicked}
            onPlayPicked={() => {
              const sel = filteredFolderTracks.filter((t) => dragPick.pickedIds.has(t.id));
              batchActions.onPlayTracks(sel);
              dragPick.exitPickMode();
            }}
            onQueuePicked={() => {
              const sel = filteredFolderTracks.filter((t) => dragPick.pickedIds.has(t.id));
              batchActions.onQueueTracks(sel);
              dragPick.exitPickMode();
            }}
            onAddPickedToPlaylist={(plId) => {
              const ids = filteredFolderTracks
                .filter((t) => dragPick.pickedIds.has(t.id))
                .map((t) => t.id);
              batchActions.onAddTracksToPlaylist(plId, ids);
              dragPick.exitPickMode();
            }}
            onFavoritePicked={() => {
              const ids = filteredFolderTracks
                .filter((t) => dragPick.pickedIds.has(t.id))
                .map((t) => t.id);
              batchActions.onFavoriteTracks(ids);
              dragPick.exitPickMode();
            }}
            onDeletePicked={() => {
              const ids = filteredFolderTracks
                .filter((t) => dragPick.pickedIds.has(t.id) && t.isLocal)
                .map((t) => t.id);
              batchActions.onDeleteTracks(ids);
              dragPick.exitPickMode();
            }}
          />
        </div>
      )}

      <div className="flex-1 py-2.5 grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5 content-start">
        {filteredFolderTracks.map((tr, idx) => (
          <TrackListItem
            key={tr.id}
            track={tr}
            isCurrent={currentTrack?.id === tr.id}
            isPlaying={isPlaying}
            playbackProgress={currentTrack?.id === tr.id ? playbackProgress : 0}
            showWaveforms={showWaveforms}
            playlists={playlists}
            canUploadToDrive={canUploadToDrive}
            pickIndex={batchActions ? idx : undefined}
            pickMode={dragPick.isPickMode}
            isPicked={dragPick.pickedIds.has(tr.id)}
            onTogglePick={dragPick.togglePick}
            onPickRailPointerDown={dragPick.handlePickRailPointerDown}
            onItemPointerDown={dragPick.handleItemPointerDown}
            onSelect={onSelectTrack}
            onToggleFavorite={onToggleFavorite}
            onEditTags={onEditTags}
            onAddToQueue={onAddToQueue}
            onAddToPlaylist={onAddToPlaylist}
            onUploadToDrive={onUploadToDrive}
            onDeleteLocal={onDeleteLocal}
          />
        ))}
      </div>

      <div className="mt-3 pt-2 border-t border-white/10">
        <div className="modern-search-shell rounded-xl relative flex items-center">
          <Search className="w-4 h-4 absolute left-3 text-cyan-400 pointer-events-none" />
          <input
            type="text"
            value={listSearch}
            onChange={(e) => setListSearch(e.target.value)}
            placeholder={`Search in ${activeFolder.label}...`}
            className="w-full bg-transparent py-2.5 pl-10 pr-4 text-xs text-slate-100 placeholder-slate-400 focus:outline-none"
          />
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      <PredictiveBackContainer
        ref={backHandleRef}
        canGoBack={Boolean(activeFolder)}
        onBack={handleCloseFolder}
        backgroundContent={rootFoldersScreen}
        foregroundContent={detailFolderScreen}
      />
      {activeFolder ? (
        <FastScroller items={filteredFolderTracks} getLabel={(t) => t.title} />
      ) : (
        <FastScroller items={filteredFolders} getLabel={(f) => f.label} />
      )}
    </>
  );
});

FoldersView.displayName = 'FoldersView';
