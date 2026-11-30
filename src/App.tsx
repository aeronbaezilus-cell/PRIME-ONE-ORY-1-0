/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Music,
  Search,
  ArrowLeft,
  X,
  MoreVertical,
  Sliders,
  Moon,
  RefreshCw,
  Settings,
  HelpCircle,
  Power,
  Image as ImageIcon,
  Cloud,
  FolderOpen,
  Play,
  CheckCircle2,
  AlertCircle,
  AudioLines,
  FileText,
  ScanSearch,
  CheckSquare,
  Loader2,
  ListMusic,
  Library,
  Folder,
  Users,
  Tag,
  Disc3,
  Bell,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  Track,
  Playlist,
  EqualizerSettings,
  PlaybackMode,
  SleepTimerState,
  SortOption,
  PrimeOneSettings,
  DEFAULT_PRIME_ONE_SETTINGS,
} from './types/music';
import {
  CustomThemeRecord,
  DEFAULT_DIY_STYLE,
  LANDSCAPE_THEMES,
  LandscapeThemeConfig,
  DEFAULT_LANDSCAPE_CONFIG,
} from './types/themeLandscape';
import { audioEngine, triggerHaptic } from './services/audioEngine';
import {
  getAllLocalTracksFromDB,
  saveLocalTrackToDB,
  deleteLocalTrackFromDB,
  getAllTrackOverridesFromDB,
  saveTrackOverrideToDB,
  getPlaylistsFromDB,
  savePlaylistsToDB,
  getSettingFromDB,
  saveSettingsToDB,
  getAllCustomThemesFromDB,
  saveCustomThemeToDB,
  deleteCustomThemeFromDB,
  TrackOverrideRecord,
} from './services/db';
import {
  initAuth,
  testFirestoreConnection,
} from './services/firebase';
import {
  ensureUserProfile,
  syncTrackToCloud,
  deleteCloudTrack,
  syncPlaylistToCloud,
  deleteCloudPlaylist,
  syncPreferencesToCloud,
  subscribeToCloudSync,
} from './services/cloudSync';
import {
  downloadDriveFileAsBlob,
  PrimeOneCloudBackup,
} from './services/googleWorkspace';
import {
  requestPersistentAudioStorage,
  updateBackgroundMediaNotification,
  clearMediaNotification,
} from './services/permissionsService';
import {
  downloadStandaloneHtml,
} from './services/githubExport';

// Components
import { ExpandablePlayerSheet } from './components/ExpandablePlayerSheet';
import { FastScroller } from './components/FastScroller';
import { GeminiStudioModal } from './components/GeminiStudioModal';
import { EqualizerModal } from './components/EqualizerModal';
import { SleepTimerModal } from './components/SleepTimerModal';
import { FileImporter } from './components/FileImporter';
import { PlaylistModal } from './components/PlaylistModal';
import { PWAInstallButton, PWAInstallHandle } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ThemeLandscapeModal } from './components/ThemeLandscapeModal';
import { WallpaperBackground } from './components/WallpaperBackground';
import { SortModal } from './components/SortModal';
import { TagEditorModal } from './components/TagEditorModal';
import { CloudDriveModal } from './components/CloudDriveModal';
import { SettingsModal } from './components/SettingsModal';
import { HelpInfoModal } from './components/HelpInfoModal';
import { LockScreenOverlay } from './components/LockScreenOverlay';
import { MediaNotificationCard } from './components/MediaNotificationCard';
import { ConfirmActionModal, ConfirmActionConfig } from './components/ConfirmActionModal';
import { TrackListItem } from './components/TrackListItem';
import { FoldersView } from './components/FoldersView';
import { PlaylistsLibraryView } from './components/PlaylistsLibraryView';
import { AlbumsGridView } from './components/AlbumsGridView';
import { ArtistsView } from './components/ArtistsView';
import { QueueView } from './components/QueueView';
import { TagsManagerView } from './components/TagsManagerView';
import { SmartPickBar, SmartPickBatchActions } from './components/SmartPickBar';
import { useDragPick } from './hooks/useDragPick';
import {
  canUseDirectoryPicker,
  collectAudioFilesFromDirectoryHandle,
  getLinkedScanDirectories,
  healLocalLibraryArtAndTags,
  pickAndSavePhoneFolder,
  processScannedAudioFiles,
  runSavedFoldersScan,
} from './services/phoneScanner';

const DEFAULT_EQ: EqualizerSettings = {
  enabled: true,
  preamp: 0,
  bands: [3, 2, 0, 1, 3],
  bassBoost: 30,
  surround: false,
  preset: 'electronic',
};

const DEFAULT_PLAYLISTS: Playlist[] = [
  {
    id: 'fav-playlist',
    name: 'Top Favorites',
    trackIds: [],
    createdAt: Date.now(),
  },
  {
    id: 'chill-playlist',
    name: 'Late Night Chill',
    trackIds: [],
    createdAt: Date.now(),
  },
];

type NavTab = 'queue' | 'library' | 'folders' | 'artists' | 'tags' | 'albums' | 'songs';

