/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Track } from '../types/music';
import {
  saveLocalTrackToDB,
  getAllScanDirectoriesFromDB,
  saveScanDirectoryToDB,
  deleteScanDirectoryFromDB,
  ScanDirectoryRecord,
} from './db';
import { generateRealisticWaveform } from './curatedTracks';
import { extractAudioMetadataAndArt } from './embeddedArtExtractor';

export interface ScannedAudioCandidate {
  file: File;
  folderPath?: string;
}

interface DirectoryHandleExt extends FileSystemDirectoryHandle {
  queryPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
}

export function canUseDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export function isAudioFile(file: Pick<File, 'name' | 'type'>): boolean {
  return (
    (file.type && file.type.startsWith('audio/')) ||
    /\.(mp3|wav|ogg|flac|m4a|aac|opus|weba|m4b|wma)$/i.test(file.name)
  );
}

export function parseFilenameFallback(name: string): { title: string; artist: string } {
  const base = name.replace(/\.[^/.]+$/, '').replace(/^\d{1,3}[\s._-]+/, '');
  if (base.includes(' - ')) {
    const parts = base.split(' - ');
    return {
      artist: parts[0].trim() || 'Local Artist',
      title: parts.slice(1).join(' - ').trim() || base,
    };
  }
  if (base.includes('_')) {
    const parts = base.split('_');
    if (parts.length > 1) {
      return {
        artist: parts[0].trim() || 'Local Artist',
        title: parts.slice(1).join(' ').trim() || base,
      };
    }
  }
  return {
    artist: 'Local Artist',
    title: base || name,
  };
}

const INTERNAL_ROOT_ALIASES = new Set([
  '0',
  'primary',
  'emulated',
  'sdcard',
  'internal storage',
  'internal_storage',
  'phone',
  'storage',
]);

const SKIPPED_SCAN_DIRS = new Set([
  'android',
  'lost.dir',
  '.thumbnails',
  '.trash',
  '.cache',
  'cache',
  'temp',
  '.git',
  'node_modules',
]);

export function normalizeInternalFolderPath(rawSegments: string[]): string {
  const cleaned = rawSegments
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('.'));

  while (cleaned.length > 0 && INTERNAL_ROOT_ALIASES.has(cleaned[0].toLowerCase())) {
    cleaned.shift();
  }

  return cleaned.length > 0 ? `Internal Storage/${cleaned.join('/')}` : 'Internal Storage/Music';
}

export function deriveFolderMetadata(
  file: File,
  explicitFolderPath?: string
): { folderPath: string; albumGuess: string } {
  if (explicitFolderPath) {
    const segs = explicitFolderPath.split('/').filter(Boolean);
    const normalized =
      segs[0] === 'Internal Storage' ? explicitFolderPath : normalizeInternalFolderPath(segs);
    const normSegs = normalized.split('/').filter(Boolean);
    return {
      folderPath: normalized,
      albumGuess: normSegs[normSegs.length - 1] || 'My Phone Music',
    };
  }

  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
  if (rel && rel.includes('/')) {
    const segments = rel.split('/').filter(Boolean);
    segments.pop(); // remove filename
    const cleanFolder = normalizeInternalFolderPath(segments);
    const cleanSegs = cleanFolder.split('/').filter(Boolean);
    const lastFolder = cleanSegs[cleanSegs.length - 1] || 'My Phone Music';
    return { folderPath: cleanFolder, albumGuess: lastFolder };
  }

  return { folderPath: 'Internal Storage/Music', albumGuess: 'My Phone Music' };
}

export async function getAudioDuration(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.src = url;
    let settled = false;

    const finish = (val: number) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(val);
    };

    audio.onloadedmetadata = () => {
      const d = audio.duration;
      finish(Number.isFinite(d) && d > 0 ? Math.round(d) : 180);
    };
    audio.onerror = () => finish(180);
    setTimeout(() => finish(180), 2200);
  });
}

