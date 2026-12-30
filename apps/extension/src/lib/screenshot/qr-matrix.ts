/**
 * 零外部依赖纯 TypeScript QR 码矩阵生成器（ISO/IEC 18004）。
 *
 * 支持 Byte 模式（UTF-8）、Version 1–8、纠错等级 L / M，
 * 可完整覆盖任意 `https://x.com/<handle>/status/<id>` 及带查询参数的 URL（最长 192 字节）。
 */

import type { QrMatrix } from './types';

export type QrEcLevel = 'L' | 'M';

interface VersionSpec {
  version: number;
  totalCodewords: number;
  ecPerBlock: number;
  blocks: number;
  dataCodewords: number;
}

/**
 * ISO/IEC 18004 Table 9（Version 1–8, EC Level L / M）。
 * 组内若 `totalCodewords` 不能被 `blocks` 整除，前 `blocks - (total % blocks)` 块为短块，后 `total % blocks` 块为长块（多 1 字节数据）。
 */
const VERSION_SPECS: Record<QrEcLevel, readonly VersionSpec[]> = {
  L: [
    { version: 1, totalCodewords: 26, ecPerBlock: 7, blocks: 1, dataCodewords: 19 },
    { version: 2, totalCodewords: 44, ecPerBlock: 10, blocks: 1, dataCodewords: 34 },
    { version: 3, totalCodewords: 70, ecPerBlock: 15, blocks: 1, dataCodewords: 55 },
    { version: 4, totalCodewords: 100, ecPerBlock: 20, blocks: 1, dataCodewords: 80 },
    { version: 5, totalCodewords: 134, ecPerBlock: 26, blocks: 1, dataCodewords: 108 },
    { version: 6, totalCodewords: 172, ecPerBlock: 18, blocks: 2, dataCodewords: 136 },
    { version: 7, totalCodewords: 196, ecPerBlock: 20, blocks: 2, dataCodewords: 156 },
    { version: 8, totalCodewords: 242, ecPerBlock: 24, blocks: 2, dataCodewords: 194 },
  ],
  M: [
    { version: 1, totalCodewords: 26, ecPerBlock: 10, blocks: 1, dataCodewords: 16 },
    { version: 2, totalCodewords: 44, ecPerBlock: 16, blocks: 1, dataCodewords: 28 },
    { version: 3, totalCodewords: 70, ecPerBlock: 26, blocks: 1, dataCodewords: 44 },
    { version: 4, totalCodewords: 100, ecPerBlock: 18, blocks: 2, dataCodewords: 64 },
    { version: 5, totalCodewords: 134, ecPerBlock: 24, blocks: 2, dataCodewords: 86 },
    { version: 6, totalCodewords: 172, ecPerBlock: 16, blocks: 4, dataCodewords: 108 },
    { version: 7, totalCodewords: 196, ecPerBlock: 18, blocks: 4, dataCodewords: 124 },
    { version: 8, totalCodewords: 242, ecPerBlock: 22, blocks: 4, dataCodewords: 154 },
  ],
};

/** ISO/IEC 18004 Annex E：Version 1–8 对齐图案中心坐标。 */
const ALIGNMENT_CENTERS: readonly (readonly number[])[] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
];

/** Format Information 纠错等级两位标识（ISO/IEC 18004 Table 12）：L=01, M=00。 */
const EC_FORMAT_BITS: Record<QrEcLevel, number> = {
  L: 0b01,
  M: 0b00,
};

/** GF(256) 本原多项式 x^8 + x^4 + x^3 + x^2 + 1 (0x11d) 乘法。 */
function gfMul(x: number, y: number): number {
  let result = 0;
  let a = x;
  let b = y;
  for (let i = 0; i < 8; i++) {
    if ((b & 1) !== 0) {
      result ^= a;
    }
    const carry = a & 0x80;
    a = (a << 1) & 0xff;
    if (carry !== 0) {
      a ^= 0x1d;
    }
    b >>>= 1;
  }
  return result;
}

/** 构造度数为 `degree` 的 Reed-Solomon 生成多项式系数（不含首项 1）。 */
function computeRsDivisor(degree: number): Uint8Array {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      const cur = result[j] ?? 0;
      const next = j + 1 < degree ? (result[j + 1] ?? 0) : 0;
      result[j] = gfMul(cur, root) ^ next;
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function computeRsRemainder(data: Uint8Array, divisor: Uint8Array): Uint8Array {
  const degree = divisor.length;
  const result = new Uint8Array(degree);
  for (const byte of data) {
    const factor = byte ^ (result[0] ?? 0);
    for (let i = 0; i < degree - 1; i++) {
      result[i] = result[i + 1] ?? 0;
    }
    result[degree - 1] = 0;
    for (let i = 0; i < degree; i++) {
      result[i] = (result[i] ?? 0) ^ gfMul(divisor[i] ?? 0, factor);
    }
  }
  return result;
}

function encodeByteModeData(bytes: Uint8Array, dataCodewords: number): Uint8Array {
  const capacityBits = dataCodewords * 8;
  const bits: number[] = [];

  const pushBits = (value: number, bitCount: number): void => {
    for (let i = bitCount - 1; i >= 0; i--) {
      bits.push((value >>> i) & 1);
    }
  };

  // Byte mode indicator (0100) + 8-bit char count (Versions 1–9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const byte of bytes) {
    pushBits(byte, 8);
  }

  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, capacityBits - bits.length);
  pushBits(0, terminatorLen);

  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords = new Uint8Array(dataCodewords);
  const byteCount = bits.length / 8;
  for (let i = 0; i < byteCount; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      byte = (byte << 1) | (bits[i * 8 + b] ?? 0);
    }
    codewords[i] = byte;
  }

  // Alternate pad codewords 0xEC / 0x11
  let padToggle = true;
  for (let i = byteCount; i < dataCodewords; i++) {
    codewords[i] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }
  return codewords;
}

