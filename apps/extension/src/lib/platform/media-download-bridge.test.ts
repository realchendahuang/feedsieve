import { describe, expect, it, vi } from 'vitest';
import {
  buildMediaFilename,
  handleMediaDownloadMessage,
  MEDIA_DOWNLOAD_MESSAGE,
  sanitizeDownloadFilename,
  sanitizeMediaDownloadUrl,
} from './media-download-bridge';

describe('media-download-bridge', () => {
  it('仅放行无凭证 HTTPS pbs.twimg.com / video.twimg.com 直链', () => {
    expect(
      sanitizeMediaDownloadUrl('https://pbs.twimg.com/media/AbcDef?format=jpg&name=orig'),
    ).toBe('https://pbs.twimg.com/media/AbcDef?format=jpg&name=orig');
    expect(
      sanitizeMediaDownloadUrl(
        'https://video.twimg.com/ext_tw_video/123/pu/vid/avc1/1280x720/clip.mp4',
      ),
    ).toBe('https://video.twimg.com/ext_tw_video/123/pu/vid/avc1/1280x720/clip.mp4');

    for (const bad of [
      '',
      'http://pbs.twimg.com/media/a.jpg',
      'https://evil.example/a.jpg',
      'https://user:pass@pbs.twimg.com/media/a.jpg',
      'javascript:alert(1)',
      'https://pbs.twimg.com.evil.example/media/a.jpg',
    ]) {
      expect(sanitizeMediaDownloadUrl(bad)).toBeNull();
    }
  });

  it('强制将文件名收纳到 FeedSieve/ 并防路径穿越', () => {
    expect(sanitizeDownloadFilename('../../etc/passwd.jpg')).toBe('FeedSieve/passwd.jpg');
    expect(sanitizeDownloadFilename('FeedSieve/alice_20261220_12345.mp4')).toBe(
      'FeedSieve/alice_20261220_12345.mp4',
    );
    expect(sanitizeDownloadFilename('bad.exe')).toBeNull();
    expect(sanitizeDownloadFilename('noext')).toBeNull();
    expect(sanitizeDownloadFilename('CON.jpg')).toBe('FeedSieve/_CON.jpg');
    expect(sanitizeDownloadFilename('prn.mp4')).toBe('FeedSieve/_prn.mp4');
    expect(sanitizeDownloadFilename('AUX.png')).toBe('FeedSieve/_AUX.png');
    expect(sanitizeDownloadFilename('NUL.webp')).toBe('FeedSieve/_NUL.webp');
    expect(sanitizeDownloadFilename('COM1.jpg')).toBe('FeedSieve/_COM1.jpg');
    expect(sanitizeDownloadFilename('LPT9.mp4')).toBe('FeedSieve/_LPT9.mp4');
    expect(sanitizeDownloadFilename('foo..bar.jpg')).toBe('FeedSieve/foo_bar.jpg');
    expect(sanitizeDownloadFilename('trailing.jpg   . ')).toBe('FeedSieve/trailing.jpg');
    expect(sanitizeDownloadFilename('bad\u0000name.jpg')).toBeNull();
    expect(sanitizeDownloadFilename('bad\nname.jpg')).toBeNull();
    const longRes = sanitizeDownloadFilename(`${'a'.repeat(140)}.jpg`);
    expect(longRes).toBe(`FeedSieve/${'a'.repeat(96)}.jpg`);
    expect(sanitizeMediaDownloadUrl('https://pbs.twimg.com/media/a.jpg\u0007')).toBeNull();
    expect(
      buildMediaFilename({
        handle: '@Alice_Dev',
        postId: '1888123456',
        createdAt: Date.UTC(2026, 11, 20),
        index: 1,
        total: 4,
        ext: 'mp4',
      }),
    ).toBe('FeedSieve/alice_dev_20261220_1888123456_2.mp4');
  });

  it('同步忽略无关消息，命中时调用 browser.downloads.download', async () => {
    const download = vi.fn(async () => 42);
    expect(handleMediaDownloadMessage({ type: 'other' }, undefined, { download })).toBeUndefined();
    expect(download).not.toHaveBeenCalled();

    const okRes = await handleMediaDownloadMessage(
      {
        type: MEDIA_DOWNLOAD_MESSAGE,
        url: 'https://video.twimg.com/ext_tw_video/1/vid.mp4',
        filename: 'FeedSieve/alice_20261220_1.mp4',
      },
      undefined,
      { download },
    );
    expect(okRes).toEqual({ ok: true, id: 42 });
    expect(download).toHaveBeenCalledWith({
      url: 'https://video.twimg.com/ext_tw_video/1/vid.mp4',
      filename: 'FeedSieve/alice_20261220_1.mp4',
      conflictAction: 'uniquify',
      saveAs: false,
    });

    const badRes = await handleMediaDownloadMessage(
      {
        type: MEDIA_DOWNLOAD_MESSAGE,
        url: 'https://evil.example/vid.mp4',
        filename: 'FeedSieve/alice.mp4',
      },
      undefined,
      { download },
    );
    expect(badRes).toEqual({ ok: false, error: 'invalid-url' });
  });
});