async function extractWaveformFast(
  blob: Blob,
  seed: string,
  sharedCtx: AudioContext | null
): Promise<number[]> {
  if (!sharedCtx) return generateRealisticWaveform(seed, 36);
  try {
    const arrayBuffer = await blob.slice(0, 3 * 1024 * 1024).arrayBuffer();
    const audioBuffer = await sharedCtx.decodeAudioData(arrayBuffer);
    const rawData = audioBuffer.getChannelData(0);
    const samples = 36;
    const blockSize = Math.max(1, Math.floor(rawData.length / samples));
    const amplitudes: number[] = [];

    for (let i = 0; i < samples; i++) {
      const blockStart = blockSize * i;
      let sum = 0;
      const step = Math.max(1, Math.floor(blockSize / 20));
      let count = 0;
      for (let j = 0; j < blockSize && blockStart + j < rawData.length; j += step) {
        sum += Math.abs(rawData[blockStart + j]);
        count++;
      }
      amplitudes.push(count > 0 ? sum / count : 0.2);
    }

    const peak = Math.max(...amplitudes, 0.02);
    return amplitudes.map((a) => Math.max(0.12, Math.min(0.98, Number((a / peak).toFixed(3)))));
  } catch {
    return generateRealisticWaveform(seed, 36);
  }
}

export async function collectAudioFilesFromDirectoryHandle(
  dirHandle: FileSystemDirectoryHandle,
  parentPath?: string,
  maxDepth = 12,
  onFolderDiscovered?: (folderPath: string) => void
): Promise<ScannedAudioCandidate[]> {
  const results: ScannedAudioCandidate[] = [];
  if (maxDepth <= 0) return results;

  const baseSegments = parentPath
    ? parentPath.split('/').filter(Boolean)
    : dirHandle.name
    ? [dirHandle.name]
    : ['Music'];

  const isExplicitRoot = !parentPath && INTERNAL_ROOT_ALIASES.has((dirHandle.name || '').toLowerCase());
  const currentFolderPath = isExplicitRoot
    ? 'Internal Storage'
    : normalizeInternalFolderPath(baseSegments);

  let hasAudioInCurrentDir = false;
  const subDirPromises: Promise<ScannedAudioCandidate[]>[] = [];

  const iterable = (dirHandle as unknown as { values(): AsyncIterable<FileSystemHandle> }).values();
  try {
    for await (const entry of iterable) {
      if (entry.name.startsWith('.')) continue;
      if (entry.kind === 'file') {
        try {
          const file = await (entry as FileSystemFileHandle).getFile();
          if (isAudioFile(file)) {
            const folderPath =
              currentFolderPath === 'Internal Storage'
                ? 'Internal Storage/Root'
                : currentFolderPath;
            if (!hasAudioInCurrentDir) {
              hasAudioInCurrentDir = true;
              onFolderDiscovered?.(folderPath);
            }
            results.push({ file, folderPath });
          }
        } catch {
          // Ignore unreadable individual file
        }
      } else if (entry.kind === 'directory') {
        if (SKIPPED_SCAN_DIRS.has(entry.name.toLowerCase())) continue;
        const nextParent =
          currentFolderPath === 'Internal Storage'
            ? `Internal Storage/${entry.name}`
            : `${currentFolderPath}/${entry.name}`;
        subDirPromises.push(
          collectAudioFilesFromDirectoryHandle(
            entry as FileSystemDirectoryHandle,
            nextParent,
            maxDepth - 1,
            onFolderDiscovered
          )
        );
      }
    }

    for (const p of subDirPromises) {
      const sub = await p;
      if (sub.length > 0) results.push(...sub);
    }
  } catch (err) {
    console.warn('Directory walk warning:', err);
  }

  return results;
}

