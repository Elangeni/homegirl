/**
 * A minimal zip writer (stored, no compression), so export needs no dependency.
 * Images are already compressed and CSV/JSON exports are small, so storing is fine.
 * Entries are written whole, one after another, which lets a response stream them.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** DOS date and time fields for a zip header. */
function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getUTCFullYear());
  return {
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | Math.floor(date.getUTCSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
  };
}

const MAX_ZIP32 = 0xffffffff;

export class ZipWriter {
  #entries: { name: Uint8Array; crc: number; size: number; offset: number; time: number; date: number }[] = [];
  #offset = 0;
  #names = new Set<string>();
  #stamp: { time: number; date: number };

  constructor(now: Date = new Date()) {
    this.#stamp = dosDateTime(now);
  }

  /** Returns the bytes for one entry (local header + data). Names must be unique. */
  add(name: string, data: Uint8Array): Uint8Array {
    if (this.#entries.length >= 0xffff) throw new Error("Too many files for one zip.");
    if (this.#names.has(name)) throw new Error(`Duplicate zip entry: ${name}`);
    this.#names.add(name);
    const nameBytes = new TextEncoder().encode(name);
    const crc = crc32(data);
    if (this.#offset + 30 + nameBytes.length + data.length > MAX_ZIP32) throw new Error("Export is larger than 4 GB.");
    const header = new Uint8Array(30 + nameBytes.length);
    const v = new DataView(header.buffer);
    v.setUint32(0, 0x04034b50, true);
    v.setUint16(4, 20, true); // version needed
    v.setUint16(6, 0x0800, true); // UTF-8 names
    v.setUint16(8, 0, true); // stored
    v.setUint16(10, this.#stamp.time, true);
    v.setUint16(12, this.#stamp.date, true);
    v.setUint32(14, crc, true);
    v.setUint32(18, data.length, true);
    v.setUint32(22, data.length, true);
    v.setUint16(26, nameBytes.length, true);
    v.setUint16(28, 0, true);
    header.set(nameBytes, 30);
    this.#entries.push({ name: nameBytes, crc, size: data.length, offset: this.#offset, ...this.#stamp });
    this.#offset += header.length + data.length;
    const out = new Uint8Array(header.length + data.length);
    out.set(header);
    out.set(data, header.length);
    return out;
  }

  /** Returns the central directory and end record. Call once, after the last entry. */
  finish(): Uint8Array {
    const parts: Uint8Array[] = [];
    let size = 0;
    for (const e of this.#entries) {
      const h = new Uint8Array(46 + e.name.length);
      const v = new DataView(h.buffer);
      v.setUint32(0, 0x02014b50, true);
      v.setUint16(4, 20, true);
      v.setUint16(6, 20, true);
      v.setUint16(8, 0x0800, true);
      v.setUint16(10, 0, true);
      v.setUint16(12, e.time, true);
      v.setUint16(14, e.date, true);
      v.setUint32(16, e.crc, true);
      v.setUint32(20, e.size, true);
      v.setUint32(24, e.size, true);
      v.setUint16(28, e.name.length, true);
      v.setUint32(42, e.offset, true);
      h.set(e.name, 46);
      parts.push(h);
      size += h.length;
    }
    const end = new Uint8Array(22);
    const v = new DataView(end.buffer);
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, this.#entries.length, true);
    v.setUint16(10, this.#entries.length, true);
    v.setUint32(12, size, true);
    v.setUint32(16, this.#offset, true);
    parts.push(end);
    const out = new Uint8Array(size + 22);
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
}

/** Builds a whole zip in memory. */
export function zipFiles(files: { name: string; data: Uint8Array }[], now?: Date): Uint8Array<ArrayBuffer> {
  const zip = new ZipWriter(now);
  const parts = files.map((f) => zip.add(f.name, f.data));
  parts.push(zip.finish());
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
