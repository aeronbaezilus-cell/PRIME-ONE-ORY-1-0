/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ExtractedAudioMeta {
  title?: string;
  artist?: string;
  album?: string;
  year?: string;
  genre?: string;
  trackNumber?: number;
  coverUrl?: string;
  hasEmbeddedArt: boolean;
}

function readUint32BE(b: Uint8Array, off: number): number {
  return ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
}

function readUint32LE(b: Uint8Array, off: number): number {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}

function readUint24BE(b: Uint8Array, off: number): number {
  return ((b[off] << 16) | (b[off + 1] << 8) | b[off + 2]) >>> 0;
}

function readSyncSafe32(b: Uint8Array, off: number): number {
  return (
    ((b[off] & 0x7f) << 21) |
    ((b[off + 1] & 0x7f) << 14) |
    ((b[off + 2] & 0x7f) << 7) |
    (b[off + 3] & 0x7f)
  ) >>> 0;
}

function removeUnsynchronisation(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  let j = 0;
  for (let i = 0; i < data.length; i++) {
    out[j++] = data[i];
    if (data[i] === 0xff && i + 1 < data.length && data[i + 1] === 0x00) {
      i++; // skip inserted 0x00
    }
  }
  return out.subarray(0, j);
}

function decodeTextBytes(bytes: Uint8Array, encoding: number): string {
  if (bytes.length === 0) return '';
  let label = 'iso-8859-1';
  let start = 0;

  if (encoding === 1) {
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      label = 'utf-16le';
      start = 2;
    } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      label = 'utf-16be';
      start = 2;
    } else {
      label = 'utf-16le';
    }
  } else if (encoding === 2) {
    label = 'utf-16be';
  } else if (encoding === 3) {
    label = 'utf-8';
  }

  let end = bytes.length;
  if (encoding === 1 || encoding === 2) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) {
        end = i;
        break;
      }
    }
  } else {
    for (let i = start; i < bytes.length; i++) {
      if (bytes[i] === 0) {
        end = i;
        break;
      }
    }
  }

  try {
    return new TextDecoder(label).decode(bytes.subarray(start, end)).replace(/\0+$/, '').trim();
  } catch {
    let fallback = '';
    for (let i = start; i < end; i++) {
      const c = bytes[i];
      if (c >= 32 && c < 127) fallback += String.fromCharCode(c);
    }
    return fallback.trim();
  }
}

function findNullTerminator(bytes: Uint8Array, start: number, doubleByte: boolean): number {
  if (doubleByte) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) return i + 2;
    }
    return bytes.length;
  }
  for (let i = start; i < bytes.length; i++) {
    if (bytes[i] === 0) return i + 1;
  }
  return bytes.length;
}

function asciiAt(b: Uint8Array, off: number, len: number): string {
  let s = '';
  for (let i = 0; i < len && off + i < b.length; i++) {
    s += String.fromCharCode(b[off + i]);
  }
  return s;
}

const ID3_GENRES = [
  'Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop',
  'Jazz', 'Metal', 'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae',
  'Rock', 'Techno', 'Industrial', 'Alternative', 'Ska', 'Death Metal', 'Pranks',
  'Soundtrack', 'Euro-Techno', 'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk', 'Fusion',
  'Trance', 'Classical', 'Instrumental', 'Acid', 'House', 'Game', 'Sound Clip',
  'Gospel', 'Noise', 'AlternRock', 'Bass', 'Soul', 'Punk', 'Space', 'Meditative',
  'Instrumental Pop', 'Instrumental Rock', 'Ethnic', 'Gothic', 'Darkwave',
  'Techno-Industrial', 'Electronic', 'Pop-Folk', 'Eurodance', 'Dream', 'Southern Rock',
  'Comedy', 'Cult', 'Gangsta', 'Top 40', 'Christian Rap', 'Pop/Funk', 'Jungle',
  'Native American', 'Cabaret', 'New Wave', 'Psychadelic', 'Rave', 'Showtunes',
  'Trailer', 'Lo-Fi', 'Tribal', 'Acid Punk', 'Acid Jazz', 'Polka', 'Retro', 'Musical',
  'Rock & Roll', 'Hard Rock',
];