function addEccAndInterleave(dataCodewords: Uint8Array, spec: VersionSpec): Uint8Array {
  const { totalCodewords, ecPerBlock, blocks } = spec;
  const numLongBlocks = totalCodewords % blocks;
  const numShortBlocks = blocks - numLongBlocks;
  const shortBlockTotal = Math.floor(totalCodewords / blocks);
  const shortDataLen = shortBlockTotal - ecPerBlock;
  const divisor = computeRsDivisor(ecPerBlock);

  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < blocks; i++) {
    const dataLen = shortDataLen + (i < numShortBlocks ? 0 : 1);
    const blockData = dataCodewords.subarray(offset, offset + dataLen);
    offset += dataLen;
    dataBlocks.push(blockData);
    ecBlocks.push(computeRsRemainder(blockData, divisor));
  }

  const result = new Uint8Array(totalCodewords);
  let out = 0;
  const maxDataLen = shortDataLen + (numLongBlocks > 0 ? 1 : 0);
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        result[out++] = block[i] ?? 0;
      }
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      result[out++] = ec[i] ?? 0;
    }
  }
  return result;
}

function computeFormatBits(ecLevel: QrEcLevel, mask: number): number {
  const data = (EC_FORMAT_BITS[ecLevel] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) {
    rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  }
  return (version << 12) | rem;
}