export async function verifyDirectoryReadPermission(
  dirHandle: FileSystemDirectoryHandle,
  requestIfPrompt = true
): Promise<boolean> {
  const ext = dirHandle as DirectoryHandleExt;
  if (!ext.queryPermission) return true;
  try {
    const state = await ext.queryPermission({ mode: 'read' });
    if (state === 'granted') return true;
    if (requestIfPrompt && ext.requestPermission) {
      const req = await ext.requestPermission({ mode: 'read' });
      return req === 'granted';
    }
    return false;
  } catch {
    return false;
  }
}

export async function pickAndSavePhoneFolder(): Promise<ScanDirectoryRecord | null> {
  if (!canUseDirectoryPicker()) return null;
  const picker = (window as unknown as {
    showDirectoryPicker: (opts?: {
      id?: string;
      mode?: 'read' | 'readwrite';
      startIn?: string;
    }) => Promise<FileSystemDirectoryHandle>;
  }).showDirectoryPicker;

  let handle: FileSystemDirectoryHandle;
  try {
    handle = await picker({ id: 'prime-one-phone-storage', mode: 'read', startIn: 'music' });
  } catch (firstErr) {
    const msg = firstErr instanceof Error ? firstErr.message : '';
    if (/abort|cancel/i.test(msg)) throw firstErr;
    handle = await picker({ mode: 'read' });
  }

  const existing = await getAllScanDirectoriesFromDB();
  for (const item of existing) {
    try {
      if (await item.handle.isSameEntry(handle)) {
        return item;
      }
    } catch {
      // Ignore comparison errors
    }
  }

  const record: ScanDirectoryRecord = {
    id: `dir-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: INTERNAL_ROOT_ALIASES.has((handle.name || '').toLowerCase())
      ? 'Internal Storage'
      : handle.name || 'Phone Music',
    handle,
    addedAt: Date.now(),
  };
  await saveScanDirectoryToDB(record);
  return record;
}

export async function getLinkedScanDirectories(): Promise<ScanDirectoryRecord[]> {
  return getAllScanDirectoriesFromDB();
}

export async function removeLinkedScanDirectory(id: string): Promise<void> {
  return deleteScanDirectoryFromDB(id);
}

function isBrokenOrMissingCover(coverUrl?: string): boolean {
  if (!coverUrl) return true;
  if (coverUrl.startsWith('blob:')) return true;
  return false;
}

function makeDedupKey(fileSize: number | undefined, folderPath: string | undefined, fileName?: string, title?: string): string {
  return `${fileSize || 0}::${(fileName || title || '').toLowerCase().trim()}::${(folderPath || '').toLowerCase().trim()}`;
}

export async function processScannedAudioFiles(
  candidates: ScannedAudioCandidate[],
  existingTracks: Track[],
  options: {
    autoExtractArt?: boolean;
    onProgress?: (done: number, total: number, currentName: string) => void;
    onTrackAdded?: (track: Track) => void;
    onTrackUpdated?: (track: Track) => void;
  } = {}
): Promise<{
  added: Track[];
  updated: Track[];
  skippedCount: number;
}> {
  const { autoExtractArt = true, onProgress, onTrackAdded, onTrackUpdated } = options;
  const audioCandidates = candidates.filter((c) => isAudioFile(c.file));

  const existingBySizeAndName = new Map<string, Track>();
  const existingBySizeAndFolder = new Map<string, Track>();
  existingTracks.forEach((tr) => {
    const fileBlobName = (tr.fileBlob as File | undefined)?.name;
    if (tr.fileSize) {
      existingBySizeAndName.set(
        makeDedupKey(tr.fileSize, tr.folderPath, fileBlobName, tr.title),
        tr
      );
      existingBySizeAndFolder.set(`${tr.fileSize}::${(fileBlobName || '').toLowerCase()}`, tr);
    }
  });

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      : null;
  let sharedCtx: AudioContext | null = null;
  try {
    sharedCtx = AudioCtx ? new AudioCtx() : null;
  } catch {
    sharedCtx = null;
  }

  const added: Track[] = [];
  const updated: Track[] = [];
  let skippedCount = 0;

  try {
    for (let i = 0; i < audioCandidates.length; i++) {
      const { file, folderPath: explicitFolder } = audioCandidates[i];
      onProgress?.(i + 1, audioCandidates.length, file.name);

      const { title: fallbackTitle, artist: fallbackArtist } = parseFilenameFallback(file.name);
      const { folderPath, albumGuess } = deriveFolderMetadata(file, explicitFolder);

      const match =
        existingBySizeAndName.get(makeDedupKey(file.size, folderPath, file.name, fallbackTitle)) ||
        existingBySizeAndFolder.get(`${file.size}::${file.name.toLowerCase()}`);

      if (match) {
        // Sync internal folderPath if previously imported under generic root, or heal missing cover art
        const needsFolderUpdate =
          folderPath &&
          match.folderPath !== folderPath &&
          (!match.folderPath || match.folderPath === 'Internal Storage/Music');
        if ((autoExtractArt && isBrokenOrMissingCover(match.coverUrl)) || needsFolderUpdate) {
          const meta =
            autoExtractArt && isBrokenOrMissingCover(match.coverUrl)
              ? await extractAudioMetadataAndArt(file, match.title, match.artist, {
                  fallbackProcedural: true,
                })
              : null;
          const healed: Track = {
            ...match,
            title: meta?.title || match.title,
            artist: meta?.artist || match.artist,
            album: meta?.album || match.album,
            year: meta?.year || match.year,
            genre: meta?.genre || match.genre,
            trackNumber: meta?.trackNumber || match.trackNumber,
            coverUrl: meta?.coverUrl || match.coverUrl,
            folderPath: needsFolderUpdate ? folderPath : match.folderPath,
            fileBlob: match.fileBlob || file,
          };
          await saveLocalTrackToDB(healed);
          updated.push(healed);
          onTrackUpdated?.(healed);
        } else {
          skippedCount++;
        }
        continue;
      }

      const [duration, meta, waveform] = await Promise.all([
        getAudioDuration(file),
        autoExtractArt
          ? extractAudioMetadataAndArt(file, fallbackTitle, fallbackArtist, {
              fallbackProcedural: true,
            })
          : extractAudioMetadataAndArt(file, fallbackTitle, fallbackArtist, {
              fallbackProcedural: false,
            }),
        extractWaveformFast(file, file.name + file.size, sharedCtx),
      ]);

      const track: Track = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title: meta.title || fallbackTitle,
        artist: meta.artist || fallbackArtist,
        album: meta.album || albumGuess,
        duration,
        url: URL.createObjectURL(file),
        coverUrl: meta.coverUrl,
        isLocal: true,
        source: 'local',
        dateAdded: Date.now(),
        genre: meta.genre || 'Local Audio',
        year: meta.year || new Date().getFullYear().toString(),
        trackNumber: meta.trackNumber,
        folderPath,
        playCount: 0,
        mimeType: file.type || 'audio/mpeg',
        fileSize: file.size,
        isFavorite: false,
        waveform,
        fileBlob: file,
      };

      await saveLocalTrackToDB(track);
      added.push(track);
      onTrackAdded?.(track);

      // Register in maps in case same folder scan encounters same file twice
      existingBySizeAndFolder.set(`${file.size}::${file.name.toLowerCase()}`, track);
    }
  } finally {
    if (sharedCtx) {
      sharedCtx.close().catch(() => {});
    }
  }

  return { added, updated, skippedCount };
}

/**
 * Automatically scans previously linked phone folders stored in IndexedDB.
 * When `silentOnly` is true (e.g. automatic background scan on startup/focus),
 * only directories that ALREADY have granted permission are scanned without interrupting the user.
 */
export async function runSavedFoldersScan(
  existingTracks: Track[],
  options: {
    autoExtractArt?: boolean;
    silentOnly?: boolean;
    onProgress?: (msg: string) => void;
    onFolderDiscovered?: (folderPath: string) => void;
    onTrackAdded?: (track: Track) => void;
    onTrackUpdated?: (track: Track) => void;
  } = {}
): Promise<{
  hasLinkedFolders: boolean;
  folderNames: string[];
  added: Track[];
  updated: Track[];
  skippedCount: number;
}> {
  const savedDirs = await getAllScanDirectoriesFromDB();
  if (savedDirs.length === 0) {
    return {
      hasLinkedFolders: false,
      folderNames: [],
      added: [],
      updated: [],
      skippedCount: 0,
    };
  }

  const allCandidates: ScannedAudioCandidate[] = [];
  const scannedNames: string[] = [];

  for (const rec of savedDirs) {
    const ok = await verifyDirectoryReadPermission(rec.handle, !options.silentOnly);
    if (!ok) continue;
    options.onProgress?.(`Auto-scanning "${rec.name}"...`);
    const found = await collectAudioFilesFromDirectoryHandle(
      rec.handle,
      undefined,
      12,
      options.onFolderDiscovered
    );
    allCandidates.push(...found);
    scannedNames.push(rec.name);
  }

  if (allCandidates.length === 0) {
    return {
      hasLinkedFolders: scannedNames.length > 0,
      folderNames: scannedNames,
      added: [],
      updated: [],
      skippedCount: 0,
    };
  }

  const res = await processScannedAudioFiles(allCandidates, existingTracks, {
    autoExtractArt: options.autoExtractArt ?? true,
    onProgress: (done, total, name) => {
      options.onProgress?.(`Scanning (${done}/${total}): ${name}`);
    },
    onTrackAdded: options.onTrackAdded,
    onTrackUpdated: options.onTrackUpdated,
  });

  return {
    hasLinkedFolders: true,
    folderNames: scannedNames,
    ...res,
  };
}

/**
 * Repairs any local IndexedDB tracks whose artwork was saved as an expired `blob:` URL
 * or is missing embedded art/tags, OR force-re-extracts original embedded art across all local tracks.
 */
export async function healLocalLibraryArtAndTags(
  tracks: Track[],
  options: {
    forceAll?: boolean;
    onProgress?: (done: number, total: number) => void;
    onTrackRepaired?: (updatedTrack: Track) => void;
  } = {}
): Promise<Track[]> {
  const { forceAll = false, onProgress, onTrackRepaired } = options;

  const targets = tracks.filter(
    (tr) =>
      tr.isLocal &&
      tr.fileBlob instanceof Blob &&
      (forceAll || isBrokenOrMissingCover(tr.coverUrl))
  );

  if (targets.length === 0) return [];

  const repairedList: Track[] = [];
  for (let i = 0; i < targets.length; i++) {
    const tr = targets[i];
    onProgress?.(i + 1, targets.length);
    if (!tr.fileBlob) continue;

    const meta = await extractAudioMetadataAndArt(tr.fileBlob, tr.title, tr.artist, {
      fallbackProcedural: isBrokenOrMissingCover(tr.coverUrl),
    });

    const nextCover = meta.hasEmbeddedArt
      ? meta.coverUrl
      : isBrokenOrMissingCover(tr.coverUrl)
      ? meta.coverUrl
      : tr.coverUrl;

    const updated: Track = {
      ...tr,
      title: meta.title || tr.title,
      artist: meta.artist || tr.artist,
      album: meta.album || tr.album,
      year: meta.year || tr.year,
      genre: meta.genre || tr.genre,
      trackNumber: meta.trackNumber || tr.trackNumber,
      coverUrl: nextCover,
    };

    await saveLocalTrackToDB(updated);
    repairedList.push(updated);
    onTrackRepaired?.(updated);

    // Yield briefly to keep UI responsive
    await new Promise((r) => setTimeout(r, 0));
  }

  return repairedList;
}