function cleanId3Genre(raw: string): string {
  const m = raw.match(/^\((\d+)\)(.*)$/);
  if (m) {
    const idx = Number(m[1]);
    const rest = m[2].trim();
    if (rest) return rest;
    return ID3_GENRES[idx] || raw;
  }
  if (/^\d+$/.test(raw)) {
    const idx = Number(raw);
    return ID3_GENRES[idx] || raw;
  }
  return raw;
}

function sniffImageMime(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    asciiAt(bytes, 0, 4) === 'RIFF' &&
    asciiAt(bytes, 8, 4) === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (asciiAt(bytes, 0, 3) === 'GIF') return 'image/gif';
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
  return null;
}

interface ParsedPicture {
  bytes: Uint8Array;
  mime: string;
  pictureType: number;
}

interface ContainerParseResult {
  meta: Omit<ExtractedAudioMeta, 'coverUrl' | 'hasEmbeddedArt'>;
  pictures: ParsedPicture[];
}

function parseId3v2(bytes: Uint8Array): ContainerParseResult | null {
  if (bytes.length < 10 || asciiAt(bytes, 0, 3) !== 'ID3') return null;

  const major = bytes[3];
  const flags = bytes[5];
  const tagSize = readSyncSafe32(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);

  let body = bytes.subarray(10, tagEnd);
  if ((flags & 0x80) !== 0 && major <= 3) {
    body = removeUnsynchronisation(body);
  }

  let offset = 0;
  // Extended header in v2.3 / v2.4
  if ((flags & 0x40) !== 0 && body.length >= 4) {
    if (major === 3) {
      const extSize = readUint32BE(body, 0);
      offset += 4 + extSize;
    } else if (major === 4) {
      const extSize = readSyncSafe32(body, 0);
      offset += extSize;
    }
  }

  const meta: ContainerParseResult['meta'] = {};
  const pictures: ParsedPicture[] = [];

  while (offset < body.length) {
    if (major === 2) {
      if (offset + 6 > body.length) break;
      const frameId = asciiAt(body, offset, 3);
      if (frameId === '\0\0\0' || !/^[A-Z0-9]{3}$/.test(frameId)) break;
      const frameSize = readUint24BE(body, offset + 3);
      offset += 6;
      if (frameSize <= 0 || offset + frameSize > body.length) break;
      const frameData = body.subarray(offset, offset + frameSize);
      offset += frameSize;

      if (frameId === 'TT2' && frameData.length > 1) {
        meta.title = meta.title || decodeTextBytes(frameData.subarray(1), frameData[0]);
      } else if (frameId === 'TP1' && frameData.length > 1) {
        meta.artist = meta.artist || decodeTextBytes(frameData.subarray(1), frameData[0]);
      } else if (frameId === 'TAL' && frameData.length > 1) {
        meta.album = meta.album || decodeTextBytes(frameData.subarray(1), frameData[0]);
      } else if (frameId === 'TYE' && frameData.length > 1) {
        meta.year = meta.year || decodeTextBytes(frameData.subarray(1), frameData[0]).slice(0, 4);
      } else if (frameId === 'TCO' && frameData.length > 1) {
        meta.genre = meta.genre || cleanId3Genre(decodeTextBytes(frameData.subarray(1), frameData[0]));
      } else if (frameId === 'TRK' && frameData.length > 1) {
        const n = parseInt(decodeTextBytes(frameData.subarray(1), frameData[0]), 10);
        if (Number.isFinite(n) && n > 0) meta.trackNumber = meta.trackNumber || n;
      } else if (frameId === 'PIC' && frameData.length > 6) {
        const enc = frameData[0];
        const fmt = asciiAt(frameData, 1, 3).toUpperCase();
        const picType = frameData[4];
        const imgStart = findNullTerminator(frameData, 5, enc === 1 || enc === 2);
        const imgBytes = frameData.subarray(imgStart);
        if (imgBytes.length > 128) {
          const mime =
            sniffImageMime(imgBytes) ||
            (fmt === 'PNG' ? 'image/png' : 'image/jpeg');
          pictures.push({ bytes: imgBytes, mime, pictureType: picType });
        }
      }
    } else {
      if (offset + 10 > body.length) break;
      const frameId = asciiAt(body, offset, 4);
      if (frameId === '\0\0\0\0' || !/^[A-Z0-9]{4}$/.test(frameId)) break;
      const frameSize =
        major === 4 ? readSyncSafe32(body, offset + 4) : readUint32BE(body, offset + 4);
      const frameFlags2 = body[offset + 9];
      offset += 10;
      if (frameSize <= 0 || offset + frameSize > body.length) break;

      let frameData = body.subarray(offset, offset + frameSize);
      offset += frameSize;

      // ID3v2.4 per-frame unsynchronisation / data length indicator
      if (major === 4) {
        if ((frameFlags2 & 0x01) !== 0 && frameData.length > 4) {
          frameData = frameData.subarray(4);
        }
        if ((frameFlags2 & 0x02) !== 0) {
          frameData = removeUnsynchronisation(frameData);
        }
      }

      if (frameId === 'TIT2' && frameData.length > 1) {
        meta.title = meta.title || decodeTextBytes(frameData.subarray(1), frameData[0]);
      } else if (frameId === 'TPE1' && frameData.length > 1) {
        meta.artist = meta.artist || decodeTextBytes(frameData.subarray(1), frameData[0]);
      } else if (frameId === 'TPE2' && frameData.length > 1 && !meta.artist) {
        meta.artist = decodeTextBytes(frameData.subarray(1), frameData[0]);
      } else if (frameId === 'TALB' && frameData.length > 1) {
        meta.album = meta.album || decodeTextBytes(frameData.subarray(1), frameData[0]);
      } else if ((frameId === 'TYER' || frameId === 'TDRC') && frameData.length > 1) {
        const yr = decodeTextBytes(frameData.subarray(1), frameData[0]).slice(0, 4);
        if (/^\d{4}$/.test(yr)) meta.year = meta.year || yr;
      } else if (frameId === 'TCON' && frameData.length > 1) {
        meta.genre = meta.genre || cleanId3Genre(decodeTextBytes(frameData.subarray(1), frameData[0]));
      } else if (frameId === 'TRCK' && frameData.length > 1) {
        const n = parseInt(decodeTextBytes(frameData.subarray(1), frameData[0]), 10);
        if (Number.isFinite(n) && n > 0) meta.trackNumber = meta.trackNumber || n;
      } else if (frameId === 'APIC' && frameData.length > 4) {
        const enc = frameData[0];
        let mimeEnd = 1;
        while (mimeEnd < frameData.length && frameData[mimeEnd] !== 0) mimeEnd++;
        let mime = asciiAt(frameData, 1, mimeEnd - 1).trim().toLowerCase();
        const afterMime = mimeEnd + 1;
        if (afterMime >= frameData.length) continue;
        const picType = frameData[afterMime];
        const imgStart = findNullTerminator(frameData, afterMime + 1, enc === 1 || enc === 2);
        const imgBytes = frameData.subarray(imgStart);
        if (imgBytes.length > 128) {
          const sniffed = sniffImageMime(imgBytes);
          if (sniffed) {
            mime = sniffed;
          } else if (!mime.startsWith('image/')) {
            mime = 'image/jpeg';
          }
          pictures.push({ bytes: imgBytes, mime, pictureType: picType });
        }
      }
    }
  }

  return { meta, pictures };
}

