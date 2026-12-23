import { inflateRawSync } from 'node:zlib';

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_EXTRACTED_TEXT_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_ZIP_ENTRIES = 200;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;

interface ZipEntry {
  name: string;
  flags: number;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

export function validateUtf8Text(buffer: Buffer): string {
  if (buffer.length > MAX_EXTRACTED_TEXT_BYTES) {
    throw new Error('Chat text exceeds the 2 MB size limit.');
  }
  if (buffer.includes(0)) {
    throw new Error('File appears to be binary rather than a UTF-8 text export.');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new Error('File is not valid UTF-8 text.');
  }
}

function findEndOfCentralDirectory(buf: Buffer): number {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIGNATURE) {
      return i;
    }
  }
  return -1;
}

function parseCentralDirectory(buf: Buffer): ZipEntry[] {
  const eocdOffset = findEndOfCentralDirectory(buf);
  if (eocdOffset === -1) {
    throw new Error('Invalid .zip archive: missing end of central directory.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buf.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);

  if (totalEntries === 0 || totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(
      totalEntries === 0
        ? 'The .zip archive is empty.'
        : `The .zip archive contains too many files (max ${MAX_ZIP_ENTRIES}).`,
    );
  }
  if (centralDirOffset + centralDirSize > buf.length) {
    throw new Error('Invalid .zip archive: central directory is truncated.');
  }

  const entries: ZipEntry[] = [];
  let offset = centralDirOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== CENTRAL_DIR_SIGNATURE) {
      throw new Error('Invalid .zip archive: corrupt central directory entry.');
    }

    const flags = buf.readUInt16LE(offset + 8);
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const uncompressedSize = buf.readUInt32LE(offset + 24);
    const fileNameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localHeaderOffset = buf.readUInt32LE(offset + 42);

    const nameEnd = offset + 46 + fileNameLen;
    if (nameEnd > buf.length) {
      throw new Error('Invalid .zip archive: truncated filename.');
    }
    const name = buf.subarray(offset + 46, nameEnd).toString('utf-8');

    entries.push({
      name,
      flags,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    offset = nameEnd + extraLen + commentLen;
  }

  return entries;
}

function isCandidateChatFile(name: string): boolean {
  const normalized = name.replace(/\\/g, '/');
  if (normalized.endsWith('/')) return false;
  if (normalized.startsWith('__MACOSX/') || normalized.includes('/__MACOSX/')) return false;
  const base = normalized.split('/').pop() ?? '';
  if (base.startsWith('._')) return false;
  return base.toLowerCase().endsWith('.txt');
}

export function extractChatTextFromZip(zipBuffer: Buffer): {
  content: string;
  entryName: string;
} {
  if (zipBuffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Uploaded .zip file exceeds the 2 MB size limit.');
  }

  const entries = parseCentralDirectory(zipBuffer);
  const candidates = entries.filter((entry) => isCandidateChatFile(entry.name));

  if (candidates.length === 0) {
    throw new Error('No .txt chat export found inside the .zip archive.');
  }

  // Prefer WhatsApp's standard _chat.txt if present
  const selected =
    candidates.find((e) => {
      const base = e.name.replace(/\\/g, '/').split('/').pop() ?? '';
      return base.toLowerCase() === '_chat.txt';
    }) ?? candidates[0];

  if ((selected.flags & 0x01) !== 0) {
    throw new Error('Encrypted .zip archives are not supported.');
  }
  if (selected.uncompressedSize > MAX_EXTRACTED_TEXT_BYTES) {
    throw new Error('Extracted chat file exceeds the 2 MB size limit.');
  }

  const localOffset = selected.localHeaderOffset;
  if (
    localOffset + 30 > zipBuffer.length ||
    zipBuffer.readUInt32LE(localOffset) !== LOCAL_HEADER_SIGNATURE
  ) {
    throw new Error('Invalid .zip archive: corrupt local file header.');
  }

  const localNameLen = zipBuffer.readUInt16LE(localOffset + 26);
  const localExtraLen = zipBuffer.readUInt16LE(localOffset + 28);
  const dataStart = localOffset + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + selected.compressedSize;

  if (dataEnd > zipBuffer.length) {
    throw new Error('Invalid .zip archive: truncated file data.');
  }

  const rawData = zipBuffer.subarray(dataStart, dataEnd);
  let extracted: Buffer;

  if (selected.method === 0) {
    if (rawData.length > MAX_EXTRACTED_TEXT_BYTES) {
      throw new Error('Extracted chat file exceeds the 2 MB size limit.');
    }
    extracted = rawData;
  } else if (selected.method === 8) {
    try {
      extracted = inflateRawSync(rawData, {
        maxOutputLength: MAX_EXTRACTED_TEXT_BYTES,
      });
    } catch (err: any) {
      if (err?.code === 'ERR_BUFFER_TOO_LARGE') {
        throw new Error('Extracted chat file exceeds the 2 MB size limit.');
      }
      throw new Error('Failed to decompress chat file from .zip archive.');
    }
  } else {
    throw new Error(`Unsupported .zip compression method (${selected.method}).`);
  }

  const content = validateUtf8Text(extracted);
  const entryName = selected.name.replace(/\\/g, '/').split('/').pop() || 'chat.txt';

  return { content, entryName };
}
