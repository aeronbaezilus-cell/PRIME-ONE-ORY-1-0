/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  Upload,
  FolderPlus,
  Music,
  CheckCircle2,
  HardDrive,
  AlertCircle,
  X,
  ScanSearch,
  Image as ImageIcon,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import { Track } from '../types/music';
import { ScanDirectoryRecord } from '../services/db';
import { triggerHaptic } from '../services/audioEngine';
import {
  canUseDirectoryPicker,
  getLinkedScanDirectories,
  removeLinkedScanDirectory,
  pickAndSavePhoneFolder,
  collectAudioFilesFromDirectoryHandle,
  processScannedAudioFiles,
  runSavedFoldersScan,
  healLocalLibraryArtAndTags,
} from '../services/phoneScanner';

import { requestPersistentAudioStorage } from '../services/permissionsService';

interface FileImporterProps {
  isOpen: boolean;
  onClose: () => void;
  onTracksImported: (tracks: Track[]) => void;
  onTracksUpdated?: (tracks: Track[]) => void;
  onLiveTrackDiscovered?: (track: Track) => void;
  existingTracks: Track[];
  existingCount: number;
  autoExtractArt?: boolean;
}

export const FileImporter: React.FC<FileImporterProps> = ({
  isOpen,
  onClose,
  onTracksImported,
  onTracksUpdated,
  onLiveTrackDiscovered,
  existingTracks,
  existingCount,
  autoExtractArt = true,
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [importedList, setImportedList] = useState<string[]>([]);
  const [linkedFolders, setLinkedFolders] = useState<ScanDirectoryRecord[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const supportsDirPicker = canUseDirectoryPicker();

  useEffect(() => {
    if (isOpen) {
      getLinkedScanDirectories().then(setLinkedFolders);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;

    triggerHaptic(20);
    setIsProcessing(true);
    setStatusNote(null);
    requestPersistentAudioStorage().catch(() => {});

    const candidates: { file: File }[] = [];
    for (let i = 0; i < files.length; i++) {
      candidates.push({ file: files[i] });
    }

    const res = await processScannedAudioFiles(candidates, existingTracks, {
      autoExtractArt,
      onProgress: (done, total, name) => {
        setProgressMsg(`Scanning (${done}/${total}): ${name}`);
      },
      onTrackAdded: (tr) => {
        setImportedList((prev) => [tr.title, ...prev.slice(0, 49)]);
        onLiveTrackDiscovered?.(tr);
      },
      onTrackUpdated: (tr) => onTracksUpdated?.([tr]),
    });

    setIsProcessing(false);
    setProgressMsg('');

    if (res.added.length === 0 && res.updated.length === 0) {
      if (res.skippedCount > 0) {
        setStatusNote(`All ${res.skippedCount} song(s) are already in your library with artwork.`);
      } else {
        setStatusNote('No compatible audio files found. Pick MP3, FLAC, WAV, AAC, OGG, or M4A.');
      }
      return;
    }

    if (res.updated.length > 0 && !onLiveTrackDiscovered) {
      onTracksUpdated?.(res.updated);
    }
    if (res.added.length > 0) {
      setImportedList(res.added.map((t) => t.title));
      if (!onLiveTrackDiscovered) {
        onTracksImported(res.added);
      } else {
        setStatusNote(`Auto-scanned ${res.added.length} song(s) & synced their phone folders.`);
      }
    } else if (res.updated.length > 0) {
      setStatusNote(`Updated original embedded artwork & tags on ${res.updated.length} song(s)!`);
    }
    triggerHaptic(30);
  };

  const handleLinkAndScanPhoneFolder = async () => {
    triggerHaptic(18);
    if (!supportsDirPicker) {
      folderInputRef.current?.click();
      return;
    }

    setStatusNote(null);
    try {
      const rec = await pickAndSavePhoneFolder();
      if (!rec) {
        folderInputRef.current?.click();
        return;
      }

      requestPersistentAudioStorage().catch(() => {});
      setLinkedFolders(await getLinkedScanDirectories());
      setIsProcessing(true);
      setProgressMsg(`Permission granted — scanning "${rec.name}"...`);

      const candidates = await collectAudioFilesFromDirectoryHandle(rec.handle, undefined, 12, (folderPath) => {
        setProgressMsg(`Found folder: ${folderPath}...`);
      });
      if (candidates.length === 0) {
        setIsProcessing(false);
        setProgressMsg('');
        setStatusNote(`No audio files found inside "${rec.name}". Try selecting Internal Storage, Music, or Download.`);
        return;
      }

      const res = await processScannedAudioFiles(candidates, existingTracks, {
        autoExtractArt,
        onProgress: (done, total, name) => {
          setProgressMsg(`Auto-scanning (${done}/${total}): ${name}`);
        },
        onTrackAdded: (tr) => {
          setImportedList((prev) => [tr.title, ...prev.slice(0, 49)]);
          onLiveTrackDiscovered?.(tr);
        },
        onTrackUpdated: (tr) => onTracksUpdated?.([tr]),
      });

      setIsProcessing(false);
      setProgressMsg('');

      if (res.added.length > 0) {
        setImportedList(res.added.map((t) => t.title));
        if (!onLiveTrackDiscovered) {
          onTracksImported(res.added);
        } else {
          setStatusNote(`Auto-scanned "${rec.name}" — ${res.added.length} song(s) & folders ready!`);
        }
      } else if (res.updated.length > 0) {
        setStatusNote(`Synced folders & restored art on ${res.updated.length} existing track(s).`);
      } else {
        setStatusNote(`Scanned "${rec.name}" — ${res.skippedCount} song(s) already up to date.`);
      }
      triggerHaptic(28);
    } catch (err) {
      setIsProcessing(false);
      setProgressMsg('');
      const msg = err instanceof Error ? err.message : '';
      // AbortError just means user dismissed picker; fallback only if API disallowed
      if (msg && !/abort|cancel/i.test(msg)) {
        folderInputRef.current?.click();
      }
    }
  };

  const handleAutoScanSavedFolders = async () => {
    triggerHaptic(18);
    setIsProcessing(true);
    setStatusNote(null);
    setProgressMsg('Scanning linked phone folders...');

    try {
      const res = await runSavedFoldersScan(existingTracks, {
        autoExtractArt,
        onProgress: setProgressMsg,
        onTrackAdded: (tr) => {
          setImportedList((prev) => [tr.title, ...prev.slice(0, 49)]);
          onLiveTrackDiscovered?.(tr);
        },
        onTrackUpdated: (tr) => onTracksUpdated?.([tr]),
      });

      if (res.added.length > 0) {
        setImportedList(res.added.map((t) => t.title));
        if (!onLiveTrackDiscovered) {
          onTracksImported(res.added);
        } else {
          setStatusNote(`Auto-scanned ${res.added.length} new song(s)!`);
        }
      } else if (res.updated.length > 0) {
        setStatusNote(`Synced folders & artwork on ${res.updated.length} song(s).`);
      } else {
        setStatusNote(
          `Scanned ${res.folderNames.join(', ')} — all ${res.skippedCount} songs are up to date.`
        );
      }
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Folder auto-scan failed.');
    } finally {
      setIsProcessing(false);
      setProgressMsg('');
    }
  };

  const handleRescanOriginalArtwork = async () => {
    triggerHaptic(18);
    setIsProcessing(true);
    setStatusNote(null);
    setProgressMsg('Scanning local songs for original embedded art & ID3 tags...');

    try {
      const repaired = await healLocalLibraryArtAndTags(existingTracks, {
        forceAll: true,
        onProgress: (done, total) => {
          setProgressMsg(`Checking original art (${done}/${total})...`);
        },
      });
      if (repaired.length > 0) {
        onTracksUpdated?.(repaired);
        setStatusNote(`Scanned ${repaired.length} saved local song(s) and updated original art & metadata.`);
      } else {
        setStatusNote('No local audio blobs found to scan yet. Scan your Music folder first.');
      }
    } finally {
      setIsProcessing(false);
      setProgressMsg('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md p-0 sm:p-4 animate-in fade-in">
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#0f172a] border border-cyan-500/30 p-5 shadow-2xl text-slate-100 max-h-[90vh] overflow-y-auto">
        <div className="w-12 h-1.5 bg-slate-700 rounded-full mx-auto mb-3 sm:hidden" />

        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/20 text-cyan-400">
              <ScanSearch className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Scan Phone Music</h2>
              <p className="text-xs text-slate-400">Auto-detect songs &amp; extract original cover art</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Storage summary */}
        <div className="mt-4 p-3 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 text-cyan-300">
            <HardDrive className="w-4 h-4" />
            <span>Device Library Storage</span>
          </div>
          <span className="font-mono text-white font-bold tabular-nums">{existingCount} local tracks saved</span>
        </div>

        {/* Linked Auto-Scan Folders */}
        {linkedFolders.length > 0 && (
          <div className="mt-3 p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                Linked Phone Folders ({linkedFolders.length})
              </span>
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleAutoScanSavedFolders}
                className="px-2.5 py-1 rounded-lg bg-emerald-500 text-black text-[11px] font-bold flex items-center gap-1 active:scale-95 transition"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Auto-Scan Now</span>
              </button>
            </div>
            <div className="space-y-1">
              {linkedFolders.map((dir) => (
                <div
                  key={dir.id}
                  className="flex items-center justify-between text-xs text-slate-200 bg-black/30 px-2.5 py-1.5 rounded-xl"
                >
                  <span className="truncate">{dir.name}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await removeLinkedScanDirectory(dir.id);
                      setLinkedFolders(await getLinkedScanDirectories());
                    }}
                    className="p-1 text-slate-400 hover:text-red-400"
                    title="Unlink folder"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {statusNote && (
          <div className="mt-3 p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs">
            {statusNote}
          </div>
        )}

        {/* File Select Actions */}
        <div className="mt-4 space-y-2.5">
          <button
            type="button"
            onClick={handleLinkAndScanPhoneFolder}
            disabled={isProcessing}
            className="w-full p-4 rounded-2xl bg-gradient-to-r from-cyan-600/30 to-blue-600/30 border border-cyan-500/40 hover:border-cyan-400 active:scale-[0.99] transition flex items-center gap-3.5 text-left group"
          >
            <div className="p-3 rounded-xl bg-cyan-500 text-black font-bold group-hover:scale-105 transition">
              <FolderPlus className="w-6 h-6" />
            </div>
            <div>
              <div className="text-sm font-bold text-white">
                {supportsDirPicker ? 'Auto-Scan Phone Folder' : 'Scan Phone Music Folder'}
              </div>
              <div className="text-xs text-slate-300">
                {supportsDirPicker
                  ? 'Pick Music or Downloads once for 1-tap auto-scans'
                  : 'Scan Music/Download folder & extract original art'}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              fileInputRef.current?.click();
            }}
            disabled={isProcessing}
            className="w-full p-3.5 rounded-2xl bg-white/5 border border-white/10 hover:border-white/20 active:scale-[0.99] transition flex items-center gap-3.5 text-left group"
          >
            <div className="p-2.5 rounded-xl bg-purple-500/20 text-purple-300 font-bold group-hover:scale-105 transition">
              <Music className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-white">Pick Individual Audio Files</div>
              <div className="text-xs text-slate-400">Select multiple MP3, FLAC, M4A, WAV, OGG songs</div>
            </div>
          </button>

          {existingCount > 0 && (
            <button
              type="button"
              onClick={handleRescanOriginalArtwork}
              disabled={isProcessing}
              className="w-full p-3 rounded-2xl bg-amber-500/10 border border-amber-400/25 hover:border-amber-400/50 active:scale-[0.99] transition flex items-center gap-3 text-left"
            >
              <div className="p-2 rounded-xl bg-amber-500/20 text-amber-300">
                <ImageIcon className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-amber-200">Re-scan Original Audio Art &amp; Tags</div>
                <div className="text-[11px] text-slate-400">
                  Recover embedded covers on saved device songs
                </div>
              </div>
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="audio/*,.mp3,.flac,.wav,.m4a,.aac,.ogg,.opus"
            className="hidden"
            onChange={(e) => {
              handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />

          <input
            ref={folderInputRef}
            type="file"
            // @ts-expect-error webkitdirectory is standard in Chromium / Android Chrome
            webkitdirectory=""
            directory=""
            multiple
            className="hidden"
            onChange={(e) => {
              handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {isProcessing && (
          <div className="mt-4 p-4 rounded-2xl bg-black/40 border border-cyan-500/30 text-center">
            <div className="text-xs font-semibold text-cyan-300 mb-1">{progressMsg}</div>
            <div className="text-[11px] text-slate-400">Extracting original album art, ID3 tags &amp; waveforms...</div>
          </div>
        )}

        {importedList.length > 0 && (
          <div className="mt-4 p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 max-h-36 overflow-y-auto">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-400 mb-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>Added {importedList.length} tracks to Prime One library:</span>
            </div>
            <ul className="text-xs text-slate-300 space-y-1">
              {importedList.map((t, idx) => (
                <li key={idx} className="truncate">
                  {t}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-4 text-[11px] text-slate-400 flex items-start gap-1.5">
          <AlertCircle className="w-4 h-4 flex-shrink-0 text-slate-500 mt-0.5" />
          <span>
            Tracks &amp; extracted original artwork are stored persistently on your device with no server uploads required.
          </span>
        </div>

        <div className="mt-5 pt-3 border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition flex items-center justify-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5 hidden" />
            <span>{importedList.length > 0 ? 'Done & Listen' : 'Close'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