function parseFlacPictureBlock(block: Uint8Array): ParsedPicture | null {
  if (block.length < 32) return null;
  let pos = 0;
  const picType = readUint32BE(block, pos);
  pos += 4;
  const mimeLen = readUint32BE(block, pos);
  pos += 4;
  if (pos + mimeLen + 4 > block.length) return null;
  const mime = asciiAt(block, pos, mimeLen).toLowerCase();
  pos += mimeLen;
  const descLen = readUint32BE(block, pos);
  pos += 4 + descLen + 16; // skip description + width/height/depth/colors
  if (pos + 4 > block.length) return null;
  const picLen = readUint32BE(block, pos);
  pos += 4;
  if (picLen <= 128 || pos + picLen > block.length) return null;
  const picBytes = block.subarray(pos, pos + picLen);
  const resolvedMime = sniffImageMime(picBytes) || (mime.startsWith('image/') ? mime : 'image/jpeg');
  return { bytes: picBytes, mime: resolvedMime, pictureType: picType };
}

function parseVorbisCommentBlock(block: Uint8Array, meta: ContainerParseResult['meta'], pictures: ParsedPicture[]) {
  if (block.length < 8) return;
  let pos = 0;
  const vendorLen = readUint32LE(block, pos);
  pos += 4 + vendorLen;
  if (pos + 4 > block.length) return;
  const count = readUint32LE(block, pos);
  pos += 4;
  const decoder = new TextDecoder('utf-8');

  for (let i = 0; i < count && pos + 4 <= block.length; i++) {
    const len = readUint32LE(block, pos);
    pos += 4;
    if (pos + len > block.length) break;
    const entry = decoder.decode(block.subarray(pos, pos + len));
    pos += len;
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const key = entry.slice(0, eq).toUpperCase();
    const val = entry.slice(eq + 1).trim();
    if (!val) continue;

    if (key === 'TITLE') meta.title = meta.title || val;
    else if (key === 'ARTIST') meta.artist = meta.artist || val;
    else if (key === 'ALBUM') meta.album = meta.album || val;
    else if (key === 'DATE' || key === 'YEAR') {
      const m = val.match(/\d{4}/);
      if (m) meta.year = meta.year || m[0];
    } else if (key === 'GENRE') meta.genre = meta.genre || val;
    else if (key === 'TRACKNUMBER') {
      const n = parseInt(val, 10);
      if (Number.isFinite(n) && n > 0) meta.trackNumber = meta.trackNumber || n;
    } else if (key === 'METADATA_BLOCK_PICTURE') {
      try {
        const binStr = atob(val.replace(/\s+/g, ''));
        const picBlock = new Uint8Array(binStr.length);
        for (let k = 0; k < binStr.length; k++) picBlock[k] = binStr.charCodeAt(k);
        const pic = parseFlacPictureBlock(picBlock);
        if (pic) pictures.push(pic);
      } catch {
        // Ignore malformed base64 block
      }
    }
  }
}

