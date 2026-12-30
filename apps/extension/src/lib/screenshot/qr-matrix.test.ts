import { describe, expect, it } from 'vitest';
import { generateQrMatrix } from './qr-matrix';

function getModule(matrix: { size: number; modules: Uint8Array }, x: number, y: number): number {
  return matrix.modules[y * matrix.size + x] ?? -1;
}

function assertFinderPattern(
  matrix: { size: number; modules: Uint8Array },
  topLeftX: number,
  topLeftY: number,
): void {
  for (let dy = 0; dy < 7; dy++) {
    for (let dx = 0; dx < 7; dx++) {
      const dist = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      const expected = dist === 2 ? 0 : 1;
      expect(getModule(matrix, topLeftX + dx, topLeftY + dy)).toBe(expected);
    }
  }
}

describe('qr-matrix 纯 TS QR 码生成器', () => {
  it('Version 1 输出 21×21 矩阵且包含完整定位图案、分隔符、时序线与固定暗块', () => {
    // 14 字节刚好落在 Version 1-M 容量（14 字节）上限内
    const qr = generateQrMatrix('https://x.com/', 'M');
    expect(qr.size).toBe(21);
    expect(qr.modules.length).toBe(21 * 21);
    expect(generateQrMatrix('https://x.com/a', 'L').size).toBe(21);
    expect(generateQrMatrix('https://x.com/a', 'M').size).toBe(25);

    // 所有模块严格为 0 或 1
    for (const m of qr.modules) {
      expect(m === 0 || m === 1).toBe(true);
    }

    // 三个 7×7 定位图案
    assertFinderPattern(qr, 0, 0);
    assertFinderPattern(qr, qr.size - 7, 0);
    assertFinderPattern(qr, 0, qr.size - 7);

    // 定位图案白色分隔符（左上角右侧 x=7, y=0..7）
    for (let y = 0; y <= 7; y++) {
      expect(getModule(qr, 7, y)).toBe(0);
    }
    for (let x = 0; x <= 7; x++) {
      expect(getModule(qr, x, 7)).toBe(0);
    }

    // 时序图案（第 6 行与第 6 列交替 1/0）
    for (let i = 8; i < qr.size - 8; i++) {
      expect(getModule(qr, i, 6)).toBe(i % 2 === 0 ? 1 : 0);
      expect(getModule(qr, 6, i)).toBe(i % 2 === 0 ? 1 : 0);
    }

    // 固定暗模块 (8, size - 8)
    expect(getModule(qr, 8, qr.size - 8)).toBe(1);
  });

  it('两份格式信息位在矩阵中完全一致', () => {
    const qr = generateQrMatrix('https://x.com/feedsieve/status/1888888888888888888', 'M');
    const copy1: number[] = [];
    for (let i = 0; i <= 5; i++) copy1.push(getModule(qr, 8, i));
    copy1.push(getModule(qr, 8, 7));
    copy1.push(getModule(qr, 8, 8));
    copy1.push(getModule(qr, 7, 8));
    for (let i = 9; i < 15; i++) copy1.push(getModule(qr, 14 - i, 8));

    const copy2: number[] = [];
    for (let i = 0; i < 8; i++) copy2.push(getModule(qr, qr.size - 1 - i, 8));
    for (let i = 8; i < 15; i++) copy2.push(getModule(qr, 8, qr.size - 15 + i));

    expect(copy1).toEqual(copy2);
  });

  it('稳定编码常见与超长 X 推文链接，尺寸覆盖 Version 1–8', () => {
    const urls = [
      'https://x.com/a/status/1',
      'https://x.com/elonmusk/status/1873456789012345678',
      'https://x.com/realchendahuang/status/1901234567890123456',
      'https://x.com/very_long_username_15/status/1999999999999999999?s=20&t=abcdefghijklmnop',
      `https://x.com/handle/status/${'9'.repeat(110)}`,
    ];

    for (const url of urls) {
      const qrM = generateQrMatrix(url, 'M');
      const qrL = generateQrMatrix(url, 'L');
      expect((qrM.size - 17) % 4).toBe(0);
      expect(qrM.size).toBeGreaterThanOrEqual(21);
      expect(qrM.size).toBeLessThanOrEqual(49);
      expect(qrL.size).toBeLessThanOrEqual(qrM.size);
      assertFinderPattern(qrM, 0, 0);
      assertFinderPattern(qrM, qrM.size - 7, 0);
      assertFinderPattern(qrM, 0, qrM.size - 7);
    }
  });

  it('Version 7 与 Version 8 写入标准 18-bit BCH 版本信息块', () => {
    // Version 7-M 容量 122 字节（6-M 上限 106 字节）
    const qrV7 = generateQrMatrix('a'.repeat(115), 'M');
    expect(qrV7.size).toBe(45);
    let v7Bits = 0;
    for (let i = 0; i < 18; i++) {
      const a = qrV7.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      expect(getModule(qrV7, a, b)).toBe(getModule(qrV7, b, a));
      v7Bits |= getModule(qrV7, a, b) << i;
    }
    expect(v7Bits).toBe(0x07c94);

    // Version 8-M 容量 152 字节（7-M 上限 122 字节）
    const qrV8 = generateQrMatrix('b'.repeat(140), 'M');
    expect(qrV8.size).toBe(49);
    let v8Bits = 0;
    for (let i = 0; i < 18; i++) {
      const a = qrV8.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      expect(getModule(qrV8, a, b)).toBe(getModule(qrV8, b, a));
      v8Bits |= getModule(qrV8, a, b) << i;
    }
    expect(v8Bits).toBe(0x085bc);
  });

  it('超出 Version 8 容量上限时抛出 RangeError', () => {
    expect(() => generateQrMatrix('x'.repeat(153), 'M')).toThrow(RangeError);
    expect(() => generateQrMatrix('x'.repeat(193), 'L')).toThrow(RangeError);
    // 刚好满载 192 字节（L 级）与 152 字节（M 级）应成功
    expect(generateQrMatrix('x'.repeat(152), 'M').size).toBe(49);
    expect(generateQrMatrix('x'.repeat(192), 'L').size).toBe(49);
  });
});
