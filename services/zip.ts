// A small ZIP writer and reader for the brewery backup with photos. Files are stored without
// compression (photos are WebP/JPEG already); reading also accepts deflated entries, so a backup
// that was unpacked and zipped again by the operating system still restores.

export interface ZipEntry { name: string; data: Blob }

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

/** DOS date and time of a Date, as ZIP stores them */
const dosDateTime = (d: Date): { date: number; time: number } => ({
  time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
  date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
});

/** Makes a ZIP file (stored, UTF-8 names) from the entries, in the order given. */
export const makeZip = async (entries: ZipEntry[], now: Date = new Date()): Promise<Blob> => {
  const encoder = new TextEncoder();
  const { date, time } = dosDateTime(now);
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const bytes = new Uint8Array(await entry.data.arrayBuffer());
    const crc = crc32(bytes);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, bytes.length, true);
    lv.setUint32(22, bytes.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    parts.push(local, bytes);

    const head = new Uint8Array(46 + name.length);
    const cv = new DataView(head.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, bytes.length, true);
    cv.setUint32(24, bytes.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    head.set(name, 46);
    central.push(head);
    offset += local.length + bytes.length;
  }
  const centralSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
};

/** Limits for a ZIP someone gives us: number of files and total unpacked size */
export const ZIP_MAX_ENTRIES = 2000;
export const ZIP_MAX_BYTES = 400 * 1024 * 1024;

export class ZipError extends Error {}

const inflate = async (data: Blob, size: number): Promise<Blob> => {
  // Stops as soon as the entry unpacks to more than it says (a "ZIP bomb")
  const reader = data.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (got > size) {
      await reader.cancel();
      throw new ZipError('ZIP entry has the wrong size');
    }
    chunks.push(value);
  }
  if (got !== size) throw new ZipError('ZIP entry has the wrong size');
  return new Blob(chunks as BlobPart[]);
};

/** True when the file starts like a ZIP */
export const looksLikeZip = async (file: Blob): Promise<boolean> => {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
};

/**
 * Reads the files of a ZIP (stored or deflated). Folders are left out. Throws ZipError when the
 * file is not a ZIP, is too large, or uses something this reader does not support (ZIP64, encryption).
 */
export const readZip = async (file: Blob): Promise<Map<string, Blob>> => {
  const tailSize = Math.min(file.size, 22 + 0xffff);
  const tail = new Uint8Array(await file.slice(file.size - tailSize).arrayBuffer());
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) { eocd = i; break; }
  }
  if (eocd < 0) throw new ZipError('Not a ZIP file');
  const ev = new DataView(tail.buffer, tail.byteOffset + eocd, 22);
  const count = ev.getUint16(10, true);
  const cdSize = ev.getUint32(12, true);
  const cdOffset = ev.getUint32(16, true);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new ZipError('ZIP64 is not supported');
  if (count > ZIP_MAX_ENTRIES) throw new ZipError('Too many files in the ZIP');
  if (cdOffset + cdSize > file.size) throw new ZipError('Damaged ZIP file');
  const cd = new Uint8Array(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const cv = new DataView(cd.buffer);
  const decoder = new TextDecoder();
  const out = new Map<string, Blob>();
  let total = 0;
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.length || cv.getUint32(p, true) !== 0x02014b50) throw new ZipError('Damaged ZIP file');
    const flags = cv.getUint16(p + 8, true);
    const method = cv.getUint16(p + 10, true);
    const compressed = cv.getUint32(p + 20, true);
    const size = cv.getUint32(p + 24, true);
    const nameLength = cv.getUint16(p + 28, true);
    const extraLength = cv.getUint16(p + 30, true);
    const commentLength = cv.getUint16(p + 32, true);
    const localOffset = cv.getUint32(p + 42, true);
    const name = decoder.decode(cd.subarray(p + 46, p + 46 + nameLength));
    p += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/')) continue;
    if (flags & 0x1) throw new ZipError('Encrypted ZIP files are not supported');
    if (method !== 0 && method !== 8) throw new ZipError('Unsupported ZIP compression');
    total += size;
    if (total > ZIP_MAX_BYTES) throw new ZipError('The ZIP is too large');
    const lh = new DataView(await file.slice(localOffset, localOffset + 30).arrayBuffer());
    if (lh.byteLength < 30 || lh.getUint32(0, true) !== 0x04034b50) throw new ZipError('Damaged ZIP file');
    const start = localOffset + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    if (start + compressed > file.size) throw new ZipError('Damaged ZIP file');
    const data = file.slice(start, start + compressed);
    out.set(name, method === 0 ? data : await inflate(data, size));
  }
  return out;
};