async function parseFlac(file: Blob): Promise<ContainerParseResult | null> {
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  if (head.length < 8 || asciiAt(head, 0, 4) !== 'fLaC') return null;

  const meta: ContainerParseResult['meta'] = {};
  const pictures: ParsedPicture[] = [];
  let offset = 4;
  let isLast = false;

  while (!isLast && offset + 4 < file.size && offset < 24 * 1024 * 1024) {
    const hdr = new Uint8Array(await file.slice(offset, offset + 4).arrayBuffer());
    if (hdr.length < 4) break;
    isLast = (hdr[0] & 0x80) !== 0;
    const blockType = hdr[0] & 0x7f;
    const blockSize = readUint24BE(hdr, 1);
    offset += 4;
    if (offset + blockSize > file.size) break;

    if (blockType === 4 || blockType === 6) {
      const block = new Uint8Array(await file.slice(offset, offset + blockSize).arrayBuffer());
      if (blockType === 4) {
        parseVorbisCommentBlock(block, meta, pictures);
      } else if (blockType === 6) {
        const pic = parseFlacPictureBlock(block);
        if (pic) pictures.push(pic);
      }
    }
    offset += blockSize;
  }

  return { meta, pictures };
}

function parseOgg(bytes: Uint8Array): ContainerParseResult | null {
  if (bytes.length < 32 || asciiAt(bytes, 0, 4) !== 'OggS') return null;

  const meta: ContainerParseResult['meta'] = {};
  const pictures: ParsedPicture[] = [];

  // Reassemble packet payloads across initial Ogg pages
  let pos = 0;
  let assembled = new Uint8Array(0);
  let packetsAssembled = 0;

  while (pos + 27 < bytes.length && packetsAssembled < 4) {
    if (asciiAt(bytes, pos, 4) !== 'OggS') break;
    const pageSegments = bytes[pos + 26];
    const segTableStart = pos + 27;
    if (segTableStart + pageSegments > bytes.length) break;

    let bodySize = 0;
    for (let s = 0; s < pageSegments; s++) {
      bodySize += bytes[segTableStart + s];
    }
    const bodyStart = segTableStart + pageSegments;
    if (bodyStart + bodySize > bytes.length) break;

    let segOff = bodyStart;
    for (let s = 0; s < pageSegments; s++) {
      const segLen = bytes[segTableStart + s];
      const next = new Uint8Array(assembled.length + segLen);
      next.set(assembled);
      next.set(bytes.subarray(segOff, segOff + segLen), assembled.length);
      assembled = next;
      segOff += segLen;

      if (segLen < 255) {
        packetsAssembled++;
        // Check if this completed packet is Vorbis comment (\x03vorbis) or OpusTags
        if (
          assembled.length > 7 &&
          assembled[0] === 0x03 &&
          asciiAt(assembled, 1, 6) === 'vorbis'
        ) {
          parseVorbisCommentBlock(assembled.subarray(7), meta, pictures);
        } else if (
          assembled.length > 8 &&
          asciiAt(assembled, 0, 8) === 'OpusTags'
        ) {
          parseVorbisCommentBlock(assembled.subarray(8), meta, pictures);
        }
        assembled = new Uint8Array(0);
      }
    }
    pos = bodyStart + bodySize;
  }

  return { meta, pictures };
}

