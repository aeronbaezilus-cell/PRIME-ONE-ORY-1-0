import React, { useState, useMemo, useRef } from 'react';
import {
  Folder,
  FolderOpen,
  Settings,
  MoreHorizontal,
  Clock,
  Search,
  ArrowLeft,
  Play,
  FolderPlus,
  SortAsc,
  ScanSearch,
  ChevronRight,
  HardDrive,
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
  isScanningPhone?: boolean;
  scanStatusMsg?: string;
  onGrantAndAutoScan?: () => void;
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

interface TreeSubfolderNode {
  fullPath: string;
  name: string;
  recursiveTrackCount: number;
  directSubfolderCount: number;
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
  isScanningPhone = false,
  scanStatusMsg = '',
  onGrantAndAutoScan,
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
  const [browseMode, setBrowseMode] = useState<'tree' | 'flat'>('tree');
  const [currentDirPath, setCurrentDirPath] = useState<string>('Internal Storage');
  const [selectedFlatPath, setSelectedFlatPath] = useState<string | null>(null);
  const [listSearch, setListSearch] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const backHandleRef = useRef<PredictiveBackHandle | null>(null);

  const normalizedTracksWithFolders = useMemo(() => {
    return tracks.map((tr) => {
      const rawPath = (tr.folderPath || 'Internal Storage/Music').trim();
      const parts = rawPath.split('/').filter(Boolean);
      const cleanPath =
        parts.length === 0
          ? 'Internal Storage/Music'
          : parts[0] === 'Internal Storage'
          ? parts.join('/')
          : `Internal Storage/${parts.join('/')}`;
      return { track: tr, folderPath: cleanPath };
    });
  }, [tracks]);

  const folderGroups = useMemo<FolderGroup[]>(() => {
    const map = new Map<string, Track[]>();
    normalizedTracksWithFolders.forEach(({ track, folderPath }) => {
      const existing = map.get(folderPath) || [];
      existing.push(track);
      map.set(folderPath, existing);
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
  }, [normalizedTracksWithFolders, sortOption]);

  // Hierarchical internal storage tree nodes at `currentDirPath`
  const { childSubfolders, directTracksInDir, recursiveTracksInDir } = useMemo(() => {
    const prefix = `${currentDirPath}/`;
    const childMap = new Map<
      string,
      { tracks: Track[]; subNames: Set<string>; totalDuration: number; latestUpdated: number }
    >();
    const direct: Track[] = [];
    const recursive: Track[] = [];

    normalizedTracksWithFolders.forEach(({ track, folderPath }) => {
      if (folderPath === currentDirPath) {
        direct.push(track);
        recursive.push(track);
      } else if (folderPath.startsWith(prefix)) {
        recursive.push(track);
        const remainder = folderPath.slice(prefix.length);
        const segs = remainder.split('/').filter(Boolean);
        if (segs.length > 0) {
          const childName = segs[0];
          const childPath = `${currentDirPath}/${childName}`;
          const bucket = childMap.get(childPath) || {
            tracks: [],
            subNames: new Set<string>(),
            totalDuration: 0,
            latestUpdated: 0,
          };
          bucket.tracks.push(track);
          bucket.totalDuration += track.duration || 0;
          bucket.latestUpdated = Math.max(bucket.latestUpdated, track.dateAdded || 0);
          if (segs.length > 1) {
            bucket.subNames.add(segs[1]);
          }
          childMap.set(childPath, bucket);
        }
      }
    });

    const nodes: TreeSubfolderNode[] = Array.from(childMap.entries()).map(([fullPath, b]) => {
      const segs = fullPath.split('/');
      return {
        fullPath,
        name: segs[segs.length - 1] || fullPath,
        recursiveTrackCount: b.tracks.length,
        directSubfolderCount: b.subNames.size,
        totalDuration: b.totalDuration,
        latestUpdated: b.latestUpdated,
      };
    });

    nodes.sort((a, b) => {
      switch (sortOption) {
        case 'name-desc':
          return b.name.localeCompare(a.name);
        case 'songs-asc':
          return a.recursiveTrackCount - b.recursiveTrackCount;
        case 'songs-desc':
          return b.recursiveTrackCount - a.recursiveTrackCount;
        case 'duration-asc':
          return a.totalDuration - b.totalDuration;
        case 'duration-desc':
          return b.totalDuration - a.totalDuration;
        case 'updated-asc':
          return a.latestUpdated - b.latestUpdated;
        case 'updated-desc':
          return b.latestUpdated - a.latestUpdated;
        default:
          return a.name.localeCompare(b.name);
      }
    });

    return {
      childSubfolders: nodes,
      directTracksInDir: direct,
      recursiveTracksInDir: recursive,
    };
  }, [normalizedTracksWithFolders, currentDirPath, sortOption]);

  const isInsideSubdir = browseMode === 'tree' && currentDirPath !== 'Internal Storage';
  const activeFlatFolder =
    browseMode === 'flat' && selectedFlatPath
      ? folderGroups.find((f) => f.fullPath === selectedFlatPath) || null
      : null;

  const filteredFlatFolders = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return folderGroups;
    return folderGroups.filter(
      (f) => f.label.toLowerCase().includes(q) || f.fullPath.toLowerCase().includes(q)
    );
  }, [folderGroups, listSearch]);

  const filteredTreeSubfolders = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return childSubfolders;
    return childSubfolders.filter(
      (n) => n.name.toLowerCase().includes(q) || n.fullPath.toLowerCase().includes(q)
    );
  }, [childSubfolders, listSearch]);

  const activeTracksForDetail = useMemo(() => {
    const base =
      browseMode === 'flat'
        ? activeFlatFolder?.tracks || []
        : directTracksInDir;
    const q = listSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q)
    );
  }, [browseMode, activeFlatFolder, directTracksInDir, listSearch]);

  const dragPick = useDragPick({ tracks: activeTracksForDetail });

  const totalDurationAll = useMemo(
    () => tracks.reduce((acc, t) => acc + (t.duration || 0), 0),
    [tracks]
  );

  const handleGoUp = () => {
    dragPick.exitPickMode();
    setListSearch('');
    if (browseMode === 'flat') {
      setSelectedFlatPath(null);
      return;
    }
    const segs = currentDirPath.split('/').filter(Boolean);
    if (segs.length > 1) {
      segs.pop();
      setCurrentDirPath(segs.join('/'));
    } else {
      setCurrentDirPath('Internal Storage');
    }
  };

  const breadcrumbs = useMemo(() => {
    const segs = currentDirPath.split('/').filter(Boolean);
    return segs.map((seg, idx) => ({
      label: seg,
      fullPath: segs.slice(0, idx + 1).join('/'),
    }));
  }, [currentDirPath]);

  const currentTitle =
    browseMode === 'flat'
      ? activeFlatFolder
        ? activeFlatFolder.label
        : 'All Phone Folders'
      : breadcrumbs[breadcrumbs.length - 1]?.label || 'Internal Storage';

  const canNavigateBack = browseMode === 'flat' ? Boolean(activeFlatFolder) : isInsideSubdir;

  const renderFolderHeader = () => (
    <div className="flex items-center justify-between px-1 pb-2 gap-2">
      <div className="flex items-center gap-2.5 min-w-0">
        {canNavigateBack ? (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              if (backHandleRef.current && browseMode === 'flat') {
                backHandleRef.current.triggerBack();
              } else {
                handleGoUp();
              }
            }}
            className="glass-btn p-2 rounded-xl text-cyan-300 min-w-[44px] min-h-[44px] flex items-center justify-center"
            aria-label="Go up folder"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        ) : (
          <HardDrive className="w-5 h-5 text-cyan-400 flex-shrink-0" />
        )}
        <h2 className="text-base font-bold text-slate-100 truncate">{currentTitle}</h2>
      </div>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        <div className="glass-panel rounded-xl p-0.5 flex items-center text-[11px]">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setBrowseMode('tree');
              setSelectedFlatPath(null);
            }}
            className={`px-2.5 py-1.5 rounded-lg font-semibold transition ${
              browseMode === 'tree' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-300'
            }`}
          >
            Internal Tree
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setBrowseMode('flat');
            }}
            className={`px-2.5 py-1.5 rounded-lg font-semibold transition ${
              browseMode === 'flat' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-300'
            }`}
          >
            All Folders ({folderGroups.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            onOpenSettings();
          }}
          className="glass-btn p-2 rounded-xl text-slate-300 hover:text-white min-w-[40px] min-h-[40px] flex items-center justify-center"
          title="Folder & Scanner Settings"
          aria-label="Folder Settings"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  const permissionBanner = (
    <div className="my-2.5 p-3.5 rounded-2xl glass-panel border border-cyan-400/25 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <span className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/35 flex items-center justify-center text-cyan-300 flex-shrink-0">
          <ScanSearch className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-bold text-white truncate">
            {isScanningPhone
              ? scanStatusMsg || 'Auto-scanning phone folders...'
              : 'Auto-Scan Phone Storage & Folders'}
          </div>
          <div className="text-[11px] text-slate-300 truncate">
            Grant access to your Music / Internal Storage once — songs &amp; internal folders appear immediately
          </div>
        </div>
      </div>

      <button
        type="button"
        disabled={isScanningPhone}
        onClick={() => {
          triggerHaptic(15);
          if (onGrantAndAutoScan) onGrantAndAutoScan();
          else onOpenImporter();
        }}
        className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 transition active:scale-95 disabled:opacity-60"
      >
        <FolderOpen className="w-3.5 h-3.5" />
        <span>{isScanningPhone ? 'Scanning...' : 'Grant & Auto-Scan'}</span>
      </button>
    </div>
  );

  const treeOrRootScreen = (
    <div className="flex flex-col min-h-[68vh] relative">
      {renderFolderHeader()}

      {/* Breadcrumbs & Summary */}
      <div className="px-1 pb-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 relative">
        <div className="min-w-0">
          {browseMode === 'tree' ? (
            <div className="flex items-center flex-wrap gap-1 text-xs text-slate-300">
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={crumb.fullPath}>
                  {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />}
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(8);
                      setCurrentDirPath(crumb.fullPath);
                      setListSearch('');
                    }}
                    className={`truncate max-w-[160px] hover:text-cyan-300 transition ${
                      idx === breadcrumbs.length - 1 ? 'text-cyan-300 font-bold' : 'text-slate-400'
                    }`}
                  >
                    {crumb.label}
                  </button>
                </React.Fragment>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-400 truncate max-w-[260px] sm:max-w-md">
              All Internal Folders
            </div>
          )}

          <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-200 font-medium tabular-nums">
            {browseMode === 'tree' ? (
              <span>
                {childSubfolders.length} {childSubfolders.length === 1 ? 'folder' : 'folders'},{' '}
                {recursiveTracksInDir.length} songs
              </span>
            ) : (
              <span>
                {folderGroups.length} folders, {tracks.length} songs
              </span>
            )}
            <span className="text-slate-600">|</span>
            <span className="inline-flex items-center gap-1 font-mono text-slate-300">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              {formatDurationHMS(
                browseMode === 'tree'
                  ? recursiveTracksInDir.reduce((s, t) => s + (t.duration || 0), 0)
                  : totalDurationAll
              )}
            </span>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 relative">
          {browseMode === 'tree' && recursiveTracksInDir.length > 0 && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(12);
                onPlayFolder(recursiveTracksInDir);
              }}
              className="glass-panel-active px-3 py-1.5 rounded-xl text-cyan-200 text-xs font-bold flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Play Folder</span>
            </button>
          )}

          {browseMode === 'tree' && batchActions && activeTracksForDetail.length > 0 && !dragPick.isPickMode && (
            <button
              type="button"
              onClick={dragPick.enterPickMode}
              className="glass-btn px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-200"
            >
              Pick
            </button>
          )}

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

          {menuOpen && (
            <div className="absolute right-0 top-10 z-40 w-56 rounded-xl glass-panel border border-white/15 shadow-2xl p-1.5 text-xs text-slate-100">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  if (onGrantAndAutoScan) onGrantAndAutoScan();
                  else onOpenImporter();
                }}
                className="w-full px-3 py-2.5 rounded-lg hover:bg-white/10 flex items-center gap-2.5 text-left"
              >
                <ScanSearch className="w-4 h-4 text-cyan-400" />
                <span>Grant &amp; Auto-Scan Phone</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenImporter();
                }}
                className="w-full px-3 py-2.5 rounded-lg hover:bg-white/10 flex items-center gap-2.5 text-left"
              >
                <FolderPlus className="w-4 h-4 text-cyan-400" />
                <span>Add / Manage Folders</span>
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

      {(!isInsideSubdir && browseMode === 'tree') || tracks.length === 0 ? permissionBanner : null}

      {browseMode === 'tree' && dragPick.isPickMode && batchActions && (
        <div className="pt-2">
          <SmartPickBar
            pickedCount={dragPick.pickedCount}
            totalCount={activeTracksForDetail.length}
            playlists={playlists}
            hasLocalInPicked={activeTracksForDetail.some(
              (t) => dragPick.pickedIds.has(t.id) && t.isLocal
            )}
            onClose={dragPick.exitPickMode}
            onPickDozen={() => dragPick.pickDozen(12)}
            onPickSameArtist={dragPick.pickSameArtist}
            onPickSameAlbum={dragPick.pickSameAlbum}
            onPickAll={dragPick.pickAll}
            onClear={dragPick.clearPicked}
            onPlayPicked={() => {
              const sel = activeTracksForDetail.filter((t) => dragPick.pickedIds.has(t.id));
              batchActions.onPlayTracks(sel);
              dragPick.exitPickMode();
            }}
            onQueuePicked={() => {
              const sel = activeTracksForDetail.filter((t) => dragPick.pickedIds.has(t.id));
              batchActions.onQueueTracks(sel);
              dragPick.exitPickMode();
            }}
            onAddPickedToPlaylist={(plId) => {
              const ids = activeTracksForDetail
                .filter((t) => dragPick.pickedIds.has(t.id))
                .map((t) => t.id);
              batchActions.onAddTracksToPlaylist(plId, ids);
              dragPick.exitPickMode();
            }}
            onFavoritePicked={() => {
              const ids = activeTracksForDetail
                .filter((t) => dragPick.pickedIds.has(t.id))
                .map((t) => t.id);
              batchActions.onFavoriteTracks(ids);
              dragPick.exitPickMode();
            }}
            onDeletePicked={() => {
              const ids = activeTracksForDetail
                .filter((t) => dragPick.pickedIds.has(t.id) && t.isLocal)
                .map((t) => t.id);
              batchActions.onDeleteTracks(ids);
              dragPick.exitPickMode();
            }}
          />
        </div>
      )}

      {/* Folder Content Grid */}
      {browseMode === 'flat' ? (
        <div className="flex-1 py-2.5 grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5 content-start">
          {filteredFlatFolders.length > 0 ? (
            filteredFlatFolders.map((folder) => (
              <button
                key={folder.fullPath}
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setSelectedFlatPath(folder.fullPath);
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
              {listSearch ? `No folders match "${listSearch}".` : 'No internal music folders scanned yet.'}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 py-2.5 space-y-4">
          {filteredTreeSubfolders.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5 content-start">
              {filteredTreeSubfolders.map((node) => (
                <button
                  key={node.fullPath}
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    dragPick.exitPickMode();
                    setCurrentDirPath(node.fullPath);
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
                        {node.name}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {node.fullPath}
                        {node.directSubfolderCount > 0 ? ` • ${node.directSubfolderCount} subfolders` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-[11px] text-slate-300 font-mono tabular-nums">
                      {node.recursiveTrackCount} {node.recursiveTrackCount === 1 ? 'song' : 'songs'}
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  </div>
                </button>
              ))}
            </div>
          )}

          {activeTracksForDetail.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5 content-start">
              {activeTracksForDetail.map((tr, idx) => (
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
          )}

          {filteredTreeSubfolders.length === 0 && activeTracksForDetail.length === 0 && (
            <div className="py-12 text-center rounded-xl glass-panel text-xs text-slate-400">
              {listSearch
                ? `No folders or songs match "${listSearch}".`
                : 'Tap "Grant & Auto-Scan" above to scan your phone folders automatically.'}
            </div>
          )}
        </div>
      )}

      {/* Bottom List Search Bar */}
      <div className="mt-3 pt-2 border-t border-white/10">
        <div className="modern-search-shell rounded-xl relative flex items-center">
          <Search className="w-4 h-4 absolute left-3 text-cyan-400 pointer-events-none" />
          <input
            type="text"
            value={listSearch}
            onChange={(e) => setListSearch(e.target.value)}
            placeholder="Search folders or songs..."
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

  const flatDetailScreen = activeFlatFolder ? (
    <div className="flex flex-col min-h-[68vh] relative">
      {renderFolderHeader()}

      <div className="px-1 pb-3 border-b border-white/10 flex items-center justify-between gap-2 relative">
        <div>
          <div className="text-xs text-slate-400 truncate max-w-[260px] sm:max-w-md">
            {activeFlatFolder.fullPath}
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-200 font-medium tabular-nums">
            <span>{activeFlatFolder.tracks.length} songs</span>
            <span className="text-slate-600">|</span>
            <span className="inline-flex items-center gap-1 font-mono text-slate-300">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              {formatDurationHMS(activeFlatFolder.totalDuration)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {batchActions && activeTracksForDetail.length > 0 && !dragPick.isPickMode && (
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
              onPlayFolder(activeTracksForDetail);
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
            totalCount={activeTracksForDetail.length}
            playlists={playlists}
            hasLocalInPicked={activeTracksForDetail.some(
              (t) => dragPick.pickedIds.has(t.id) && t.isLocal
            )}
            onClose={dragPick.exitPickMode}
            onPickDozen={() => dragPick.pickDozen(12)}
            onPickSameArtist={dragPick.pickSameArtist}
            onPickSameAlbum={dragPick.pickSameAlbum}
            onPickAll={dragPick.pickAll}
            onClear={dragPick.clearPicked}
            onPlayPicked={() => {
              const sel = activeTracksForDetail.filter((t) => dragPick.pickedIds.has(t.id));
              batchActions.onPlayTracks(sel);
              dragPick.exitPickMode();
            }}
            onQueuePicked={() => {
              const sel = activeTracksForDetail.filter((t) => dragPick.pickedIds.has(t.id));
              batchActions.onQueueTracks(sel);
              dragPick.exitPickMode();
            }}
            onAddPickedToPlaylist={(plId) => {
              const ids = activeTracksForDetail
                .filter((t) => dragPick.pickedIds.has(t.id))
                .map((t) => t.id);
              batchActions.onAddTracksToPlaylist(plId, ids);
              dragPick.exitPickMode();
            }}
            onFavoritePicked={() => {
              const ids = activeTracksForDetail
                .filter((t) => dragPick.pickedIds.has(t.id))
                .map((t) => t.id);
              batchActions.onFavoriteTracks(ids);
              dragPick.exitPickMode();
            }}
            onDeletePicked={() => {
              const ids = activeTracksForDetail
                .filter((t) => dragPick.pickedIds.has(t.id) && t.isLocal)
                .map((t) => t.id);
              batchActions.onDeleteTracks(ids);
              dragPick.exitPickMode();
            }}
          />
        </div>
      )}

      <div className="flex-1 py-2.5 grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5 content-start">
        {activeTracksForDetail.map((tr, idx) => (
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
            placeholder={`Search in ${activeFlatFolder.label}...`}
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
        canGoBack={browseMode === 'flat' && Boolean(activeFlatFolder)}
        onBack={handleGoUp}
        backgroundContent={treeOrRootScreen}
        foregroundContent={flatDetailScreen}
      />
      {browseMode === 'flat' ? (
        activeFlatFolder ? (
          <FastScroller items={activeTracksForDetail} getLabel={(t) => t.title} />
        ) : (
          <FastScroller items={filteredFlatFolders} getLabel={(f) => f.label} />
        )
      ) : activeTracksForDetail.length > 0 ? (
        <FastScroller items={activeTracksForDetail} getLabel={(t) => t.title} />
      ) : (
        <FastScroller items={filteredTreeSubfolders} getLabel={(f) => f.name} />
      )}
    </>
  );
});

FoldersView.displayName = 'FoldersView';
