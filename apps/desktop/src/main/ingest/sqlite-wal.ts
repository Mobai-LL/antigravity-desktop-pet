/**
 * Pure-Node SQLite WAL (Write-Ahead Log) frame replay helper.
 *
 * sql.js loads a SQLite database from an in-memory byte buffer and does NOT
 * read companion `-wal` files. Because Antigravity opens
 * `conversation_summaries.db` in WAL mode and may not checkpoint for hours,
 * reading only the main `.db` file returns stale `CASCADE_RUN_STATUS_RUNNING`
 * rows from previous turns or even previous days.
 *
 * This module implements the documented SQLite WAL binary format (header +
 * salt/checksum-verified committed frames) and overlays all committed pages
 * onto an in-memory copy of the main database buffer before passing it to
 * sql.js. Uncommitted or partially written frames are safely ignored.
 */

const WAL_MAGIC_LE = 0x377f0682;
const WAL_MAGIC_BE = 0x377f0683;
const WAL_HEADER_SIZE = 32;
const WAL_FRAME_HEADER_SIZE = 24;

function walChecksum(
  buf: Buffer,
  offset: number,
  length: number,
  s0: number,
  s1: number,
  bigEndian: boolean
): [number, number] {
  for (let i = offset; i < offset + length; i += 8) {
    const x0 = bigEndian ? buf.readUInt32BE(i) : buf.readUInt32LE(i);
    const x1 = bigEndian ? buf.readUInt32BE(i + 4) : buf.readUInt32LE(i + 4);
    s0 = (s0 + x0 + s1) >>> 0;
    s1 = (s1 + x1 + s0) >>> 0;
  }
  return [s0, s1];
}

export function applyWalToDbBuffer(dbBuf: Buffer, walBuf: Buffer | null | undefined): Buffer {
  if (!walBuf || walBuf.length < WAL_HEADER_SIZE) {
    return dbBuf;
  }

  const magic = walBuf.readUInt32BE(0);
  if (magic !== WAL_MAGIC_LE && magic !== WAL_MAGIC_BE) {
    return dbBuf;
  }
  const bigEndian = magic === WAL_MAGIC_BE;

  const pageSize = walBuf.readUInt32BE(8);
  if (pageSize < 512 || pageSize > 65536 || (pageSize & (pageSize - 1)) !== 0) {
    return dbBuf;
  }

  const salt1 = walBuf.readUInt32BE(16);
  const salt2 = walBuf.readUInt32BE(20);
  const hdrC1 = walBuf.readUInt32BE(24);
  const hdrC2 = walBuf.readUInt32BE(28);

  let [s0, s1] = walChecksum(walBuf, 0, 24, 0, 0, bigEndian);
  if (s0 !== hdrC1 || s1 !== hdrC2) {
    return dbBuf;
  }

  const frameSize = WAL_FRAME_HEADER_SIZE + pageSize;
  const committedPages = new Map<number, number>();
  let committedDbPages = Math.floor(dbBuf.length / pageSize);
  let pending: Array<[number, number]> = [];

  for (let off = WAL_HEADER_SIZE; off + frameSize <= walBuf.length; off += frameSize) {
    const pgno = walBuf.readUInt32BE(off);
    const dbPages = walBuf.readUInt32BE(off + 4);
    const frameSalt1 = walBuf.readUInt32BE(off + 8);
    const frameSalt2 = walBuf.readUInt32BE(off + 12);
    const frameC1 = walBuf.readUInt32BE(off + 16);
    const frameC2 = walBuf.readUInt32BE(off + 20);

    if (pgno === 0 || frameSalt1 !== salt1 || frameSalt2 !== salt2) {
      break;
    }

    [s0, s1] = walChecksum(walBuf, off, 8, s0, s1, bigEndian);
    [s0, s1] = walChecksum(walBuf, off + WAL_FRAME_HEADER_SIZE, pageSize, s0, s1, bigEndian);
    if (s0 !== frameC1 || s1 !== frameC2) {
      break;
    }

    pending.push([pgno, off + WAL_FRAME_HEADER_SIZE]);

    // A non-zero dbPages marks a transaction commit frame.
    if (dbPages > 0) {
      for (const [p, dataOff] of pending) {
        committedPages.set(p, dataOff);
      }
      committedDbPages = dbPages;
      pending = [];
    }
  }

  if (committedPages.size === 0 || committedDbPages <= 0) {
    return dbBuf;
  }

  const out = Buffer.alloc(committedDbPages * pageSize);
  dbBuf.copy(out, 0, 0, Math.min(dbBuf.length, out.length));

  for (const [pgno, dataOff] of committedPages.entries()) {
    if (pgno >= 1 && pgno <= committedDbPages) {
      walBuf.copy(out, (pgno - 1) * pageSize, dataOff, dataOff + pageSize);
    }
  }

  // Downgrade WAL format version bytes (18 & 19) to 1 in our in-memory copy
  // so sql.js opens the merged snapshot cleanly without expecting a WAL file.
  if (out.length >= 20) {
    out[18] = 1;
    out[19] = 1;
  }

  return out;
}