function parseMp4Ilst(ilst: Uint8Array, meta: ContainerParseResult['meta'], pictures: ParsedPicture[]) {
  const decoder = new TextDecoder('utf-8');
  let off = 0;

  while (off + 8 <= ilst.length) {
    const atomSize = readUint32BE(ilst, off);
    const atomType = asciiAt(ilst, off + 4, 4);
    if (atomSize < 8 || off + atomSize > ilst.length) break;

    // Look for nested 'data' sub-box
    let subOff = off + 8;
    const atomEnd = off + atomSize;
    while (subOff + 16 <= atomEnd) {
      const subSize = readUint32BE(ilst, subOff);
      const subType = asciiAt(ilst, subOff + 4, 4);
      if (subSize < 16 || subOff + subSize > atomEnd) break;

      if (subType === 'data') {
        const dataType = readUint32BE(ilst, subOff + 8);
        const payload = ilst.subarray(subOff + 16, subOff + subSize);

        if (atomType === 'covr' && payload.length > 128) {
          const sniffed = sniffImageMime(payload);
          const mime =
            sniffed ||
            (dataType === 14 ? 'image/png' : 'image/jpeg');
          pictures.push({ bytes: payload, mime, pictureType: 3 });
        } else if (dataType === 1 || dataType === 0) {
          const text = decoder.decode(payload).replace(/\0+$/, '').trim();
          if (text) {
            if (atomType === '\u00a9nam') meta.title = meta.title || text;
            else if (atomType === '\u00a9ART' || atomType === 'aART') {
              meta.artist = meta.artist || text;
            } else if (atomType === '\u00a9alb') meta.album = meta.album || text;
            else if (atomType === '\u00a9day') {
              const m = text.match(/\d{4}/);
              if (m) meta.year = meta.year || m[0];
            } else if (atomType === '\u00a9gen') meta.genre = meta.genre || text;
          }
        } else if (atomType === 'trkn' && payload.length >= 4) {
          const trackNo = (payload[2] << 8) | payload[3];
          if (trackNo > 0) meta.trackNumber = meta.trackNumber || trackNo;
        }
      }
      subOff += subSize;
    }

    off += atomSize;
  }
}

function findMp4ChildBox(buf: Uint8Array, start: number, end: number, target: string): { start: number; end: number } | null {
  let off = start;
  while (off + 8 <= end) {
    let size = readUint32BE(buf, off);
    const type = asciiAt(buf, off + 4, 4);
    let headerLen = 8;
    if (size === 1 && off + 16 <= end) {
      // 64-bit size (fit within JS safe integer)
      const hi = readUint32BE(buf, off + 8);
      const lo = readUint32BE(buf, off + 12);
      size = hi * 0x100000000 + lo;
      headerLen = 16;
    } else if (size === 0) {
      size = end - off;
    }
    if (size < headerLen || off + size > end) break;
    if (type === target) {
      return { start: off + headerLen, end: off + size };
    }
    off += size;
  }
  return null;
}

