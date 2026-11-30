import React, { useState, useMemo, useRef } from 'react';
import { Search, SortAsc, ArrowLeft, Play, ChevronRight } from 'lucide-react';
import { Track, Playlist, SortOption } from '../types/music';
import { formatDurationHMS, triggerHaptic } from '../services/audioEngine';
import { TrackListItem } from './TrackListItem';
import { PredictiveBackContainer, PredictiveBackHandle } from './PredictiveBackContainer';
import { FastScroller } from './FastScroller';
import { useDragPick } from '../hooks/useDragPick';
import { SmartPickBar, SmartPickBatchActions } from './SmartPickBar';

type ArtistSubTab = 'artists' | 'album-artists' | 'composers';

interface ArtistsViewProps {
  tracks: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  playbackProgress: number;
  showWaveforms: boolean;
  sortOption: SortOption;
  playlists: Playlist[];
  canUploadToDrive: boolean;
  onOpenSort: () => void;
  onSelectTrack: (track: Track) => void;
  onPlayArtist: (tracks: Track[]) => void;
  onToggleFavorite: (trackId: string) => void;
  onEditTags: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, trackId: string) => void;
  onUploadToDrive?: (track: Track) => void;
  onDeleteLocal?: (trackId: string) => void;
  batchActions?: SmartPickBatchActions;
}