function shouldMask(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function computePenalty(modules: Uint8Array, size: number): number {
  let penalty = 0;

  // Rule 1: adjacent modules in row/column with same color
  for (let y = 0; y < size; y++) {
    let runColor = modules[y * size] ?? 0;
    let runLen = 1;
    for (let x = 1; x < size; x++) {
      const color = modules[y * size + x] ?? 0;
      if (color === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = color;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  for (let x = 0; x < size; x++) {
    let runColor = modules[x] ?? 0;
    let runLen = 1;
    for (let y = 1; y < size; y++) {
      const color = modules[y * size + x] ?? 0;
      if (color === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = color;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = modules[y * size + x] ?? 0;
      if (
        c === (modules[y * size + x + 1] ?? 0) &&
        c === (modules[(y + 1) * size + x] ?? 0) &&
        c === (modules[(y + 1) * size + x + 1] ?? 0)
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns flanked by 4 light modules
  const hasFinderPattern = (get: (i: number) => number): number => {
    let hits = 0;
    for (let i = 0; i <= size - 11; i++) {
      const p1 =
        get(i) === 1 &&
        get(i + 1) === 0 &&
        get(i + 2) === 1 &&
        get(i + 3) === 1 &&
        get(i + 4) === 1 &&
        get(i + 5) === 0 &&
        get(i + 6) === 1 &&
        get(i + 7) === 0 &&
        get(i + 8) === 0 &&
        get(i + 9) === 0 &&
        get(i + 10) === 0;
      const p2 =
        get(i) === 0 &&
        get(i + 1) === 0 &&
        get(i + 2) === 0 &&
        get(i + 3) === 0 &&
        get(i + 4) === 1 &&
        get(i + 5) === 0 &&
        get(i + 6) === 1 &&
        get(i + 7) === 1 &&
        get(i + 8) === 1 &&
        get(i + 9) === 0 &&
        get(i + 10) === 1;
      if (p1 || p2) hits++;
    }
    return hits * 40;
  };

  for (let y = 0; y < size; y++) {
    penalty += hasFinderPattern((x) => modules[y * size + x] ?? 0);
  }
  for (let x = 0; x < size; x++) {
    penalty += hasFinderPattern((y) => modules[y * size + x] ?? 0);
  }

  // Rule 4: balance of dark vs light modules
  let dark = 0;
  for (const m of modules) {
    dark += m;
  }
  const total = size * size;
  const deviation = Math.floor(Math.abs(dark * 20 - total * 10) / total);
  penalty += deviation * 10;

  return penalty;
}

function drawFormatBits(
  modules: Uint8Array,
  isFunction: Uint8Array,
  size: number,
  ecLevel: QrEcLevel,
  mask: number,
): void {
  const bits = computeFormatBits(ecLevel, mask);
  const setFn = (x: number, y: number, dark: boolean): void => {
    const idx = y * size + x;
    modules[idx] = dark ? 1 : 0;
    isFunction[idx] = 1;
  };

  for (let i = 0; i <= 5; i++) {
    setFn(8, i, ((bits >>> i) & 1) !== 0);
  }
  setFn(8, 7, ((bits >>> 6) & 1) !== 0);
  setFn(8, 8, ((bits >>> 7) & 1) !== 0);
  setFn(7, 8, ((bits >>> 8) & 1) !== 0);
  for (let i = 9; i < 15; i++) {
    setFn(14 - i, 8, ((bits >>> i) & 1) !== 0);
  }

  for (let i = 0; i < 8; i++) {
    setFn(size - 1 - i, 8, ((bits >>> i) & 1) !== 0);
  }
  for (let i = 8; i < 15; i++) {
    setFn(8, size - 15 + i, ((bits >>> i) & 1) !== 0);
  }
  // Always-dark module at (8, 4*version + 9) === (8, size - 8)
  setFn(8, size - 8, true);
}

function drawFunctionPatterns(
  modules: Uint8Array,
  isFunction: Uint8Array,
  version: number,
  size: number,
  ecLevel: QrEcLevel,
): void {
  const setFn = (x: number, y: number, dark: boolean): void => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const idx = y * size + x;
    modules[idx] = dark ? 1 : 0;
    isFunction[idx] = 1;
  };

  // Timing patterns
  for (let i = 0; i < size; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // Three 7x7 finder patterns + 1-module white separators
  const drawFinder = (cx: number, cy: number): void => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFn(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);

  // Alignment patterns (Version 2–8)
  const centers = ALIGNMENT_CENTERS[version] ?? [];
  const lastIdx = centers.length - 1;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === lastIdx) || (i === lastIdx && j === 0)) {
        continue;
      }
      const cx = centers[i] ?? 0;
      const cy = centers[j] ?? 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          setFn(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }

  // Reserve format info (placeholder mask 0, overwritten after mask selection)
  drawFormatBits(modules, isFunction, size, ecLevel, 0);

  // Version information (Version 7–8)
  if (version >= 7) {
    const bits = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(a, b, dark);
      setFn(b, a, dark);
    }
  }
}

function drawCodewords(
  modules: Uint8Array,
  isFunction: Uint8Array,
  size: number,
  codewords: Uint8Array,
): void {
  let bitIndex = 0;
  const totalBits = codewords.length * 8;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const y = upward ? size - 1 - step : step;
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const idx = y * size + x;
        if (isFunction[idx] !== 0) continue;
        let dark = 0;
        if (bitIndex < totalBits) {
          const byte = codewords[bitIndex >>> 3] ?? 0;
          dark = (byte >>> (7 - (bitIndex & 7))) & 1;
          bitIndex++;
        }
        modules[idx] = dark;
      }
    }
  }
}

function applyMask(modules: Uint8Array, isFunction: Uint8Array, size: number, mask: number): void {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (isFunction[idx] === 0 && shouldMask(mask, y, x)) {
        modules[idx] = (modules[idx] ?? 0) ^ 1;
      }
    }
  }
}

function selectVersionSpec(byteLength: number, ecLevel: QrEcLevel): VersionSpec {
  // Byte mode overhead in Versions 1–9: 4 (mode) + 8 (length) = 12 bits -> ceil((12 + 8*n)/8) = n + 2 bytes
  const requiredDataBytes = byteLength + 2;
  const candidates = VERSION_SPECS[ecLevel];
  for (const spec of candidates) {
    if (spec.dataCodewords >= requiredDataBytes) {
      return spec;
    }
  }
  const maxBytes = (candidates[candidates.length - 1]?.dataCodewords ?? 0) - 2;
  throw new RangeError(
    `QR payload too long (${byteLength} bytes); Version 1–8 EC ${ecLevel} supports at most ${maxBytes} bytes`,
  );
}

/**
 * 将 UTF-8 字符串编码为标准 QR 码模块矩阵（Version 1–8，EC Level L / M）。
 */
export function generateQrMatrix(text: string, ecLevel: QrEcLevel = 'M'): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const spec = selectVersionSpec(bytes.length, ecLevel);
  const size = spec.version * 4 + 17;

  const dataCodewords = encodeByteModeData(bytes, spec.dataCodewords);
  const allCodewords = addEccAndInterleave(dataCodewords, spec);

  const modules = new Uint8Array(size * size);
  const isFunction = new Uint8Array(size * size);
  drawFunctionPatterns(modules, isFunction, spec.version, size, ecLevel);
  drawCodewords(modules, isFunction, size, allCodewords);

  // Evaluate all 8 mask patterns and select the lowest-penalty one
  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask++) {
    applyMask(modules, isFunction, size, mask);
    drawFormatBits(modules, isFunction, size, ecLevel, mask);
    const penalty = computePenalty(modules, size);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
    }
    applyMask(modules, isFunction, size, mask);
  }

  applyMask(modules, isFunction, size, bestMask);
  drawFormatBits(modules, isFunction, size, ecLevel, bestMask);

  return { size, modules };
}