async function parseMp4(file: Blob): Promise<ContainerParseResult | null> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (head.length < 12 || asciiAt(head, 4, 4) !== 'ftyp') return null;

  const meta: ContainerParseResult['meta'] = {};
  const pictures: ParsedPicture[] = [];

  // Walk top-level atoms by slicing headers only (fast even if moov is at the end of a 100MB file)
  let offset = 0;
  let moovStart = -1;
  let moovSize = 0;

  while (offset + 8 <= file.size) {
    const boxHdr = new Uint8Array(await file.slice(offset, offset + 16).arrayBuffer());
    if (boxHdr.length < 8) break;
    let size = readUint32BE(boxHdr, 0);
    const type = asciiAt(boxHdr, 4, 4);
    let hdrLen = 8;
    if (size === 1 && boxHdr.length >= 16) {
      const hi = readUint32BE(boxHdr, 8);
      const lo = readUint32BE(boxHdr, 12);
      size = hi * 0x100000000 + lo;
      hdrLen = 16;
    } else if (size === 0) {
      size = file.size - offset;
    }
    if (size < hdrLen) break;

    if (type === 'moov') {
      moovStart = offset + hdrLen;
      moovSize = Math.min(size - hdrLen, 20 * 1024 * 1024);
      break;
    }
    offset += size;
  }

  if (moovStart < 0 || moovSize <= 8) return { meta, pictures };

  const moovBuf = new Uint8Array(await file.slice(moovStart, moovStart + moovSize).arrayBuffer());
  const udta = findMp4ChildBox(moovBuf, 0, moovBuf.length, 'udta');
  if (!udta) return { meta, pictures };
  const metaBox = findMp4ChildBox(moovBuf, udta.start, udta.end, 'meta');
  if (!metaBox || metaBox.end - metaBox.start < 12) return { meta, pictures };

  // 'meta' is a FullBox with 4-byte version/flags before children
  const ilst = findMp4ChildBox(moovBuf, metaBox.start + 4, metaBox.end, 'ilst');
  if (!ilst) return { meta, pictures };

  parseMp4Ilst(moovBuf.subarray(ilst.start, ilst.end), meta, pictures);
  return { meta, pictures };
}

/**
 * EXIF-safe JPEG & PNG byte scanner fallback.
 * Skips JPEG APPn/marker segments cleanly so EXIF thumbnails never truncate the main image.
 */
function fallbackScanImageBytes(bytes: Uint8Array): ParsedPicture | null {
  for (let i = 0; i < bytes.length - 16; i++) {
    // JPEG start: FF D8 FF E0..FE or FF D8 FF DB/C0
    if (
      bytes[i] === 0xff &&
      bytes[i + 1] === 0xd8 &&
      bytes[i + 2] === 0xff &&
      (bytes[i + 3] >= 0xc0 && bytes[i + 3] <= 0xfe)
    ) {
      let pos = i + 2;
      let validJpeg = false;
      while (pos + 4 < bytes.length) {
        if (bytes[pos] !== 0xff) break;
        const marker = bytes[pos + 1];
        if (marker === 0xd9) {
          pos += 2;
          validJpeg = true;
          break;
        }
        if (marker === 0xda) {
          // Start of Scan: now look for FF D9 (skipping FF 00 byte-stuffing and RSTn markers FF D0..D7)
          pos += 2;
          while (pos + 1 < bytes.length) {
            if (bytes[pos] === 0xff && bytes[pos + 1] === 0xd9) {
              pos += 2;
              validJpeg = true;
              break;
            }
            pos++;
          }
          break;
        }
        if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
          pos += 2;
          continue;
        }
        const segLen = (bytes[pos + 2] << 8) | bytes[pos + 3];
        if (segLen < 2 || pos + 2 + segLen > bytes.length) break;
        pos += 2 + segLen;
      }

      if (validJpeg && pos - i > 1024) {
        return {
          bytes: bytes.subarray(i, pos),
          mime: 'image/jpeg',
          pictureType: 3,
        };
      }
    }

    // PNG signature: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[i] === 0x89 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x4e &&
      bytes[i + 3] === 0x47 &&
      bytes[i + 4] === 0x0d &&
      bytes[i + 5] === 0x0a &&
      bytes[i + 6] === 0x1a &&
      bytes[i + 7] === 0x0a
    ) {
      let pos = i + 8;
      while (pos + 12 <= bytes.length) {
        const chunkLen = readUint32BE(bytes, pos);
        const chunkType = asciiAt(bytes, pos + 4, 4);
        const nextPos = pos + 12 + chunkLen;
        if (nextPos > bytes.length) break;
        if (chunkType === 'IEND') {
          if (nextPos - i > 512) {
            return {
              bytes: bytes.subarray(i, nextPos),
              mime: 'image/png',
              pictureType: 3,
            };
          }
          break;
        }
        pos = nextPos;
      }
    }
  }
  return null;
}

/**
 * Validates decoded image bytes via Canvas/Image and compacts into a persistent data URI
 * so artwork never breaks across browser sessions or PWA restarts.
 */