export const ArtistsView: React.FC<ArtistsViewProps> = React.memo(({
  tracks,
  currentTrack,
  isPlaying,
  playbackProgress,
  showWaveforms,
  sortOption,
  playlists,
  canUploadToDrive,
  onOpenSort,
  onSelectTrack,
  onPlayArtist,
  onToggleFavorite,
  onEditTags,
  onAddToQueue,
  onAddToPlaylist,
  onUploadToDrive,
  onDeleteLocal,
  batchActions,
}) => {
  const [subTab, setSubTab] = useState<ArtistSubTab>('artists');
  const [query, setQuery] = useState('');
  const [selectedArtist, setSelectedArtist] = useState<string | null>(null);
  const backHandleRef = useRef<PredictiveBackHandle | null>(null);

  const artists = useMemo(() => {
    const map = new Map<string, Track[]>();
    tracks.forEach((tr) => {
      if (subTab === 'artists') {
        const name = (tr.artist || 'Unknown Artist').trim();
        const arr = map.get(name) || [];
        arr.push(tr);
        map.set(name, arr);
      } else if (subTab === 'album-artists') {
        const primary =
          (tr.artist || 'Unknown Artist')
            .split(/,|;|&|feat\.|ft\./i)[0]
            ?.trim() || 'Unknown Artist';
        const arr = map.get(primary) || [];
        arr.push(tr);
        map.set(primary, arr);
      } else {
        // Composers tab groups by featured/collaborator tokens or genre attribution
        const tokens = (tr.artist || tr.genre || 'Unknown Composer')
          .split(/,|;|&/g)
          .map((s) => s.trim())
          .filter(Boolean);
        const list = tokens.length > 0 ? tokens : [tr.genre || 'Unknown Composer'];
        list.forEach((tok) => {
          const arr = map.get(tok) || [];
          arr.push(tr);
          map.set(tok, arr);
        });
      }
    });

    const list = Array.from(map.entries()).map(([name, arr]) => ({
      name,
      tracks: arr,
      coverUrl: arr.find((t) => Boolean(t.coverUrl))?.coverUrl || './icon.svg',
      totalDuration: arr.reduce((acc, t) => acc + (t.duration || 0), 0),
    }));

    list.sort((a, b) => {
      if (sortOption === 'name-desc' || sortOption === 'artist-desc') {
        return b.name.localeCompare(a.name);
      }
      if (sortOption === 'songs-asc') return a.tracks.length - b.tracks.length;
      if (sortOption === 'songs-desc') return b.tracks.length - a.tracks.length;
      if (sortOption === 'duration-desc') return b.totalDuration - a.totalDuration;
      return a.name.localeCompare(b.name);
    });

    return list;
  }, [tracks, sortOption, subTab]);

  const filteredArtists = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return artists;
    return artists.filter((a) => a.name.toLowerCase().includes(q));
  }, [artists, query]);

  const activeArtistGroup = selectedArtist
    ? artists.find((a) => a.name === selectedArtist) || null
    : null;

  const artistTracks = activeArtistGroup?.tracks || [];
  const dragPick = useDragPick({ tracks: artistTracks });

  const handleCloseArtist = () => {
    dragPick.exitPickMode();
    setSelectedArtist(null);
  };

  const detailArtistScreen = activeArtistGroup ? (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              if (backHandleRef.current) {
                backHandleRef.current.triggerBack();
              } else {
                handleCloseArtist();
              }
            }}
            className="glass-btn p-2 rounded-xl text-cyan-300 min-w-[44px] min-h-[44px] flex items-center justify-center"
            aria-label="Back to Artists"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-white truncate">
              {activeArtistGroup.name}
            </h2>
            <div className="text-[11px] text-slate-400 tabular-nums">
              {activeArtistGroup.tracks.length} songs •{' '}
              {formatDurationHMS(activeArtistGroup.totalDuration)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {batchActions && artistTracks.length > 0 && !dragPick.isPickMode && (
            <button
              type="button"
              onClick={dragPick.enterPickMode}
              className="glass-btn px-3 py-2 rounded-xl text-xs font-semibold text-slate-200 min-h-[40px]"
            >
              Pick
            </button>
          )}
          <button
            type="button"
            onClick={() => onPlayArtist(activeArtistGroup.tracks)}
            className="glass-panel-active px-3.5 py-2 rounded-xl text-cyan-200 text-xs font-bold flex items-center gap-1.5 min-h-[40px]"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Play All</span>
          </button>
        </div>
      </div>

      {dragPick.isPickMode && batchActions && (
        <SmartPickBar
          pickedCount={dragPick.pickedCount}
          totalCount={artistTracks.length}
          playlists={playlists}
          hasLocalInPicked={artistTracks.some((t) => dragPick.pickedIds.has(t.id) && t.isLocal)}
          onClose={dragPick.exitPickMode}
          onPickDozen={() => dragPick.pickDozen(12)}
          onPickSameArtist={dragPick.pickSameArtist}
          onPickSameAlbum={dragPick.pickSameAlbum}
          onPickAll={dragPick.pickAll}
          onClear={dragPick.clearPicked}
          onPlayPicked={() => {
            const sel = artistTracks.filter((t) => dragPick.pickedIds.has(t.id));
            batchActions.onPlayTracks(sel);
            dragPick.exitPickMode();
          }}
          onQueuePicked={() => {
            const sel = artistTracks.filter((t) => dragPick.pickedIds.has(t.id));
            batchActions.onQueueTracks(sel);
            dragPick.exitPickMode();
          }}
          onAddPickedToPlaylist={(plId) => {
            const ids = artistTracks.filter((t) => dragPick.pickedIds.has(t.id)).map((t) => t.id);
            batchActions.onAddTracksToPlaylist(plId, ids);
            dragPick.exitPickMode();
          }}
          onFavoritePicked={() => {
            const ids = artistTracks.filter((t) => dragPick.pickedIds.has(t.id)).map((t) => t.id);
            batchActions.onFavoriteTracks(ids);
            dragPick.exitPickMode();
          }}
          onDeletePicked={() => {
            const ids = artistTracks
              .filter((t) => dragPick.pickedIds.has(t.id) && t.isLocal)
              .map((t) => t.id);
            batchActions.onDeleteTracks(ids);
            dragPick.exitPickMode();
          }}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5">
        {activeArtistGroup.tracks.map((tr, idx) => (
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
    </div>
  ) : null;

  const placeholderText =
    subTab === 'artists'
      ? 'Search an artist...'
      : subTab === 'album-artists'
      ? 'Search an album-artist...'
      : 'Search a composer...';

  const rootArtistsScreen = (
    <div className="space-y-3">
      {/* 3-Segment Tabs: Artists | Album-Artists | Composers */}
      <div className="grid grid-cols-3 gap-1.5">
        {(
          [
            { id: 'artists', label: 'Artists' },
            { id: 'album-artists', label: 'Album-Artists' },
            { id: 'composers', label: 'Composers' },
          ] as const
        ).map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                triggerHaptic(10);
                setSubTab(tab.id);
                setSelectedArtist(null);
              }}
              className={`py-2 px-2 rounded-xl text-[11px] sm:text-xs font-bold tracking-wide transition truncate ${
                active
                  ? 'glass-panel-active text-cyan-200'
                  : 'glass-panel text-slate-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Search Bar + Sort Button */}
      <div className="flex items-center gap-2">
        <div className="modern-search-shell rounded-xl relative flex-1 flex items-center">
          <Search className="w-4 h-4 absolute left-3 text-cyan-400 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholderText}
            className="w-full bg-transparent py-2.5 pl-9 pr-3 text-xs sm:text-sm text-slate-100 placeholder-slate-400 focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            onOpenSort();
          }}
          className="glass-btn p-2.5 rounded-xl text-cyan-300 min-w-[44px] min-h-[44px] flex items-center justify-center"
          title="Sort artists"
          aria-label="Sort artists"
        >
          <SortAsc className="w-5 h-5" />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5">
        {filteredArtists.map((art) => (
          <button
            key={art.name}
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setSelectedArtist(art.name);
            }}
            className="w-full p-3 rounded-xl glass-panel hover:border-cyan-400/55 flex items-center justify-between gap-3 transition text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full overflow-hidden bg-slate-900 border border-white/15 flex-shrink-0">
                <img
                  src={art.coverUrl}
                  alt={art.name}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-100 truncate">{art.name}</div>
                <div className="text-[11px] text-slate-400 tabular-nums">
                  {art.tracks.length} {art.tracks.length === 1 ? 'song' : 'songs'} •{' '}
                  {formatDurationHMS(art.totalDuration)}
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-500 flex-shrink-0" />
          </button>
        ))}

        {filteredArtists.length === 0 && (
          <div className="col-span-full py-10 text-center rounded-xl glass-panel text-xs text-slate-400">
            No entries match &ldquo;{query}&rdquo;.
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <PredictiveBackContainer
        ref={backHandleRef}
        canGoBack={Boolean(activeArtistGroup)}
        onBack={handleCloseArtist}
        backgroundContent={rootArtistsScreen}
        foregroundContent={detailArtistScreen}
      />
      {activeArtistGroup ? (
        <FastScroller items={activeArtistGroup.tracks} getLabel={(t) => t.title} />
      ) : (
        <FastScroller items={filteredArtists} getLabel={(a) => a.name} />
      )}
    </>
  );
});

ArtistsView.displayName = 'ArtistsView';