export default function App() {
  // Auth & Cloud Workspace State
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [needsWorkspaceReauth, setNeedsWorkspaceReauth] = useState(false);

  // Core Library Data
  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [cloudOnlyTracks, setCloudOnlyTracks] = useState<Partial<Track>[]>([]);
  const [overrides, setOverrides] = useState<Record<string, TrackOverrideRecord>>({});
  const [playlists, setPlaylists] = useState<Playlist[]>(DEFAULT_PLAYLISTS);

  // Playback & Queue
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackProgress, setPlaybackProgress] = useState(0);
  const [playbackMode, setPlaybackMode] = useState<PlaybackMode>('repeat-all');
  const [isShuffle, setIsShuffle] = useState(false);

  // Navigation & Filtering
  const [activeTab, setActiveTab] = useState<NavTab>('songs');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [sortOption, setSortOption] = useState<SortOption>('name-asc');

  // Menus & Modals
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const pwaInstallRef = useRef<PWAInstallHandle | null>(null);
  const [isFullPlayerOpen, setIsFullPlayerOpen] = useState(false);
  const [isEQOpen, setIsEQOpen] = useState(false);
  const [isSleepTimerOpen, setIsSleepTimerOpen] = useState(false);
  const [isImporterOpen, setIsImporterOpen] = useState(false);
  const [isPlaylistModalOpen, setIsPlaylistModalOpen] = useState(false);
  const [isLandscapeModalOpen, setIsLandscapeModalOpen] = useState(false);
  const [isSortModalOpen, setIsSortModalOpen] = useState(false);
  const [editingTagTrack, setEditingTagTrack] = useState<Track | null>(null);
  const [isCloudModalOpen, setIsCloudModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isLockScreenOpen, setIsLockScreenOpen] = useState(false);
  const [showNotificationShade, setShowNotificationShade] = useState(false);
  const [isGeminiStudioOpen, setIsGeminiStudioOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState<ConfirmActionConfig | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Non-blocking toast banner & phone scanner state
  const [toast, setToast] = useState<{ msg: string; kind?: 'info' | 'error' } | null>(null);
  const [isScanningPhone, setIsScanningPhone] = useState(false);
  const [scanStatusMsg, setScanStatusMsg] = useState('');
  const currentTrackRef = useRef<Track | null>(null);
  currentTrackRef.current = currentTrack;
  const playerSettingsRef = useRef<PrimeOneSettings>(DEFAULT_PRIME_ONE_SETTINGS);
  const autoScanInFlightRef = useRef(false);
  const lastAutoScanAtRef = useRef(0);

  // Preferences & Config
  const [eqSettings, setEqSettings] = useState<EqualizerSettings>(DEFAULT_EQ);
  const [landscapeConfig, setLandscapeConfig] =
    useState<LandscapeThemeConfig>(DEFAULT_LANDSCAPE_CONFIG);
  const [customThemes, setCustomThemes] = useState<CustomThemeRecord[]>([]);
  const [playerSettings, setPlayerSettings] =
    useState<PrimeOneSettings>(DEFAULT_PRIME_ONE_SETTINGS);
  playerSettingsRef.current = playerSettings;
  const [sleepTimer, setSleepTimer] = useState<SleepTimerState>({
    active: false,
    targetTimestamp: null,
    durationMinutes: 0,
    stopAtTrackEnd: false,
  });

  const showToast = useCallback((msg: string, kind: 'info' | 'error' = 'info') => {
    setToast({ msg, kind });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4000);
  }, []);

  // Merge Local + Cloud metadata overrides cleanly (no preloaded AI/demo tracks)
  const tracks = useMemo<Track[]>(() => {
    const seenIds = new Set<string>();
    const combined: Track[] = [];

    const mergeWithOverride = (tr: Track): Track => {
      const ov = overrides[tr.id];
      if (!ov) return tr;
      return {
        ...tr,
        ...(ov.title !== undefined ? { title: ov.title } : {}),
        ...(ov.artist !== undefined ? { artist: ov.artist } : {}),
        ...(ov.album !== undefined ? { album: ov.album } : {}),
        ...(ov.year !== undefined ? { year: ov.year } : {}),
        ...(ov.trackNumber !== undefined ? { trackNumber: ov.trackNumber } : {}),
        ...(ov.folderPath !== undefined ? { folderPath: ov.folderPath } : {}),
        ...(ov.genre !== undefined ? { genre: ov.genre } : {}),
        ...(ov.lyrics !== undefined ? { lyrics: ov.lyrics } : {}),
        ...(ov.coverUrl !== undefined ? { coverUrl: ov.coverUrl } : {}),
        ...(ov.isFavorite !== undefined ? { isFavorite: ov.isFavorite } : {}),
        ...(ov.playCount !== undefined ? { playCount: ov.playCount } : {}),
        ...(ov.lastPlayedAt !== undefined ? { lastPlayedAt: ov.lastPlayedAt } : {}),
        ...(ov.driveFileId !== undefined ? { driveFileId: ov.driveFileId } : {}),
      };
    };

    localTracks.forEach((tr) => {
      seenIds.add(tr.id);
      combined.push(mergeWithOverride(tr));
    });

    cloudOnlyTracks.forEach((ct) => {
      if (ct.id && !seenIds.has(ct.id) && ct.driveFileId) {
        seenIds.add(ct.id);
        combined.push(
          mergeWithOverride({
            id: ct.id,
            title: ct.title || 'Cloud Track',
            artist: ct.artist || 'Google Drive',
            album: ct.album || 'Prime One Cloud',
            duration: ct.duration || 180,
            url: '',
            coverUrl: ct.coverUrl,
            isLocal: false,
            source: 'drive',
            dateAdded: ct.dateAdded || Date.now(),
            genre: ct.genre,
            year: ct.year,
            trackNumber: ct.trackNumber,
            folderPath: ct.folderPath || 'Google Drive/Prime One Music',
            playCount: ct.playCount || 0,
            lastPlayedAt: ct.lastPlayedAt,
            driveFileId: ct.driveFileId,
            mimeType: ct.mimeType,
            fileSize: ct.fileSize,
            isFavorite: ct.isFavorite,
            lyrics: ct.lyrics,
            waveform: ct.waveform,
          })
        );
      }
    });

    return combined;
  }, [localTracks, cloudOnlyTracks, overrides]);

  const queueTracks = useMemo<Track[]>(() => {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const resolved = queueIds
      .map((id) => byId.get(id))
      .filter((t): t is Track => Boolean(t));
    return resolved.length > 0 ? resolved : tracks;
  }, [queueIds, tracks]);

  // Keep currentTrack synced with latest tag edits / cover art edits
  useEffect(() => {
    if (!currentTrack) return;
    const latest = tracks.find((t) => t.id === currentTrack.id);
    if (latest) {
      setCurrentTrack(latest);
      audioEngine.refreshMediaSessionMetadata(latest);
    }
  }, [tracks]);

  // Initial IndexedDB load + Firebase Auth + Connectivity Check
  useEffect(() => {
    testFirestoreConnection();

    async function loadInitialLocalData() {
      try {
        const [
          storedLocal,
          storedOverrides,
          storedPlaylists,
          storedEQ,
          storedLandscape,
          storedPlayerSettings,
          storedCustomThemes,
        ] = await Promise.all([
          getAllLocalTracksFromDB(),
          getAllTrackOverridesFromDB(),
          getPlaylistsFromDB(),
          getSettingFromDB<EqualizerSettings>('eqSettings', DEFAULT_EQ),
          getSettingFromDB<LandscapeThemeConfig>(
            'landscapeThemeConfig',
            DEFAULT_LANDSCAPE_CONFIG
          ),
          getSettingFromDB<PrimeOneSettings>(
            'primeOneSettings',
            DEFAULT_PRIME_ONE_SETTINGS
          ),
          getAllCustomThemesFromDB(),
        ]);

        if (storedLocal.length > 0) setLocalTracks(storedLocal);
        if (Object.keys(storedOverrides).length > 0) setOverrides(storedOverrides);

        if (storedPlaylists.length > 0) {
          const cleanedPlaylists = storedPlaylists.map((pl) => ({
            ...pl,
            trackIds: pl.trackIds.filter((id) => !id.startsWith('demo-')),
          }));
          setPlaylists(cleanedPlaylists);
        }

        // Purge any previously saved AI-generated custom themes so workspace stays clean
        const legacyAiThemes = storedCustomThemes.filter((t) => t.isCustomAi);
        if (legacyAiThemes.length > 0) {
          await Promise.all(legacyAiThemes.map((t) => deleteCustomThemeFromDB(t.id).catch(() => {})));
        }
        const cleanCustomThemes = storedCustomThemes.filter((t) => !t.isCustomAi);
        if (cleanCustomThemes.length > 0) setCustomThemes(cleanCustomThemes);

        setEqSettings(storedEQ);
        audioEngine.applyEqualizer(storedEQ);

        const validThemeIds = new Set([
          ...cleanCustomThemes.map((t) => t.id),
          ...LANDSCAPE_THEMES.map((t) => t.id),
        ]);
        const hasMigratedHdArt = localStorage.getItem('prime_hd_art_theme_v2') === '1';

        let normalizedLandscape: LandscapeThemeConfig;
        if (!hasMigratedHdArt) {
          normalizedLandscape = {
            ...DEFAULT_LANDSCAPE_CONFIG,
            themeWallpapers: storedLandscape.themeWallpapers || {},
            useAlbumArtFallback: true,
            blur: 0,
            dim: 0.4,
            enableAtmosphericEffects: false,
            diyStyle: {
              ...DEFAULT_DIY_STYLE,
              screenStyle: 'obsidian-glass',
            },
          };
          saveSettingsToDB('landscapeThemeConfig', normalizedLandscape).catch(() => {});
          localStorage.setItem('prime_hd_art_theme_v2', '1');
        } else {
          const safeThemeId = validThemeIds.has(storedLandscape.activeThemeId)
            ? storedLandscape.activeThemeId
            : LANDSCAPE_THEMES[0].id;
          const safeScreenStyle =
            (storedLandscape.diyStyle?.screenStyle as string) === 'medieval-iron'
              ? 'obsidian-glass'
              : storedLandscape.diyStyle?.screenStyle || 'obsidian-glass';
          normalizedLandscape = {
            ...storedLandscape,
            activeThemeId: safeThemeId,
            diyStyle: {
              ...DEFAULT_DIY_STYLE,
              ...(storedLandscape.diyStyle || {}),
              screenStyle: safeScreenStyle,
            },
          };
        }
        setLandscapeConfig(normalizedLandscape);

        setPlayerSettings(storedPlayerSettings);
        audioEngine.setPlaybackRate(storedPlayerSettings.defaultPlaybackRate || 1.0);

        // Automatically recover original embedded album artwork & ID3 tags on any tracks with dead blob: URLs
        if (storedLocal.length > 0 && storedPlayerSettings.autoExtractArt) {
          healLocalLibraryArtAndTags(storedLocal, {
            forceAll: false,
            onTrackRepaired: (repaired) => {
              setLocalTracks((prev) =>
                prev.map((t) => (t.id === repaired.id ? repaired : t))
              );
            },
          }).catch(() => {});
        }

        // Silent automatic scan if file/folder permissions were previously granted
        runSavedFoldersScan(storedLocal, {
          autoExtractArt: storedPlayerSettings.autoExtractArt,
          silentOnly: true,
          onTrackAdded: (tr) => {
            setLocalTracks((prev) =>
              prev.some((t) => t.id === tr.id) ? prev : [tr, ...prev]
            );
            setQueueIds((prev) =>
              prev.includes(tr.id) ? prev : [tr.id, ...prev]
            );
          },
          onTrackUpdated: (repaired) => {
            setLocalTracks((prev) =>
              prev.map((t) => (t.id === repaired.id ? repaired : t))
            );
          },
        }).catch(() => {});
      } catch (err) {
        console.warn('Initial storage load note:', err);
      }
    }
    loadInitialLocalData();

    const unsubAuth = initAuth(({ user: authUser, accessToken: tok, needsWorkspaceReauth: reauth }) => {
      setUser(authUser);
      setAccessToken(tok);
      setNeedsWorkspaceReauth(reauth);
    });

    return () => unsubAuth();
  }, []);

  // Firestore real-time cloud subscription when signed in
  const cloudUnsubRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (cloudUnsubRef.current) {
      cloudUnsubRef.current();
      cloudUnsubRef.current = null;
    }

    if (!user) {
      setCloudOnlyTracks([]);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        await ensureUserProfile(user);
        if (cancelled) return;
        const unsub = subscribeToCloudSync(user.uid, {
          onCloudTracks: (cloudItems) => {
            setCloudOnlyTracks(cloudItems);
            setOverrides((prev) => {
              const next = { ...prev };
              cloudItems.forEach((ct) => {
                if (!ct.id) return;
                next[ct.id] = {
                  ...next[ct.id],
                  id: ct.id,
                  ...(ct.title ? { title: ct.title } : {}),
                  ...(ct.artist ? { artist: ct.artist } : {}),
                  ...(ct.album ? { album: ct.album } : {}),
                  ...(ct.year !== undefined ? { year: ct.year } : {}),
                  ...(ct.trackNumber !== undefined ? { trackNumber: ct.trackNumber } : {}),
                  ...(ct.folderPath !== undefined ? { folderPath: ct.folderPath } : {}),
                  ...(ct.genre !== undefined ? { genre: ct.genre } : {}),
                  ...(ct.lyrics !== undefined ? { lyrics: ct.lyrics } : {}),
                  ...(ct.coverUrl !== undefined ? { coverUrl: ct.coverUrl } : {}),
                  ...(ct.isFavorite !== undefined ? { isFavorite: ct.isFavorite } : {}),
                  ...(ct.playCount !== undefined ? { playCount: ct.playCount } : {}),
                  ...(ct.lastPlayedAt !== undefined ? { lastPlayedAt: ct.lastPlayedAt } : {}),
                  ...(ct.driveFileId !== undefined ? { driveFileId: ct.driveFileId } : {}),
                };
              });
              return next;
            });
          },
          onCloudPlaylists: (cloudPl) => {
            if (cloudPl.length > 0) {
              setPlaylists(cloudPl);
              savePlaylistsToDB(cloudPl);
            }
          },
          onCloudPreferences: (prefs) => {
            if (prefs.eq) {
              setEqSettings(prefs.eq);
              audioEngine.applyEqualizer(prefs.eq);
              saveSettingsToDB('eqSettings', prefs.eq);
            }
            if (prefs.landscape) {
              setLandscapeConfig((prev) => {
                const merged: LandscapeThemeConfig = {
                  ...prev,
                  ...prefs.landscape,
                  themeWallpapers: {
                    ...prev.themeWallpapers,
                    ...(prefs.landscape?.themeWallpapers || {}),
                  },
                };
                saveSettingsToDB('landscapeThemeConfig', merged);
                return merged;
              });
            }
            if (prefs.playerSettings) {
              setPlayerSettings((prev) => {
                const merged = { ...prev, ...prefs.playerSettings };
                saveSettingsToDB('primeOneSettings', merged);
                return merged;
              });
            }
          },
        });
        cloudUnsubRef.current = unsub;
      } catch (err) {
        console.warn('Cloud sync setup warning:', err);
      }
    })();

    return () => {
      cancelled = true;
      if (cloudUnsubRef.current) {
        cloudUnsubRef.current();
        cloudUnsubRef.current = null;
      }
    };
  }, [user]);

  // Playback progress loop for waveforms (runs only during active playback)
  useEffect(() => {
    if (!isPlaying) return;
    const syncProgress = () => {
      const cur = audioEngine.getCurrentTime();
      const dur = audioEngine.getDuration();
      if (dur > 0) {
        const next = cur / dur;
        setPlaybackProgress((prev) => (Math.abs(next - prev) >= 0.008 ? next : prev));
      }
    };
    syncProgress();
    const interval = setInterval(syncProgress, 550);
    return () => clearInterval(interval);
  }, [isPlaying]);

  // Update background notification when track, favorite, or playing state changes
  useEffect(() => {
    if (playerSettings.enableNotifications && currentTrack) {
      updateBackgroundMediaNotification(currentTrack, isPlaying, true);
    }
  }, [
    currentTrack?.id,
    currentTrack?.title,
    currentTrack?.artist,
    currentTrack?.coverUrl,
    currentTrack?.isFavorite,
    isPlaying,
    playerSettings.enableNotifications,
  ]);

  // Keep Screen Awake when configured globally
  useEffect(() => {
    let sentinel: WakeLockSentinel | null = null;
    if (playerSettings.keepScreenAwake && isPlaying && 'wakeLock' in navigator) {
      navigator.wakeLock
        .request('screen')
        .then((s) => {
          sentinel = s;
        })
        .catch(() => {});
    }
    return () => {
      if (sentinel) sentinel.release().catch(() => {});
    };
  }, [playerSettings.keepScreenAwake, isPlaying]);

  // Record playCount + lastPlayedAt + hydrate Drive binary if needed
  const handleSelectTrack = useCallback(
    async (track: Track) => {
      triggerHaptic(20);
      let playableTrack = track;

      // Download Drive binary if track is cloud-only and lacks URL
      if (!playableTrack.url && playableTrack.driveFileId) {
        if (!accessToken) {
          showToast('Connect Google Drive to stream this cloud track.', 'error');
          setIsCloudModalOpen(true);
          return;
        }
        try {
          showToast(`Downloading "${playableTrack.title}" from Google Drive...`);
          const blob = await downloadDriveFileAsBlob(accessToken, playableTrack.driveFileId);
          const url = URL.createObjectURL(blob);
          playableTrack = { ...playableTrack, url, fileBlob: blob, isLocal: true };
          await saveLocalTrackToDB(playableTrack);
          setLocalTracks((prev) => [
            playableTrack,
            ...prev.filter((t) => t.id !== playableTrack.id),
          ]);
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : 'Could not stream Drive audio file.',
            'error'
          );
          return;
        }
      }

      const now = Date.now();
      const nextCount = (playableTrack.playCount || 0) + 1;
      const updatedTrack: Track = {
        ...playableTrack,
        playCount: nextCount,
        lastPlayedAt: now,
      };

      setCurrentTrack(updatedTrack);
      audioEngine.playTrack(updatedTrack);
      setIsPlaying(true);

      // Persist playCount locally & to cloud
      const ov: TrackOverrideRecord = {
        ...overrides[updatedTrack.id],
        id: updatedTrack.id,
        playCount: nextCount,
        lastPlayedAt: now,
      };
      setOverrides((prev) => ({ ...prev, [updatedTrack.id]: ov }));
      saveTrackOverrideToDB(ov);
      if (updatedTrack.isLocal) saveLocalTrackToDB(updatedTrack);
      if (user) {
        syncTrackToCloud(user.uid, updatedTrack).catch(() => {});
      }
    },
    [accessToken, overrides, user, showToast]
  );

  // Next / Prev / Ended handlers
  const handleNextTrack = useCallback(() => {
    triggerHaptic(15);
    const pool = queueTracks.length > 0 ? queueTracks : tracks;
    if (pool.length === 0) return;

    if (isShuffle) {
      const randomIndex = Math.floor(Math.random() * pool.length);
      handleSelectTrack(pool[randomIndex]);
      return;
    }

    const currentIndex = pool.findIndex((t) => t.id === currentTrack?.id);
    const nextIndex = (currentIndex + 1) % pool.length;
    handleSelectTrack(pool[nextIndex]);
  }, [queueTracks, tracks, currentTrack, isShuffle, handleSelectTrack]);

  const handlePrevTrack = useCallback(() => {
    triggerHaptic(15);
    const pool = queueTracks.length > 0 ? queueTracks : tracks;
    if (pool.length === 0) return;

    if (audioEngine.getCurrentTime() > 3) {
      audioEngine.seek(0);
      return;
    }

    const currentIndex = pool.findIndex((t) => t.id === currentTrack?.id);
    const prevIndex = (currentIndex - 1 + pool.length) % pool.length;
    handleSelectTrack(pool[prevIndex]);
  }, [queueTracks, tracks, currentTrack, handleSelectTrack]);

  const handleTrackEnded = useCallback(() => {
    if (playbackMode === 'repeat-one' && currentTrack) {
      audioEngine.seek(0);
      audioEngine.playTrack(currentTrack);
      setIsPlaying(true);
      return;
    }

    if (sleepTimer.active && sleepTimer.stopAtTrackEnd) {
      audioEngine.pause();
      setIsPlaying(false);
      setSleepTimer({
        active: false,
        targetTimestamp: null,
        durationMinutes: 0,
        stopAtTrackEnd: false,
      });
      return;
    }

    handleNextTrack();
  }, [playbackMode, currentTrack, sleepTimer, handleNextTrack]);

  const handleTogglePlay = useCallback(() => {
    triggerHaptic(20);
    if (!currentTrack) {
      if (tracks.length > 0) handleSelectTrack(tracks[0]);
      return;
    }

    if (isPlaying) {
      audioEngine.pause();
      setIsPlaying(false);
    } else {
      audioEngine.resume();
      setIsPlaying(true);
    }
  }, [currentTrack, tracks, isPlaying, handleSelectTrack]);

  const handleCloseAppSession = useCallback(() => {
    triggerHaptic(20);
    audioEngine.pause();
    setIsPlaying(false);
    clearMediaNotification();
    setOverflowMenuOpen(false);
    setShowNotificationShade(false);
    setIsFullPlayerOpen(false);
    setIsLockScreenOpen(false);
    showToast('Prime One playback paused & media notification cleared.');
  }, [showToast]);

  const handleToggleFavoriteRef = useRef<(trackId: string) => void>(() => {});

  // Register AudioEngine callbacks + Headset disconnect + Service Worker Media Actions
  useEffect(() => {
    audioEngine.setCallbacks({
      onEnded: handleTrackEnded,
      onPrev: handlePrevTrack,
      onNext: handleNextTrack,
      onStop: handleCloseAppSession,
      onPlayState: (playing) => setIsPlaying(playing),
      onHeadsetDisconnect: () => {
        if (playerSettings.headsetAutoPause && audioEngine.isPlaying()) {
          audioEngine.pause();
          setIsPlaying(false);
          showToast('Audio output disconnected — playback paused.');
        }
      },
    });
  }, [handleTrackEnded, handlePrevTrack, handleNextTrack, handleCloseAppSession, playerSettings.headsetAutoPause, showToast]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'PRIME_ONE_MEDIA_ACTION') {
        const action = event.data.action;
        if (action === 'play_pause') handleTogglePlay();
        else if (action === 'next') handleNextTrack();
        else if (action === 'prev') handlePrevTrack();
        else if (action === 'favorite') {
          if (currentTrackRef.current) {
            handleToggleFavoriteRef.current(currentTrackRef.current.id);
          }
        } else if (action === 'close') {
          handleCloseAppSession();
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [handleTogglePlay, handleNextTrack, handlePrevTrack, handleCloseAppSession]);

  // Preference Updaters (Local + Firestore Sync)
  const pushPrefsToCloud = useCallback(
    (nextEq: EqualizerSettings, nextLand: LandscapeThemeConfig, nextPlayer: PrimeOneSettings) => {
      if (user) {
        syncPreferencesToCloud(user.uid, nextEq, nextLand, nextPlayer).catch(() => {});
      }
    },
    [user]
  );

  const handleUpdateEQ = (newSettings: EqualizerSettings) => {
    setEqSettings(newSettings);
    saveSettingsToDB('eqSettings', newSettings);
    pushPrefsToCloud(newSettings, landscapeConfig, playerSettings);
  };

  const handleUpdateLandscape = (newConfig: LandscapeThemeConfig) => {
    setLandscapeConfig(newConfig);
    saveSettingsToDB('landscapeThemeConfig', newConfig);
    pushPrefsToCloud(eqSettings, newConfig, playerSettings);
  };

  const handleSaveCustomTheme = async (theme: CustomThemeRecord) => {
    await saveCustomThemeToDB(theme);
    setCustomThemes((prev) => [theme, ...prev.filter((t) => t.id !== theme.id)]);
    showToast(`Added "${theme.name}" to Themes Collection.`);
  };

  const handleDeleteCustomTheme = async (themeId: string) => {
    await deleteCustomThemeFromDB(themeId);
    setCustomThemes((prev) => prev.filter((t) => t.id !== themeId));
    if (landscapeConfig.activeThemeId === themeId) {
      handleUpdateLandscape({
        ...landscapeConfig,
        activeThemeId: LANDSCAPE_THEMES[0].id,
      });
    }
    showToast('Deleted custom theme.');
  };

  const handleUpdatePlayerSettings = (nextSettings: PrimeOneSettings) => {
    setPlayerSettings(nextSettings);
    saveSettingsToDB('primeOneSettings', nextSettings);
    audioEngine.setPlaybackRate(nextSettings.defaultPlaybackRate || 1.0);
    pushPrefsToCloud(eqSettings, landscapeConfig, nextSettings);
  };

  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;

  // Track Actions (memoized so React.memo TrackListItem never gets invalidated on progress ticks)
  const handleToggleFavorite = useCallback(
    (trackId: string) => {
      triggerHaptic(20);
      const target = tracksRef.current.find((t) => t.id === trackId);
      if (!target) return;
      const nextFav = !target.isFavorite;
      const ov: TrackOverrideRecord = {
        ...overridesRef.current[trackId],
        id: trackId,
        isFavorite: nextFav,
      };
      setOverrides((prev) => ({ ...prev, [trackId]: ov }));
      saveTrackOverrideToDB(ov);

      if (user) {
        syncTrackToCloud(user.uid, { ...target, isFavorite: nextFav }).catch(() => {});
      }
    },
    [user]
  );
  handleToggleFavoriteRef.current = handleToggleFavorite;

  const handleSaveEditedTags = async (updatedTrack: Track, applyCoverToAlbum: boolean) => {
    const newOv: TrackOverrideRecord = {
      ...overrides[updatedTrack.id],
      id: updatedTrack.id,
      title: updatedTrack.title,
      artist: updatedTrack.artist,
      album: updatedTrack.album,
      year: updatedTrack.year,
      trackNumber: updatedTrack.trackNumber,
      folderPath: updatedTrack.folderPath,
      genre: updatedTrack.genre,
      lyrics: updatedTrack.lyrics,
      coverUrl: updatedTrack.coverUrl,
    };

    const nextOverrides: Record<string, TrackOverrideRecord> = {
      ...overrides,
      [updatedTrack.id]: newOv,
    };

    await saveTrackOverrideToDB(newOv);
    if (updatedTrack.isLocal) {
      await saveLocalTrackToDB(updatedTrack);
      setLocalTracks((prev) => prev.map((t) => (t.id === updatedTrack.id ? updatedTrack : t)));
    }
    if (user) {
      syncTrackToCloud(user.uid, updatedTrack).catch(() => {});
    }

    if (applyCoverToAlbum && updatedTrack.coverUrl && updatedTrack.album) {
      for (const tr of tracks) {
        if (tr.album === updatedTrack.album && tr.id !== updatedTrack.id) {
          const siblingOv: TrackOverrideRecord = {
            ...nextOverrides[tr.id],
            id: tr.id,
            coverUrl: updatedTrack.coverUrl,
          };
          nextOverrides[tr.id] = siblingOv;
          saveTrackOverrideToDB(siblingOv);
          if (tr.isLocal) {
            saveLocalTrackToDB({ ...tr, coverUrl: updatedTrack.coverUrl });
          }
          if (user) {
            syncTrackToCloud(user.uid, { ...tr, coverUrl: updatedTrack.coverUrl }).catch(() => {});
          }
        }
      }
    }

    setOverrides(nextOverrides);
    showToast(`Saved ID3 tags & artwork for "${updatedTrack.title}"!`);
  };

  const handleTracksImported = useCallback(
    (newTracks: Track[]) => {
      setLocalTracks((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const uniqueNew = newTracks.filter((t) => !existingIds.has(t.id));
        return [...uniqueNew, ...prev];
      });
      setQueueIds((prev) => [...newTracks.map((t) => t.id), ...prev]);
      if (user) {
        newTracks.forEach((tr) => syncTrackToCloud(user.uid, tr).catch(() => {}));
      }
      if (newTracks.length > 0) {
        handleSelectTrack(newTracks[0]);
        showToast(`Imported ${newTracks.length} track(s) with original art & tags!`);
      }
    },
    [user, handleSelectTrack, showToast]
  );

  const handleTracksUpdated = useCallback(
    (updatedList: Track[]) => {
      if (updatedList.length === 0) return;
      const byId = new Map(updatedList.map((t) => [t.id, t]));
      setLocalTracks((prev) => prev.map((t) => byId.get(t.id) || t));
      if (user) {
        updatedList.forEach((tr) => syncTrackToCloud(user.uid, tr).catch(() => {}));
      }
    },
    [user]
  );

  const handleLiveTrackDiscovered = useCallback(
    (track: Track) => {
      setLocalTracks((prev) =>
        prev.some((t) => t.id === track.id) ? prev : [track, ...prev]
      );
      setQueueIds((prev) =>
        prev.includes(track.id) ? prev : [track.id, ...prev]
      );
      if (user) {
        syncTrackToCloud(user.uid, track).catch(() => {});
      }
    },
    [user]
  );

  // Silent background scan whenever app returns to foreground if file permissions are already granted
  useEffect(() => {
    const runSilentAutoScan = () => {
      if (autoScanInFlightRef.current || isScanningPhone) return;
      const now = Date.now();
      if (now - lastAutoScanAtRef.current < 10000) return;
      lastAutoScanAtRef.current = now;
      autoScanInFlightRef.current = true;
      runSavedFoldersScan(tracksRef.current, {
        autoExtractArt: playerSettingsRef.current.autoExtractArt,
        silentOnly: true,
        onTrackAdded: handleLiveTrackDiscovered,
        onTrackUpdated: (tr) => handleTracksUpdated([tr]),
      })
        .catch(() => {})
        .finally(() => {
          autoScanInFlightRef.current = false;
        });
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') runSilentAutoScan();
    };
    window.addEventListener('focus', runSilentAutoScan);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', runSilentAutoScan);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isScanningPhone, handleLiveTrackDiscovered, handleTracksUpdated]);

  const handleQuickScanPhone = useCallback(async () => {
    if (isScanningPhone) return;
    triggerHaptic(18);
    requestPersistentAudioStorage().catch(() => {});

    const linked = await getLinkedScanDirectories();
    if (linked.length > 0) {
      setIsScanningPhone(true);
      setScanStatusMsg('Scanning saved internal folders...');
      let firstAdded: Track | null = null;
      try {
        const res = await runSavedFoldersScan(tracksRef.current, {
          autoExtractArt: playerSettings.autoExtractArt,
          onProgress: setScanStatusMsg,
          onFolderDiscovered: (folder) => setScanStatusMsg(`Found folder: ${folder}`),
          onTrackAdded: (tr) => {
            handleLiveTrackDiscovered(tr);
            if (!firstAdded) {
              firstAdded = tr;
              if (!currentTrackRef.current) handleSelectTrack(tr);
            }
          },
          onTrackUpdated: (tr) => handleTracksUpdated([tr]),
        });
        if (res.added.length > 0) {
          showToast(
            `Scanned phone: added ${res.added.length} new song(s)${
              res.updated.length ? ` & updated ${res.updated.length}` : ''
            }!`
          );
        } else if (res.updated.length > 0) {
          showToast(`Synced folders & artwork on ${res.updated.length} song(s)!`);
        } else if (res.skippedCount > 0) {
          showToast(`Phone scan complete — all ${res.skippedCount} songs are up to date.`);
        } else {
          showToast('No new audio files found in linked folders.');
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Phone scan failed.', 'error');
      } finally {
        setIsScanningPhone(false);
        setScanStatusMsg('');
      }
      return;
    }

    if (canUseDirectoryPicker()) {
      try {
        const rec = await pickAndSavePhoneFolder();
        if (!rec) {
          setIsImporterOpen(true);
          return;
        }
        setIsScanningPhone(true);
        setScanStatusMsg(`Scanning "${rec.name}" & internal subfolders...`);
        const candidates = await collectAudioFilesFromDirectoryHandle(
          rec.handle,
          undefined,
          12,
          (folder) => setScanStatusMsg(`Found folder: ${folder}`)
        );
        if (candidates.length === 0) {
          showToast(`No audio files found inside "${rec.name}". Try selecting Internal Storage, Music, or Download.`, 'error');
          setIsScanningPhone(false);
          setScanStatusMsg('');
          return;
        }
        let firstAdded: Track | null = null;
        const res = await processScannedAudioFiles(candidates, tracksRef.current, {
          autoExtractArt: playerSettings.autoExtractArt,
          onProgress: (done, total, name) => setScanStatusMsg(`Scanning (${done}/${total}): ${name}`),
          onTrackAdded: (tr) => {
            handleLiveTrackDiscovered(tr);
            if (!firstAdded) {
              firstAdded = tr;
              if (!currentTrackRef.current) handleSelectTrack(tr);
            }
          },
          onTrackUpdated: (tr) => handleTracksUpdated([tr]),
        });
        if (res.added.length > 0) {
          showToast(`Scanned "${rec.name}": added ${res.added.length} song(s) & internal folders!`);
        } else if (res.updated.length > 0) {
          showToast(`Synced folders & original artwork on ${res.updated.length} song(s)!`);
        } else {
          showToast(`All ${res.skippedCount} song(s) in "${rec.name}" already in library.`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg && !/abort|cancel/i.test(msg)) {
          setIsImporterOpen(true);
        }
      } finally {
        setIsScanningPhone(false);
        setScanStatusMsg('');
      }
      return;
    }

    // Mobile browsers without File System Access API open the full Scan & Import sheet
    setIsImporterOpen(true);
  }, [
    isScanningPhone,
    playerSettings.autoExtractArt,
    handleTracksUpdated,
    handleLiveTrackDiscovered,
    showToast,
    handleSelectTrack,
  ]);

  const handleTrackAddedOrUpdated = (track: Track) => {
    setLocalTracks((prev) => {
      const exists = prev.some((t) => t.id === track.id);
      return exists ? prev.map((t) => (t.id === track.id ? track : t)) : [track, ...prev];
    });
    if (user) {
      syncTrackToCloud(user.uid, track).catch(() => {});
    }
  };

  const handleDeleteLocalTrack = useCallback(
    async (trackId: string) => {
      triggerHaptic(20);
      await deleteLocalTrackFromDB(trackId);
      setLocalTracks((prev) => prev.filter((t) => t.id !== trackId));
      setQueueIds((prev) => prev.filter((id) => id !== trackId));
      if (user) {
        deleteCloudTrack(user.uid, trackId).catch(() => {});
      }
      if (currentTrack?.id === trackId) {
        audioEngine.pause();
        setIsPlaying(false);
        setCurrentTrack(null);
      }
      showToast('Removed track from device storage.');
    },
    [user, currentTrack?.id, showToast]
  );

  // Playlist Actions
  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;

  const handleCreatePlaylist = useCallback(
    (name: string) => {
      const newPl: Playlist = {
        id: `pl-${Date.now()}`,
        name,
        trackIds: [],
        createdAt: Date.now(),
      };
      const updated = [...playlistsRef.current, newPl];
      setPlaylists(updated);
      savePlaylistsToDB(updated);
      if (user) syncPlaylistToCloud(user.uid, newPl).catch(() => {});
    },
    [user]
  );

  const handleDeletePlaylist = useCallback(
    (id: string) => {
      const updated = playlistsRef.current.filter((p) => p.id !== id);
      setPlaylists(updated);
      savePlaylistsToDB(updated);
      if (user) deleteCloudPlaylist(user.uid, id).catch(() => {});
    },
    [user]
  );

  const handleAddTrackToPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      let targetPl: Playlist | null = null;
      const updated = playlistsRef.current.map((p) => {
        if (p.id === playlistId && !p.trackIds.includes(trackId)) {
          targetPl = { ...p, trackIds: [...p.trackIds, trackId] };
          return targetPl;
        }
        return p;
      });
      setPlaylists(updated);
      savePlaylistsToDB(updated);
      if (user && targetPl) syncPlaylistToCloud(user.uid, targetPl).catch(() => {});
      showToast('Added track to playlist.');
    },
    [user, showToast]
  );

  const handleRemoveTrackFromPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      let targetPl: Playlist | null = null;
      const updated = playlistsRef.current.map((p) => {
        if (p.id === playlistId) {
          targetPl = { ...p, trackIds: p.trackIds.filter((id) => id !== trackId) };
          return targetPl;
        }
        return p;
      });
      setPlaylists(updated);
      savePlaylistsToDB(updated);
      if (user && targetPl) syncPlaylistToCloud(user.uid, targetPl).catch(() => {});
    },
    [user]
  );

  // Queue Helpers
  const handlePlayCollection = useCallback(
    (collectionTracks: Track[], shuffleFirst = false) => {
      if (collectionTracks.length === 0) return;
      const ordered = shuffleFirst
        ? [...collectionTracks].sort(() => Math.random() - 0.5)
        : collectionTracks;
      setQueueIds(ordered.map((t) => t.id));
      if (shuffleFirst) setIsShuffle(true);
      handleSelectTrack(ordered[0]);
    },
    [handleSelectTrack]
  );

  const handleAddToQueue = useCallback(
    (track: Track) => {
      triggerHaptic(10);
      setQueueIds((prev) => (prev.includes(track.id) ? prev : [...prev, track.id]));
      showToast(`Added "${track.title}" to queue.`);
    },
    [showToast]
  );

  const openCloudModal = useCallback(() => setIsCloudModalOpen(true), []);
  const openSortModal = useCallback(() => setIsSortModalOpen(true), []);
  const openSettingsModal = useCallback(() => setIsSettingsOpen(true), []);
  const openImporterModal = useCallback(() => setIsImporterOpen(true), []);
  const openEQModal = useCallback(() => setIsEQOpen(true), []);
  const openSleepTimerModal = useCallback(() => setIsSleepTimerOpen(true), []);
  const openWallpaperModal = useCallback(() => setIsLandscapeModalOpen(true), []);
  const handlePlayCollectionOrdered = useCallback(
    (list: Track[]) => handlePlayCollection(list, false),
    [handlePlayCollection]
  );
  const handleToggleRepeat = useCallback(() => {
    triggerHaptic(15);
    setPlaybackMode((p) =>
      p === 'off' ? 'repeat-all' : p === 'repeat-all' ? 'repeat-one' : 'off'
    );
  }, []);
  const handleToggleShuffle = useCallback(() => {
    triggerHaptic(15);
    setIsShuffle((p) => !p);
  }, []);
  const handleRemoveFromQueue = useCallback(
    (id: string) => setQueueIds((prev) => prev.filter((item) => item !== id)),
    []
  );
  const handleMoveToTop = useCallback((idx: number) => {
    setQueueIds((prev) => {
      const copy = [...prev];
      const [picked] = copy.splice(idx, 1);
      copy.unshift(picked);
      return copy;
    });
  }, []);
  const handleMoveQueueTrack = useCallback((fromIdx: number, toIdx: number) => {
    setQueueIds((prev) => {
      if (
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= prev.length ||
        toIdx >= prev.length ||
        fromIdx === toIdx
      ) {
        return prev;
      }
      const copy = [...prev];
      const [picked] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, picked);
      return copy;
    });
  }, []);
  const handleShuffleQueue = useCallback(() => {
    setIsShuffle(true);
    setQueueIds((prev) => [...prev].sort(() => Math.random() - 0.5));
    showToast('Playing queue shuffled.');
  }, [showToast]);
  const handleClearQueue = useCallback(() => setQueueIds([]), []);

  // Restore backup helper (from Google Drive or Local JSON)
  const handleRestoreBackup = (raw: PrimeOneCloudBackup | unknown) => {
    const data = raw as Partial<PrimeOneCloudBackup>;
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.playlists)) {
      setPlaylists(data.playlists);
      savePlaylistsToDB(data.playlists);
    }
    if (data.eqSettings) handleUpdateEQ(data.eqSettings);
    if (data.landscapeConfig) handleUpdateLandscape(data.landscapeConfig);
    if (data.playerSettings) handleUpdatePlayerSettings(data.playerSettings);
    if (Array.isArray(data.tracks)) {
      const nextOv: Record<string, TrackOverrideRecord> = { ...overrides };
      data.tracks.forEach((tr) => {
        if (!tr.id) return;
        const rec: TrackOverrideRecord = {
          id: tr.id,
          title: tr.title,
          artist: tr.artist,
          album: tr.album,
          year: tr.year,
          trackNumber: tr.trackNumber,
          folderPath: tr.folderPath,
          genre: tr.genre,
          lyrics: tr.lyrics,
          coverUrl: tr.coverUrl,
          isFavorite: tr.isFavorite,
          playCount: tr.playCount,
          lastPlayedAt: tr.lastPlayedAt,
          driveFileId: tr.driveFileId,
        };
        nextOv[tr.id] = rec;
        saveTrackOverrideToDB(rec);
      });
      setOverrides(nextOv);
    }
    showToast('Backup restored onto Prime One!');
  };

  // Unique Genres & Filtered Songs View
  const genres = useMemo(() => {
    const set = new Set<string>();
    tracks.forEach((t) => {
      if (t.genre) set.add(t.genre);
    });
    return ['All', ...Array.from(set)];
  }, [tracks]);

  const displayedSongs = useMemo(() => {
    let list = [...tracks];
    if (selectedGenre !== 'All') {
      list = list.filter((t) => t.genre === selectedGenre);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => {
      switch (sortOption) {
        case 'name-desc':
          return b.title.localeCompare(a.title);
        case 'artist-asc':
          return a.artist.localeCompare(b.artist);
        case 'artist-desc':
          return b.artist.localeCompare(a.artist);
        case 'duration-asc':
          return a.duration - b.duration;
        case 'duration-desc':
          return b.duration - a.duration;
        case 'year-asc':
          return (a.year || '0').localeCompare(b.year || '0');
        case 'year-desc':
          return (b.year || '0').localeCompare(a.year || '0');
        case 'updated-asc':
          return a.dateAdded - b.dateAdded;
        case 'updated-desc':
          return b.dateAdded - a.dateAdded;
        case 'songs-desc':
          return (b.playCount || 0) - (a.playCount || 0);
        case 'name-asc':
        default:
          return a.title.localeCompare(b.title);
      }
    });
    return list;
  }, [tracks, selectedGenre, searchQuery, sortOption]);

  const displayedSongsRef = useRef(displayedSongs);
  displayedSongsRef.current = displayedSongs;
  const handleSelectFromSongs = useCallback(
    (tr: Track) => {
      setQueueIds(displayedSongsRef.current.map((x) => x.id));
      handleSelectTrack(tr);
    },
    [handleSelectTrack]
  );

  const songsDragPick = useDragPick({ tracks: displayedSongs });

  const batchActions = useMemo<SmartPickBatchActions>(
    () => ({
      onPlayTracks: (picked) => {
        if (picked.length === 0) return;
        setQueueIds(picked.map((t) => t.id));
        handleSelectTrack(picked[0]);
        showToast(`Playing ${picked.length} picked song(s).`);
      },
      onQueueTracks: (picked) => {
        if (picked.length === 0) return;
        const incoming = picked.map((t) => t.id);
        setQueueIds((prev) => {
          const existing = new Set(prev);
          return [...prev, ...incoming.filter((id) => !existing.has(id))];
        });
        showToast(`Added ${picked.length} song(s) to queue.`);
      },
      onAddTracksToPlaylist: (playlistId, ids) => {
        if (ids.length === 0) return;
        let updatedTarget: Playlist | null = null;
        const nextPlaylists = playlistsRef.current.map((pl) => {
          if (pl.id !== playlistId) return pl;
          const existing = new Set(pl.trackIds);
          const merged = [...pl.trackIds, ...ids.filter((id) => !existing.has(id))];
          updatedTarget = { ...pl, trackIds: merged };
          return updatedTarget;
        });
        setPlaylists(nextPlaylists);
        savePlaylistsToDB(nextPlaylists);
        if (user && updatedTarget) syncPlaylistToCloud(user.uid, updatedTarget).catch(() => {});
        showToast(`Added ${ids.length} song(s) to playlist.`);
      },
      onFavoriteTracks: (ids) => {
        if (ids.length === 0) return;
        const nextOverrides = { ...overridesRef.current };
        ids.forEach((id) => {
          const ov: TrackOverrideRecord = {
            ...nextOverrides[id],
            id,
            isFavorite: true,
          };
          nextOverrides[id] = ov;
          saveTrackOverrideToDB(ov);
          if (user) {
            const tr = tracksRef.current.find((t) => t.id === id);
            if (tr) syncTrackToCloud(user.uid, { ...tr, isFavorite: true }).catch(() => {});
          }
        });
        setOverrides(nextOverrides);
        showToast(`Marked ${ids.length} song(s) as favorite.`);
      },
      onDeleteTracks: async (ids) => {
        if (ids.length === 0) return;
        const idSet = new Set(ids);
        await Promise.all(ids.map((id) => deleteLocalTrackFromDB(id).catch(() => {})));
        setLocalTracks((prev) => prev.filter((t) => !idSet.has(t.id)));
        setQueueIds((prev) => prev.filter((id) => !idSet.has(id)));
        if (user) {
          ids.forEach((id) => deleteCloudTrack(user.uid, id).catch(() => {}));
        }
        if (currentTrack && idSet.has(currentTrack.id)) {
          audioEngine.pause();
          setIsPlaying(false);
          setCurrentTrack(null);
        }
        showToast(`Removed ${ids.length} local song(s).`);
      },
    }),
    [handleSelectTrack, showToast, user, currentTrack]
  );

  const landscapeRef = useRef(landscapeConfig);
  landscapeRef.current = landscapeConfig;
  const handleToggleSongArtBackground = useCallback(() => {
    const nextConfig: LandscapeThemeConfig = {
      ...landscapeRef.current,
      useAlbumArtFallback: !landscapeRef.current.useAlbumArtFallback,
    };
    setLandscapeConfig(nextConfig);
    saveSettingsToDB('landscapeThemeConfig', nextConfig);
    pushPrefsToCloud(eqSettings, nextConfig, playerSettings);
  }, [eqSettings, playerSettings, pushPrefsToCloud]);

  const sortModalTitle =
    activeTab === 'albums'
      ? 'Sort albums by...'
      : activeTab === 'folders'
      ? 'Sort folders by...'
      : activeTab === 'artists'
      ? 'Sort artists by...'
      : 'Sort songs by...';

  const resolvedDiy = useMemo(
    () => ({ ...DEFAULT_DIY_STYLE, ...(landscapeConfig.diyStyle || {}) }),
    [landscapeConfig.diyStyle]
  );

  const activeThemeMeta = useMemo(() => {
    const all = [...customThemes, ...LANDSCAPE_THEMES];
    return all.find((t) => t.id === landscapeConfig.activeThemeId) || LANDSCAPE_THEMES[0];
  }, [customThemes, landscapeConfig.activeThemeId]);

  const effectiveAccentHex = resolvedDiy.customPrimaryHex || activeThemeMeta.accentHex || '#d4a853';
  const effectiveSecondaryHex = resolvedDiy.customSecondaryHex || '#9e1c24';
  const effectiveSurfaceHex =
    resolvedDiy.customSurfaceHex ||
    (resolvedDiy.screenStyle === 'amoled-black' ? '#000000' : '#0e0c11');

  const rootStyle = useMemo(
    () =>
      ({
        '--prime-accent': effectiveAccentHex,
        '--prime-accent-2': effectiveSecondaryHex,
        '--prime-surface': effectiveSurfaceHex,
        '--prime-glow': String(resolvedDiy.glowIntensity ?? 0.35),
      }) as React.CSSProperties,
    [effectiveAccentHex, effectiveSecondaryHex, effectiveSurfaceHex, resolvedDiy.glowIntensity]
  );

  return (
    <div
      style={rootStyle}
      data-screen-style={resolvedDiy.screenStyle}
      data-icon-pack={resolvedDiy.iconPack}
      data-icon-shape={resolvedDiy.iconShape}
      data-card-radius={resolvedDiy.cardRadius}
      className="prime-root relative min-h-screen text-slate-100 flex flex-col font-sans select-none antialiased bg-transparent"
    >
      {/* Full-Screen Thematic Landscape Wallpaper + Atmospheric Overlay */}
      <WallpaperBackground
        config={landscapeConfig}
        customThemes={customThemes}
        currentTrackCover={currentTrack?.coverUrl}
      />

      {/* Compact Sticky Top Chrome + 9-Icon Navigation Bar */}
      <header className="prime-header sticky top-0 z-30 bg-[#070b14]/75 backdrop-blur-xl border-b border-white/10 pt-safe shadow-lg">
        {/* Top Brand & Quick Controls */}
        <div className="w-full max-w-[1920px] mx-auto px-3.5 sm:px-6 lg:px-10 pt-2 pb-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="prime-icon-btn w-8 h-8 rounded-xl overflow-hidden shadow-lg flex-shrink-0 border"
              style={{
                borderColor: `${effectiveAccentHex}75`,
              }}
            >
              <img
                src="./windows-app-icon.png"
                alt="Prime One"
                title="Prime One"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight text-slate-100 truncate">
                Prime One
              </div>
            </div>
          </div>

          <div className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(12);
                setOverflowMenuOpen(false);
                setSettingsMenuOpen(false);
                setShowNotificationShade((p) => !p);
              }}
              style={{
                borderColor: showNotificationShade ? effectiveAccentHex : undefined,
              }}
              className={`prime-icon-btn relative w-10 h-10 rounded-xl border transition flex items-center justify-center active:scale-95 ${
                showNotificationShade
                  ? 'glass-panel-active text-cyan-200'
                  : 'glass-btn text-slate-200 hover:text-white'
              }`}
              title="Media Notification Tools"
              aria-label="Media Notification Tools"
              aria-expanded={showNotificationShade}
            >
              <Bell className="w-4 h-4" />
              {currentTrack && isPlaying && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.9)]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(12);
                setOverflowMenuOpen(false);
                setShowNotificationShade(false);
                setSettingsMenuOpen((p) => !p);
              }}
              style={{
                borderColor: settingsMenuOpen ? effectiveAccentHex : undefined,
              }}
              className={`prime-icon-btn w-10 h-10 rounded-xl border transition flex items-center justify-center active:scale-95 ${
                settingsMenuOpen
                  ? 'glass-panel-active text-cyan-200'
                  : 'glass-btn text-slate-200 hover:text-white'
              }`}
              title="Tools & Settings"
              aria-label="Tools and Settings Menu"
              aria-expanded={settingsMenuOpen}
            >
              {isScanningPhone ? (
                <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
              ) : (
                <Settings className="w-5 h-5" />
              )}
            </button>

            {settingsMenuOpen && (
              <div className="absolute right-0 top-12 z-50 w-64 rounded-2xl glass-panel border border-white/15 shadow-2xl py-2 text-xs text-slate-200">
                <div className="px-3.5 pb-1.5 mb-1 border-b border-white/10 flex items-center justify-between">
                  <span className="text-[11px] font-bold tracking-wider text-slate-300 uppercase">
                    Quick Controls &amp; App
                  </span>
                  <span className="text-[10px] text-slate-400">Prime One</span>
                </div>

                {/* Themes & DIY */}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setSettingsMenuOpen(false);
                    setIsLandscapeModalOpen(true);
                  }}
                  className="w-full px-3.5 py-2.5 hover:bg-white/10 flex items-center justify-between gap-3 text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-6 h-6 rounded-lg glass-btn flex items-center justify-center text-sm text-cyan-300">
                      ◐
                    </span>
                    <span className="font-semibold text-slate-100">Themes &amp; DIY Studio</span>
                  </span>
                </button>

                {/* Scan Phone Songs */}
                <button
                  type="button"
                  onClick={() => {
                    setSettingsMenuOpen(false);
                    handleQuickScanPhone();
                  }}
                  disabled={isScanningPhone}
                  className="w-full px-3.5 py-2.5 hover:bg-white/10 flex items-center justify-between gap-3 text-left disabled:opacity-60"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-6 h-6 rounded-lg glass-btn flex items-center justify-center text-cyan-300">
                      {isScanningPhone ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ScanSearch className="w-3.5 h-3.5" />
                      )}
                    </span>
                    <span className="font-semibold text-slate-100">
                      {isScanningPhone ? 'Scanning Phone...' : 'Scan Phone Songs'}
                    </span>
                  </span>
                </button>

                {/* Song Original Art Background Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    handleUpdateLandscape({
                      ...landscapeConfig,
                      useAlbumArtFallback: !landscapeConfig.useAlbumArtFallback,
                    });
                  }}
                  className="w-full px-3.5 py-2.5 hover:bg-white/10 flex items-center justify-between gap-3 text-left"
                >
                  <span className="flex items-center gap-3">
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center ${
                        landscapeConfig.useAlbumArtFallback
                          ? 'glass-panel-active text-cyan-200'
                          : 'glass-btn text-slate-300'
                      }`}
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                    </span>
                    <span className="font-semibold text-slate-100">Song Art Background</span>
                  </span>
                  <span className="text-[10px] font-semibold text-cyan-300">
                    {landscapeConfig.useAlbumArtFallback ? 'On' : 'Off'}
                  </span>
                </button>

                {/* Voice & Chat Companion */}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setSettingsMenuOpen(false);
                    setIsGeminiStudioOpen(true);
                  }}
                  className="w-full px-3.5 py-2.5 hover:bg-white/10 flex items-center justify-between gap-3 text-left"
                >
                  <span className="flex items-center gap-3">
                    <span className="w-6 h-6 rounded-lg glass-btn flex items-center justify-center text-cyan-300">
                      <AudioLines className="w-3.5 h-3.5" />
                    </span>
                    <span className="font-semibold text-slate-100">Voice AI Companion</span>
                  </span>
                </button>

                {/* Google Cloud Sync */}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setSettingsMenuOpen(false);
                    setIsCloudModalOpen(true);
                  }}
                  className="w-full px-3.5 py-2.5 hover:bg-white/10 flex items-center justify-between gap-3 text-left"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span className="w-6 h-6 rounded-lg glass-btn flex items-center justify-center overflow-hidden flex-shrink-0 text-cyan-300">
                      {user?.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt="Account"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Cloud className="w-3.5 h-3.5" />
                      )}
                    </span>
                    <span className="font-semibold text-slate-100 truncate">
                      {user ? (accessToken ? 'Google Cloud Sync' : 'Reconnect Cloud') : 'Google Cloud'}
                    </span>
                  </span>
                </button>

                {/* Get App / Install Prime One */}
                <button
                  type="button"
                  onClick={() => {
                    setSettingsMenuOpen(false);
                    pwaInstallRef.current?.openInstallPrompt();
                  }}
                  className="w-full px-3.5 py-2.5 hover:bg-white/10 flex items-center justify-between gap-3 text-left"
                >
                  <span className="flex items-center gap-3">
                    <img
                      src="./windows-app-icon.png"
                      alt="Prime One App Icon"
                      className="w-6 h-6 rounded-lg object-cover border border-white/20 flex-shrink-0"
                    />
                    <span className="font-semibold text-slate-100">Get App · Install</span>
                  </span>
                </button>

                {/* All Player Settings */}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(12);
                    setSettingsMenuOpen(false);
                    setIsSettingsOpen(true);
                  }}
                  className="w-full px-3.5 py-2.5 mt-1 pt-2.5 border-t border-white/10 hover:bg-white/10 flex items-center gap-3 text-left"
                >
                  <span className="w-6 h-6 rounded-lg glass-panel-active flex items-center justify-center text-cyan-200">
                    <Settings className="w-3.5 h-3.5" />
                  </span>
                  <span className="text-[11px] font-bold tracking-wide text-cyan-200">
                    All Player Settings
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Modern 9-Icon Top Navigation Bar */}
        <nav
          aria-label="Main Player Sections"
          className="w-full max-w-[1920px] mx-auto px-1 lg:px-10 flex items-center justify-between border-t border-white/10 relative"
        >
          {(
            [
              { id: 'queue', icon: ListMusic, label: 'Queue' },
              { id: 'now-playing', icon: Play, label: 'Now Playing' },
              { id: 'library', icon: Library, label: 'Playlists' },
              { id: 'folders', icon: Folder, label: 'Folders' },
              { id: 'artists', icon: Users, label: 'Artists' },
              { id: 'tags', icon: Tag, label: 'Tags' },
              { id: 'albums', icon: Disc3, label: 'Albums' },
              { id: 'songs', icon: Search, label: 'Search' },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const isSelected = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setOverflowMenuOpen(false);
                  setSettingsMenuOpen(false);
                  if (item.id === 'now-playing') {
                    setIsFullPlayerOpen(true);
                  } else {
                    setActiveTab(item.id);
                  }
                }}
                className={`prime-icon-btn relative flex-1 py-2.5 lg:px-2 flex items-center justify-center gap-2 transition min-h-[44px] ${
                  isSelected
                    ? 'text-cyan-300'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
                style={isSelected ? { color: effectiveAccentHex } : undefined}
                title={item.label}
                aria-label={item.label}
              >
                {isSelected && (
                  <span
                    className="absolute inset-x-1.5 inset-y-1.5 rounded-lg border border-white/15 bg-white/10 pointer-events-none"
                    aria-hidden="true"
                  />
                )}
                <Icon className="w-5 h-5 relative z-10 flex-shrink-0" />
                <span className="hidden lg:inline relative z-10 text-xs font-semibold tracking-wide truncate">
                  {item.label}
                </span>
                {isSelected && (
                  <span
                    className="absolute bottom-0 left-1.5 right-1.5 h-[2.5px] rounded-t-full"
                    style={{
                      backgroundColor: effectiveAccentHex,
                      boxShadow: `0 0 10px ${effectiveAccentHex}`,
                    }}
                  />
                )}
              </button>
            );
          })}

          {/* 9th Icon: Overflow Menu */}
          <div className="relative flex-1 flex justify-center">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                setSettingsMenuOpen(false);
                setOverflowMenuOpen((p) => !p);
              }}
              className="w-full py-2.5 flex items-center justify-center text-slate-400 hover:text-slate-100 transition min-h-[44px]"
              title="More options"
              aria-label="Overflow menu"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {/* Translucent Glass Overflow Dropdown Menu */}
            {overflowMenuOpen && (
              <div className="absolute right-2 top-11 z-50 w-56 rounded-xl glass-panel border border-white/15 shadow-2xl py-1.5 text-sm text-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setOverflowMenuOpen(false);
                    setIsEQOpen(true);
                  }}
                  className="w-full px-4 py-3 hover:bg-white/10 flex items-center gap-3.5 text-left"
                >
                  <Sliders className="w-4 h-4 text-cyan-400" />
                  <span>Equalizer</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOverflowMenuOpen(false);
                    setIsSleepTimerOpen(true);
                  }}
                  className="w-full px-4 py-3 hover:bg-white/10 flex items-center gap-3.5 text-left"
                >
                  <Moon className="w-4 h-4 text-cyan-400" />
                  <span>Sleep timer</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOverflowMenuOpen(false);
                    setIsGeminiStudioOpen(true);
                  }}
                  className="w-full px-4 py-3 hover:bg-white/10 flex items-center gap-3.5 text-left"
                >
                  <AudioLines className="w-4 h-4 text-cyan-400" />
                  <span>Voice &amp; Chat</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOverflowMenuOpen(false);
                    setIsImporterOpen(true);
                  }}
                  className="w-full px-4 py-3 hover:bg-white/10 flex items-center gap-3.5 text-left"
                >
                  <RefreshCw className="w-4 h-4 text-cyan-400" />
                  <span>Scan</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOverflowMenuOpen(false);
                    setIsSettingsOpen(true);
                  }}
                  className="w-full px-4 py-3 hover:bg-white/10 flex items-center gap-3.5 text-left"
                >
                  <Settings className="w-4 h-4 text-cyan-400" />
                  <span>Settings</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    setOverflowMenuOpen(false);
                    triggerHaptic(15);
                    showToast('Bundling single-file Prime-One-Player.html...');
                    try {
                      await downloadStandaloneHtml();
                      showToast('Downloaded Prime-One-Player.html!');
                    } catch (err) {
                      showToast(
                        err instanceof Error ? err.message : 'Failed to export HTML bundle.',
                        'error'
                      );
                    }
                  }}
                  className="w-full px-4 py-3 hover:bg-white/10 flex items-center gap-3.5 text-left"
                >
                  <FileText className="w-4 h-4 text-cyan-400" />
                  <span>Export HTML File</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOverflowMenuOpen(false);
                    setIsHelpOpen(true);
                  }}
                  className="w-full px-4 py-3 hover:bg-white/10 flex items-center gap-3.5 text-left"
                >
                  <HelpCircle className="w-4 h-4 text-cyan-400" />
                  <span>Help and info</span>
                </button>

                <button
                  type="button"
                  onClick={handleCloseAppSession}
                  className="w-full px-4 py-3 hover:bg-red-500/20 text-slate-100 flex items-center gap-3.5 text-left border-t border-white/10 mt-1 pt-3"
                >
                  <Power className="w-4 h-4 text-red-400" />
                  <span>Close app</span>
                </button>
              </div>
            )}
          </div>
        </nav>
      </header>

      {/* Collapsible Android-Style Media Notification Tools Shade */}
      {showNotificationShade && (
        <div className="w-full max-w-[1920px] mx-auto px-3.5 sm:px-6 lg:px-10 pt-2.5 z-20">
          <div className="max-w-md mx-auto">
            <MediaNotificationCard
              track={currentTrack}
              isPlaying={isPlaying}
              onTogglePlay={handleTogglePlay}
              onPrev={handlePrevTrack}
              onNext={handleNextTrack}
              onToggleFavorite={handleToggleFavorite}
              onDismiss={() => {
                setShowNotificationShade(false);
                handleCloseAppSession();
              }}
              onOpenPlayer={() => {
                setShowNotificationShade(false);
                setIsFullPlayerOpen(true);
              }}
            />
          </div>
        </div>
      )}

      {/* Non-blocking Live Scan Progress & Toast Banners */}
      {isScanningPhone && scanStatusMsg && (
        <div className="w-full max-w-[1920px] mx-auto px-4 lg:px-10 pt-2 z-20">
          <div className="px-3.5 py-2 rounded-xl border glass-panel border-cyan-400/40 text-cyan-100 text-xs font-medium flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin flex-shrink-0 text-cyan-400" />
            <span className="truncate">{scanStatusMsg}</span>
          </div>
        </div>
      )}

      {toast && (
        <div className="w-full max-w-[1920px] mx-auto px-4 lg:px-10 pt-2 z-20">
          <div
            className={`px-3.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 ${
              toast.kind === 'error'
                ? 'bg-red-950/90 border-red-500/45 text-red-200'
                : 'glass-panel border-cyan-400/35 text-slate-100'
            }`}
          >
            {toast.kind === 'error' ? (
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-cyan-400" />
            )}
            <span className="truncate">{toast.msg}</span>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main
        className="flex-1 w-full max-w-[1920px] mx-auto px-3.5 sm:px-6 lg:px-10 pt-4 pb-28"
        onClick={() => {
          if (overflowMenuOpen) setOverflowMenuOpen(false);
          if (settingsMenuOpen) setSettingsMenuOpen(false);
        }}
      >
        {activeTab === 'queue' && (
          <QueueView
            queue={queueTracks}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            onSelectTrack={handleSelectTrack}
            onRemoveFromQueue={handleRemoveFromQueue}
            onMoveToTop={handleMoveToTop}
            onMoveTrack={handleMoveQueueTrack}
            onEditTags={setEditingTagTrack}
            onShuffleQueue={handleShuffleQueue}
            onClearQueue={handleClearQueue}
          />
        )}

        {activeTab === 'library' && (
          <PlaylistsLibraryView
            tracks={tracks}
            playlists={playlists}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            playbackProgress={playbackProgress}
            showWaveforms={playerSettings.showWaveforms}
            canUploadToDrive={Boolean(accessToken)}
            onSelectTrack={handleSelectTrack}
            onPlayList={handlePlayCollectionOrdered}
            onCreatePlaylist={handleCreatePlaylist}
            onDeletePlaylist={handleDeletePlaylist}
            onToggleFavorite={handleToggleFavorite}
            onEditTags={setEditingTagTrack}
            onAddToQueue={handleAddToQueue}
            onAddToPlaylist={handleAddTrackToPlaylist}
            onUploadToDrive={openCloudModal}
            onDeleteLocal={handleDeleteLocalTrack}
            batchActions={batchActions}
          />
        )}

        {activeTab === 'folders' && (
          <FoldersView
            tracks={tracks}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            playbackProgress={playbackProgress}
            showWaveforms={playerSettings.showWaveforms}
            playlists={playlists}
            canUploadToDrive={Boolean(accessToken)}
            sortOption={sortOption}
            isScanningPhone={isScanningPhone}
            scanStatusMsg={scanStatusMsg}
            onGrantAndAutoScan={handleQuickScanPhone}
            onOpenSort={openSortModal}
            onOpenSettings={openSettingsModal}
            onOpenImporter={openImporterModal}
            onSelectTrack={handleSelectTrack}
            onPlayFolder={handlePlayCollectionOrdered}
            onToggleFavorite={handleToggleFavorite}
            onEditTags={setEditingTagTrack}
            onAddToQueue={handleAddToQueue}
            onAddToPlaylist={handleAddTrackToPlaylist}
            onUploadToDrive={openCloudModal}
            onDeleteLocal={handleDeleteLocalTrack}
            batchActions={batchActions}
          />
        )}

        {activeTab === 'artists' && (
          <ArtistsView
            tracks={tracks}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            playbackProgress={playbackProgress}
            showWaveforms={playerSettings.showWaveforms}
            sortOption={sortOption}
            playlists={playlists}
            canUploadToDrive={Boolean(accessToken)}
            onOpenSort={openSortModal}
            onSelectTrack={handleSelectTrack}
            onPlayArtist={handlePlayCollectionOrdered}
            onToggleFavorite={handleToggleFavorite}
            onEditTags={setEditingTagTrack}
            onAddToQueue={handleAddToQueue}
            onAddToPlaylist={handleAddTrackToPlaylist}
            onUploadToDrive={openCloudModal}
            onDeleteLocal={handleDeleteLocalTrack}
            batchActions={batchActions}
          />
        )}

        {activeTab === 'tags' && (
          <TagsManagerView
            tracks={tracks}
            onEditTags={setEditingTagTrack}
            hasGooglePhotosAccess={Boolean(accessToken)}
            onOpenCloudModal={openCloudModal}
          />
        )}

        {activeTab === 'albums' && (
          <AlbumsGridView
            tracks={tracks}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            playbackProgress={playbackProgress}
            showWaveforms={playerSettings.showWaveforms}
            compactGrid={playerSettings.compactAlbumGrid}
            sortOption={sortOption}
            playlists={playlists}
            canUploadToDrive={Boolean(accessToken)}
            onOpenSort={openSortModal}
            onOpenSettings={openSettingsModal}
            onSelectTrack={handleSelectTrack}
            onPlayAlbum={handlePlayCollection}
            onToggleFavorite={handleToggleFavorite}
            onEditTags={setEditingTagTrack}
            onAddToQueue={handleAddToQueue}
            onAddToPlaylist={handleAddTrackToPlaylist}
            onUploadToDrive={openCloudModal}
            onDeleteLocal={handleDeleteLocalTrack}
            batchActions={batchActions}
          />
        )}

        {activeTab === 'songs' && (
          <div className="space-y-3">
            {/* Search Bar + Smart Pick + Sort + Scan Phone */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              <div className="modern-search-shell rounded-xl relative flex-1 flex items-center min-w-0 px-2.5 py-1.5">
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(8);
                      setSearchQuery('');
                    }}
                    className="p-1 mr-1 text-cyan-300 hover:text-white flex-shrink-0"
                    title="Clear search"
                    aria-label="Clear search"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                ) : (
                  <Search className="w-4 h-4 mr-2 text-cyan-400 flex-shrink-0 pointer-events-none" />
                )}

                <input
                  type="text"
                  placeholder="Search by title, album, artist"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-transparent py-1 text-xs sm:text-sm text-slate-100 placeholder-slate-400 focus:outline-none min-w-0"
                />

                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="p-1 text-slate-400 hover:text-white flex-shrink-0"
                    aria-label="Reset search input"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {displayedSongs.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    songsDragPick.isPickMode
                      ? songsDragPick.exitPickMode()
                      : songsDragPick.enterPickMode()
                  }
                  className={`px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1 flex-shrink-0 transition whitespace-nowrap ${
                    songsDragPick.isPickMode
                      ? 'glass-panel-active text-cyan-200'
                      : 'glass-btn text-slate-200'
                  }`}
                  title="Smart Pick (drag finger to pick dozens)"
                >
                  <CheckSquare className="w-3.5 h-3.5 text-cyan-400" />
                  <span className="hidden xs:inline sm:inline">Pick</span>
                </button>
              )}

              <button
                type="button"
                onClick={openSortModal}
                className="glass-btn px-2.5 py-2 rounded-xl text-xs font-semibold text-slate-200 hover:text-white flex items-center gap-1 flex-shrink-0 whitespace-nowrap"
                title="Sort songs"
              >
                <span>Sort</span>
              </button>

              <button
                type="button"
                onClick={handleQuickScanPhone}
                disabled={isScanningPhone}
                className="glass-btn px-2.5 py-2 rounded-xl text-cyan-200 text-xs font-bold flex items-center gap-1 flex-shrink-0 whitespace-nowrap"
                title="Auto-scan songs in your phone"
              >
                <ScanSearch className="w-4 h-4 text-cyan-400" />
                <span className="hidden sm:inline">Scan</span>
              </button>

              <button
                type="button"
                onClick={openImporterModal}
                className="glass-btn p-2 rounded-xl text-slate-300 hover:text-white flex-shrink-0"
                title="Advanced Folder / File Importer"
              >
                <FolderOpen className="w-4 h-4" />
              </button>
            </div>

            {songsDragPick.isPickMode && (
              <SmartPickBar
                pickedCount={songsDragPick.pickedCount}
                totalCount={displayedSongs.length}
                playlists={playlists}
                hasLocalInPicked={displayedSongs.some(
                  (t) => songsDragPick.pickedIds.has(t.id) && t.isLocal
                )}
                onClose={songsDragPick.exitPickMode}
                onPickDozen={() => songsDragPick.pickDozen(12)}
                onPickSameArtist={songsDragPick.pickSameArtist}
                onPickSameAlbum={songsDragPick.pickSameAlbum}
                onPickAll={songsDragPick.pickAll}
                onClear={songsDragPick.clearPicked}
                onPlayPicked={() => {
                  const sel = displayedSongs.filter((t) => songsDragPick.pickedIds.has(t.id));
                  batchActions.onPlayTracks(sel);
                  songsDragPick.exitPickMode();
                }}
                onQueuePicked={() => {
                  const sel = displayedSongs.filter((t) => songsDragPick.pickedIds.has(t.id));
                  batchActions.onQueueTracks(sel);
                  songsDragPick.exitPickMode();
                }}
                onAddPickedToPlaylist={(plId) => {
                  const ids = displayedSongs
                    .filter((t) => songsDragPick.pickedIds.has(t.id))
                    .map((t) => t.id);
                  batchActions.onAddTracksToPlaylist(plId, ids);
                  songsDragPick.exitPickMode();
                }}
                onFavoritePicked={() => {
                  const ids = displayedSongs
                    .filter((t) => songsDragPick.pickedIds.has(t.id))
                    .map((t) => t.id);
                  batchActions.onFavoriteTracks(ids);
                  songsDragPick.exitPickMode();
                }}
                onDeletePicked={() => {
                  const ids = displayedSongs
                    .filter((t) => songsDragPick.pickedIds.has(t.id) && t.isLocal)
                    .map((t) => t.id);
                  batchActions.onDeleteTracks(ids);
                  songsDragPick.exitPickMode();
                }}
              />
            )}

            {/* Genre Filter Row */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {genres.map((g) => {
                const isSel = selectedGenre === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => {
                      triggerHaptic(10);
                      setSelectedGenre(g);
                    }}
                    className={`px-3 py-1 rounded-lg text-xs whitespace-nowrap transition ${
                      isSel
                        ? 'glass-panel-active text-cyan-200 font-bold'
                        : 'glass-panel text-slate-300 hover:text-white'
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>

            {/* Track List with Static Waveforms & Finger-Drag Smart Pick (Widescreen Multi-Column on PC) */}
            {displayedSongs.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5 lg:gap-3">
                {displayedSongs.map((track, idx) => (
                  <TrackListItem
                    key={track.id}
                    track={track}
                    isCurrent={currentTrack?.id === track.id}
                    isPlaying={isPlaying}
                    playbackProgress={currentTrack?.id === track.id ? playbackProgress : 0}
                    showWaveforms={playerSettings.showWaveforms}
                    playlists={playlists}
                    canUploadToDrive={Boolean(accessToken)}
                    diyStyle={resolvedDiy}
                    pickIndex={idx}
                    pickMode={songsDragPick.isPickMode}
                    isPicked={songsDragPick.pickedIds.has(track.id)}
                    onTogglePick={songsDragPick.togglePick}
                    onPickRailPointerDown={songsDragPick.handlePickRailPointerDown}
                    onItemPointerDown={songsDragPick.handleItemPointerDown}
                    onSelect={handleSelectFromSongs}
                    onToggleFavorite={handleToggleFavorite}
                    onEditTags={setEditingTagTrack}
                    onAddToQueue={handleAddToQueue}
                    onAddToPlaylist={handleAddTrackToPlaylist}
                    onUploadToDrive={openCloudModal}
                    onDeleteLocal={handleDeleteLocalTrack}
                  />
                ))}
              </div>
            ) : (
              <div className="text-center py-12 px-4 rounded-2xl glass-panel">
                <Music className="w-12 h-12 text-cyan-400/70 mx-auto mb-3" />
                <h3 className="text-base font-bold text-slate-100">
                  {tracks.length === 0 ? 'Your music library is empty' : 'No songs match your search'}
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Tap Scan to automatically import songs with their original album art, or connect Google Drive.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleQuickScanPhone}
                    className="glass-panel-active px-4 py-2.5 rounded-xl text-xs font-bold text-cyan-200 inline-flex items-center gap-2"
                  >
                    <ScanSearch className="w-4 h-4 text-cyan-400" />
                    <span>Scan Phone Audio</span>
                  </button>
                  <button
                    type="button"
                    onClick={openImporterModal}
                    className="glass-btn px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-200 inline-flex items-center gap-2"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Pick Files</span>
                  </button>
                </div>
              </div>
            )}

            <FastScroller items={displayedSongs} getLabel={(t) => t.title} />
          </div>
        )}
      </main>

      {/* Unified Gesture-Driven Mini Player <-> Bottom Sheet <-> Full-Screen Player */}
      <ExpandablePlayerSheet
        isOpen={isFullPlayerOpen}
        onOpenChange={setIsFullPlayerOpen}
        track={currentTrack}
        isPlaying={isPlaying}
        playbackMode={playbackMode}
        isShuffle={isShuffle}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrevTrack}
        onNext={handleNextTrack}
        onToggleRepeat={handleToggleRepeat}
        onToggleShuffle={handleToggleShuffle}
        onToggleFavorite={handleToggleFavorite}
        onOpenEQ={openEQModal}
        onOpenSleepTimer={openSleepTimerModal}
        onOpenWallpaper={openWallpaperModal}
        onEditTags={setEditingTagTrack}
        useAlbumArtBackground={landscapeConfig.useAlbumArtFallback}
        onToggleSongArtBackground={handleToggleSongArtBackground}
        diyStyle={resolvedDiy}
        accentHex={effectiveAccentHex}
      />

      <GeminiStudioModal
        isOpen={isGeminiStudioOpen}
        onClose={() => setIsGeminiStudioOpen(false)}
        currentTrack={currentTrack}
      />

      <ThemeLandscapeModal
        isOpen={isLandscapeModalOpen}
        onClose={() => setIsLandscapeModalOpen(false)}
        config={landscapeConfig}
        onUpdateConfig={handleUpdateLandscape}
        customThemes={customThemes}
        onSaveCustomTheme={handleSaveCustomTheme}
        onDeleteCustomTheme={handleDeleteCustomTheme}
        currentTrackCover={currentTrack?.coverUrl}
      />

      <EqualizerModal
        isOpen={isEQOpen}
        onClose={() => setIsEQOpen(false)}
        settings={eqSettings}
        onUpdateSettings={handleUpdateEQ}
      />

      <SleepTimerModal
        isOpen={isSleepTimerOpen}
        onClose={() => setIsSleepTimerOpen(false)}
        sleepTimer={sleepTimer}
        onSetTimer={setSleepTimer}
      />

      <FileImporter
        isOpen={isImporterOpen}
        onClose={() => setIsImporterOpen(false)}
        onTracksImported={handleTracksImported}
        onTracksUpdated={handleTracksUpdated}
        onLiveTrackDiscovered={handleLiveTrackDiscovered}
        existingTracks={tracks}
        existingCount={localTracks.length}
        autoExtractArt={playerSettings.autoExtractArt}
      />

      <PlaylistModal
        isOpen={isPlaylistModalOpen}
        onClose={() => setIsPlaylistModalOpen(false)}
        playlists={playlists}
        allTracks={tracks}
        onPlayTrack={handleSelectTrack}
        onCreatePlaylist={handleCreatePlaylist}
        onDeletePlaylist={handleDeletePlaylist}
        onAddTrackToPlaylist={handleAddTrackToPlaylist}
        onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
      />

      <SortModal
        isOpen={isSortModalOpen}
        title={sortModalTitle}
        currentSort={sortOption}
        onSelect={setSortOption}
        onClose={() => setIsSortModalOpen(false)}
      />

      <TagEditorModal
        track={editingTagTrack}
        isOpen={Boolean(editingTagTrack)}
        onClose={() => setEditingTagTrack(null)}
        onSaveTags={handleSaveEditedTags}
        user={user}
        accessToken={accessToken}
        onGoogleSignedIn={(u, tok) => {
          setUser(u);
          setAccessToken(tok);
          setNeedsWorkspaceReauth(false);
        }}
      />

      <CloudDriveModal
        isOpen={isCloudModalOpen}
        onClose={() => setIsCloudModalOpen(false)}
        user={user}
        accessToken={accessToken}
        needsWorkspaceReauth={needsWorkspaceReauth}
        onGoogleSignedIn={(u, tok) => {
          setUser(u);
          setAccessToken(tok);
          setNeedsWorkspaceReauth(false);
        }}
        onGoogleSignedOut={() => {
          setUser(null);
          setAccessToken(null);
          setNeedsWorkspaceReauth(false);
        }}
        tracks={tracks}
        playlists={playlists}
        eqSettings={eqSettings}
        landscapeConfig={landscapeConfig}
        playerSettings={playerSettings}
        onTrackAddedOrUpdated={handleTrackAddedOrUpdated}
        onPlayTrack={handleSelectTrack}
        onRestoreBackupData={handleRestoreBackup}
        onRequestConfirm={setConfirmConfig}
        setConfirmBusy={setConfirmBusy}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={playerSettings}
        onUpdateSettings={handleUpdatePlayerSettings}
        landscapeConfig={landscapeConfig}
        onUpdateLandscape={handleUpdateLandscape}
        onOpenThemesModal={() => setIsLandscapeModalOpen(true)}
        onOpenEQModal={() => setIsEQOpen(true)}
        onOpenImporterModal={() => setIsImporterOpen(true)}
        onGrantAndAutoScan={handleQuickScanPhone}
        onOpenCloudDriveModal={() => setIsCloudModalOpen(true)}
        onOpenLockScreen={() => setIsLockScreenOpen(true)}
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrevTrack}
        onNext={handleNextTrack}
        onToggleFavorite={handleToggleFavorite}
        onDismissNotification={handleCloseAppSession}
        user={user}
        accessToken={accessToken}
        needsWorkspaceReauth={needsWorkspaceReauth}
        onGoogleSignedIn={(u, tok) => {
          setUser(u);
          setAccessToken(tok);
          setNeedsWorkspaceReauth(false);
        }}
        onGoogleSignedOut={() => {
          setUser(null);
          setAccessToken(null);
          setNeedsWorkspaceReauth(false);
        }}
        tracks={tracks}
        playlists={playlists}
        eqSettings={eqSettings}
        onImportJsonBackup={handleRestoreBackup}
        accentHex={effectiveAccentHex}
      />

      <HelpInfoModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />

      <LockScreenOverlay
        isOpen={isLockScreenOpen}
        onUnlock={() => setIsLockScreenOpen(false)}
        track={currentTrack}
        isPlaying={isPlaying}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrevTrack}
        onNext={handleNextTrack}
        onToggleFavorite={handleToggleFavorite}
        onDismissNotification={handleCloseAppSession}
      />

      <ConfirmActionModal
        config={confirmConfig}
        isBusy={confirmBusy}
        onCancel={() => setConfirmConfig(null)}
      />

      <PWAInstallButton ref={pwaInstallRef} hideTrigger />

      <OfflineIndicator />
    </div>
  );
}