async function pictureToPersistentDataUrl(pic: ParsedPicture): Promise<string | null> {
  const copy = new Uint8Array(pic.bytes.byteLength);
  copy.set(pic.bytes);
  const blob = new Blob([copy], { type: pic.mime });

  // Validate image decodes cleanly and resize large > 1MB covers to <= 640px for fast IndexedDB rendering
  if (typeof document !== 'undefined') {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objectUrl;
      });

      const maxDim = 640;
      const w = img.naturalWidth || 512;
      const h = img.naturalHeight || 512;
      if (w < 16 || h < 16) return null;

      const scale = Math.min(1, maxDim / Math.max(w, h));
      const outW = Math.max(1, Math.round(w * scale));
      const outH = Math.max(1, Math.round(h * scale));

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, outW, outH);
        const outMime = pic.mime === 'image/png' && outW <= 512 ? 'image/png' : 'image/jpeg';
        return canvas.toDataURL(outMime, 0.88);
      }
    } catch {
      return null;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  // Fallback FileReader DataURL if DOM canvas isn't available
  return await new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

function pickBestPicture(pictures: ParsedPicture[]): ParsedPicture[] {
  if (pictures.length <= 1) return pictures;
  return [...pictures].sort((a, b) => {
    // Picture type 3 = Cover (front)
    const aScore = a.pictureType === 3 ? 2 : a.pictureType === 0 ? 1 : 0;
    const bScore = b.pictureType === 3 ? 2 : b.pictureType === 0 ? 1 : 0;
    if (bScore !== aScore) return bScore - aScore;
    return b.bytes.length - a.bytes.length;
  });
}

/**
 * Extracts real embedded metadata (title, artist, album, year, genre, track #) and
 * original album cover art from MP3 (ID3v2.2/2.3/2.4), M4A/MP4, FLAC, and OGG/Opus audio blobs.
 * Returns a persistent `data:image/...` URI (never ephemeral `blob:` URLs).
 */
export async function extractAudioMetadataAndArt(
  file: Blob,
  fallbackTitle: string,
  fallbackArtist: string,
  options: { fallbackProcedural?: boolean } = {}
): Promise<ExtractedAudioMeta> {
  const { fallbackProcedural = true } = options;

  try {
    const headerSlice = new Uint8Array(await file.slice(0, Math.min(file.size, 64)).arrayBuffer());
    const sig4 = asciiAt(headerSlice, 0, 4);
    const sig3 = asciiAt(headerSlice, 0, 3);

    let parsed: ContainerParseResult | null = null;

    if (sig3 === 'ID3') {
      // Read exact ID3v2 header declared size (up to 20MB for huge embedded lossless artwork)
      const declaredSize = headerSlice.length >= 10 ? 10 + readSyncSafe32(headerSlice, 6) : 2 * 1024 * 1024;
      const readLen = Math.min(file.size, Math.max(declaredSize, 512 * 1024), 20 * 1024 * 1024);
      const id3Bytes = new Uint8Array(await file.slice(0, readLen).arrayBuffer());
      parsed = parseId3v2(id3Bytes);
    } else if (asciiAt(headerSlice, 4, 4) === 'ftyp') {
      parsed = await parseMp4(file);
    } else if (sig4 === 'fLaC') {
      parsed = await parseFlac(file);
    } else if (sig4 === 'OggS') {
      const oggLen = Math.min(file.size, 2 * 1024 * 1024);
      const oggBytes = new Uint8Array(await file.slice(0, oggLen).arrayBuffer());
      parsed = parseOgg(oggBytes);
    }

    // Fallback scan for ID3v2 appearing slightly after zero padding or raw embedded JPEG/PNG
    if (!parsed || parsed.pictures.length === 0) {
      const scanLen = Math.min(file.size, 4 * 1024 * 1024);
      const scanBytes = new Uint8Array(await file.slice(0, scanLen).arrayBuffer());
      const rawPic = fallbackScanImageBytes(scanBytes);
      if (rawPic) {
        parsed = parsed || { meta: {}, pictures: [] };
        parsed.pictures.push(rawPic);
      }
    }

    const candidates = parsed ? pickBestPicture(parsed.pictures) : [];
    for (const pic of candidates) {
      const dataUrl = await pictureToPersistentDataUrl(pic);
      if (dataUrl) {
        return {
          ...(parsed?.meta || {}),
          coverUrl: dataUrl,
          hasEmbeddedArt: true,
        };
      }
    }

    return {
      ...(parsed?.meta || {}),
      coverUrl: fallbackProcedural
        ? generateProceduralAlbumArt(
            parsed?.meta.title || fallbackTitle,
            parsed?.meta.artist || fallbackArtist
          )
        : undefined,
      hasEmbeddedArt: false,
    };
  } catch (err) {
    console.warn('Note on metadata & art extraction:', err);
    return {
      coverUrl: fallbackProcedural
        ? generateProceduralAlbumArt(fallbackTitle, fallbackArtist)
        : undefined,
      hasEmbeddedArt: false,
    };
  }
}

/**
 * Extracts embedded album artwork (JPEG/PNG/WEBP) from MP3, FLAC, M4A, or OGG audio blobs.
 * Returns a persistent base64 data URI, or falls back to procedural vinyl cover art.
 */
export async function extractEmbeddedAlbumArt(
  file: Blob,
  fallbackTitle: string,
  fallbackArtist: string
): Promise<string> {
  const res = await extractAudioMetadataAndArt(file, fallbackTitle, fallbackArtist, {
    fallbackProcedural: true,
  });
  return res.coverUrl || generateProceduralAlbumArt(fallbackTitle, fallbackArtist);
}

/**
 * Generates an original square album cover (512x512) for songs without embedded art
 */
export function generateProceduralAlbumArt(title: string, artist: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return './icon.svg';

  // Deterministic color palette from title & artist
  let hash = 0;
  const seed = title + artist;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }

  const hue1 = Math.abs(hash % 360);
  const hue2 = (hue1 + 45 + Math.abs((hash >> 3) % 90)) % 360;

  const gradient = ctx.createLinearGradient(0, 0, 512, 512);
  gradient.addColorStop(0, `hsl(${hue1}, 75%, 16%)`);
  gradient.addColorStop(0.5, `hsl(${hue2}, 65%, 10%)`);
  gradient.addColorStop(1, '#05070d');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = `hsla(${hue1}, 80%, 65%, 0.15)`;
  ctx.lineWidth = 1.5;
  for (let r = 80; r < 240; r += 20) {
    ctx.beginPath();
    ctx.arc(256, 220, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  const discGrad = ctx.createRadialGradient(256, 220, 10, 256, 220, 110);
  discGrad.addColorStop(0, `hsl(${hue1}, 90%, 55%)`);
  discGrad.addColorStop(0.7, `hsl(${hue2}, 80%, 35%)`);
  discGrad.addColorStop(1, '#090d16');
  ctx.fillStyle = discGrad;
  ctx.beginPath();
  ctx.arc(256, 220, 100, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#05070d';
  ctx.beginPath();
  ctx.arc(256, 220, 18, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(256, 220);
  ctx.rotate((hash % 180) * (Math.PI / 180));
  const sheenGrad = ctx.createLinearGradient(-100, -100, 100, 100);
  sheenGrad.addColorStop(0, 'rgba(255,255,255,0.25)');
  sheenGrad.addColorStop(0.5, 'transparent');
  sheenGrad.addColorStop(1, 'rgba(255,255,255,0.15)');
  ctx.fillStyle = sheenGrad;
  ctx.fillRect(-100, -100, 200, 200);
  ctx.restore();

  ctx.fillStyle = 'rgba(7, 11, 20, 0.85)';
  ctx.fillRect(20, 360, 472, 130);
  ctx.strokeStyle = `hsla(${hue1}, 80%, 60%, 0.3)`;
  ctx.lineWidth = 1;
  ctx.strokeRect(20, 360, 472, 130);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  const displayTitle = title.length > 24 ? title.slice(0, 22) + '...' : title;
  ctx.fillText(displayTitle, 256, 410);

  ctx.fillStyle = `hsl(${hue1}, 85%, 70%)`;
  ctx.font = '600 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const displayArtist = artist.length > 30 ? artist.slice(0, 28) + '...' : artist;
  ctx.fillText(displayArtist, 256, 442);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.font = 'bold 10px monospace';
  ctx.fillText('ORIGINAL MASTER RECORDING • STEREO', 256, 470);

  return canvas.toDataURL('image/jpeg', 0.9);
}
