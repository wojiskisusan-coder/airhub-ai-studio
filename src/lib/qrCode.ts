// Lightweight deterministic matrix QR generator for AirHub profile share URLs/handles
// Generates a clean scannable Version 3 / 4 Byte-mode QR code matrix using standard Reed-Solomon ECC.

const EXP_TABLE = new Uint8Array(512);
const LOG_TABLE = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP_TABLE[i] = x;
    EXP_TABLE[i + 255] = x;
    LOG_TABLE[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP_TABLE[LOG_TABLE[a] + LOG_TABLE[b]];
}

function buildGeneratorPoly(ecCount: number): number[] {
  let poly = [1];
  for (let i = 0; i < ecCount; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const root = EXP_TABLE[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function computeEcBytes(data: number[], ecCount: number): number[] {
  const gen = buildGeneratorPoly(ecCount);
  const res = new Array<number>(data.length + ecCount).fill(0);
  for (let i = 0; i < data.length; i += 1) res[i] = data[i];
  for (let i = 0; i < data.length; i += 1) {
    const factor = res[i];
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j += 1) {
      res[i + j] ^= gfMul(gen[j], factor);
    }
  }
  return res.slice(data.length);
}

interface QrVersionSpec {
  version: number;
  size: number;
  totalDataBytes: number;
  ecBytesPerBlock: number;
  alignmentCenters: number[];
}

// Level M specifications (single block for versions 1-5: 1..84 byte payloads)
const VERSION_SPECS: QrVersionSpec[] = [
  { version: 1, size: 21, totalDataBytes: 16, ecBytesPerBlock: 10, alignmentCenters: [] },
  { version: 2, size: 25, totalDataBytes: 28, ecBytesPerBlock: 16, alignmentCenters: [6, 18] },
  { version: 3, size: 29, totalDataBytes: 44, ecBytesPerBlock: 26, alignmentCenters: [6, 22] },
  { version: 4, size: 33, totalDataBytes: 64, ecBytesPerBlock: 36, alignmentCenters: [6, 26] },
  { version: 5, size: 37, totalDataBytes: 86, ecBytesPerBlock: 48, alignmentCenters: [6, 30] },
];

export function generateQrMatrix(text: string): boolean[][] {
  const utf8 = new TextEncoder().encode(text.slice(0, 82));
  const spec =
    VERSION_SPECS.find((s) => utf8.length + 2 <= s.totalDataBytes) ||
    VERSION_SPECS[VERSION_SPECS.length - 1];

  const maxBytes = spec.totalDataBytes;
  const payload = utf8.slice(0, maxBytes - 2);

  // Bit buffer: Mode 0100 (Byte), length (8 bits for V1-V9), data, terminator, pad bytes
  const bits: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (const b of payload) pushBits(b, 8);
  const targetBits = maxBytes * 8;
  for (let i = 0; i < 4 && bits.length < targetBits; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    dataBytes.push(b);
  }
  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (dataBytes.length < maxBytes) {
    dataBytes.push(pads[padIdx % 2]);
    padIdx += 1;
  }

  // Note: Version 3/4/5 M actually split into 1 or 2 blocks in ISO-18004,
  // wait: V1-M = 1 block (16+10), V2-M = 1 block (28+16), V3-M = 1 block (44+26), V4-M = 2 blocks (32+18 each), V5-M = 2 blocks (43+24 each)
  let codewords: number[] = [];
  if (spec.version <= 3) {
    const ec = computeEcBytes(dataBytes, spec.ecBytesPerBlock);
    codewords = [...dataBytes, ...ec];
  } else {
    const half = dataBytes.length / 2;
    const b1 = dataBytes.slice(0, half);
    const b2 = dataBytes.slice(half);
    const ecCount = spec.ecBytesPerBlock / 2;
    const ec1 = computeEcBytes(b1, ecCount);
    const ec2 = computeEcBytes(b2, ecCount);
    for (let i = 0; i < half; i += 1) {
      codewords.push(b1[i], b2[i]);
    }
    for (let i = 0; i < ecCount; i += 1) {
      codewords.push(ec1[i], ec2[i]);
    }
  }

  const size = spec.size;
  const grid: (boolean | null)[][] = Array.from({ length: size }, () =>
    new Array<boolean | null>(size).fill(null)
  );
  const reserved: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false)
  );

  const setModule = (r: number, c: number, val: boolean, lock = true) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    grid[r][c] = val;
    if (lock) reserved[r][c] = true;
  };

  const placeFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        const isDark = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (inBorder || inCore);
        setModule(rr, cc, isDark, true);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Alignment patterns
  const centers = spec.alignmentCenters;
  for (const r0 of centers) {
    for (const c0 of centers) {
      if (reserved[r0]?.[c0]) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const isDark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setModule(r0 + dr, c0 + dc, isDark, true);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    if (!reserved[6][i]) setModule(6, i, i % 2 === 0, true);
    if (!reserved[i][6]) setModule(i, 6, i % 2 === 0, true);
  }

  // Dark module & reserve format info areas
  setModule(size - 8, 8, true, true);
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = size - 8; i < size; i += 1) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }

  // Place data bits in zig-zag columns
  const allBits: number[] = [];
  for (const byte of codewords) {
    for (let i = 7; i >= 0; i -= 1) allBits.push((byte >> i) & 1);
  }

  let bitIdx = 0;
  let dirUp = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col -= 1;
    for (let i = 0; i < size; i += 1) {
      const row = dirUp ? size - 1 - i : i;
      for (const dc of [0, -1]) {
        const c = col + dc;
        if (c >= 0 && !reserved[row][c]) {
          const bit = bitIdx < allBits.length ? allBits[bitIdx] : 0;
          bitIdx += 1;
          // Apply Mask 0: (row + col) % 2 === 0
          const masked = bit ^ ((row + c) % 2 === 0 ? 1 : 0);
          grid[row][c] = masked === 1;
        }
      }
    }
    dirUp = !dirUp;
  }

  // Format information for ECC Level M (00) + Mask 0 (000) -> 5-bit data 00000
  // Precomputed 15-bit BCH + XOR mask 0x5412 for M + Mask 0 = 0b101010000010010 (0x5412)
  const formatBits = 0x5412;
  for (let i = 0; i < 15; i += 1) {
    const bit = ((formatBits >> i) & 1) === 1;
    if (i < 6) setModule(i, 8, bit, true);
    else if (i < 8) setModule(i + 1, 8, bit, true);
    else setModule(size - 15 + i, 8, bit, true);

    if (i < 8) setModule(8, size - 1 - i, bit, true);
    else if (i < 9) setModule(8, 7, bit, true);
    else setModule(8, 14 - i, bit, true);
  }

  return grid.map((row) => row.map((cell) => Boolean(cell)));
}
