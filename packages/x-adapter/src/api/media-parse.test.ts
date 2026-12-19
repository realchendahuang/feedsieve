import { describe, expect, it } from 'vitest';
import { parseMediaItems, parseTweetResult, toOriginalPhotoUrl } from './parse';

describe('parseMediaItems & toOriginalPhotoUrl', () => {
  it('将 pbs.twimg.com 照片地址统一改写为 name=orig 并识别扩展名', () => {
    expect(toOriginalPhotoUrl('https://pbs.twimg.com/media/AbCdEfG.png?name=small')).toEqual({
      url: 'https://pbs.twimg.com/media/AbCdEfG?format=png&name=orig',
      ext: 'png',
    });
    expect(
      toOriginalPhotoUrl('https://pbs.twimg.com/media/AbCdEfG?format=webp&name=medium'),
    ).toEqual({
      url: 'https://pbs.twimg.com/media/AbCdEfG?format=webp&name=orig',
      ext: 'webp',
    });
    expect(toOriginalPhotoUrl('https://evil.example/a.jpg')).toBeNull();
  });

  it('从 rweb 与 xweb 双结构抽取原图、最高码率 MP4 和 GIF', () => {
    const rwebResult = {
      rest_id: '100',
      core: { user_results: { result: { legacy: { screen_name: 'alice' } } } },
      legacy: {
        full_text: 'hello',
        extended_entities: {
          media: [
            {
              type: 'photo',
              media_url_https: 'https://pbs.twimg.com/media/Photo1.jpg',
              original_info: { width: 1920, height: 1080 },
            },
            {
              type: 'video',
              media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/1/img/thumb.jpg',
              original_info: { width: 1280, height: 720 },
              video_info: {
                variants: [
                  {
                    content_type: 'application/x-mpegURL',
                    url: 'https://video.twimg.com/1/pl.m3u8',
                  },
                  {
                    content_type: 'video/mp4',
                    bitrate: 832000,
                    url: 'https://video.twimg.com/1/low.mp4',
                  },
                  {
                    content_type: 'video/mp4',
                    bitrate: 2176000,
                    url: 'https://video.twimg.com/1/high.mp4',
                  },
                  {
                    content_type: 'video/mp4',
                    bitrate: 9999999,
                    url: 'https://evil.example/spoof.mp4',
                  },
                ],
              },
            },
            {
              type: 'animated_gif',
              media_url_https: 'https://pbs.twimg.com/tweet_video_thumb/gif.jpg',
              video_info: {
                variants: [
                  {
                    content_type: 'video/mp4',
                    bitrate: 0,
                    url: 'https://video.twimg.com/tweet_video/anim.mp4',
                  },
                ],
              },
            },
          ],
        },
      },
    };
    const items = parseMediaItems(rwebResult);
    expect(items).toEqual([
      {
        kind: 'photo',
        url: 'https://pbs.twimg.com/media/Photo1?format=jpg&name=orig',
        previewUrl: 'https://pbs.twimg.com/media/Photo1.jpg',
        ext: 'jpg',
        width: 1920,
        height: 1080,
      },
      {
        kind: 'video',
        url: 'https://video.twimg.com/1/high.mp4',
        previewUrl: 'https://pbs.twimg.com/amplify_video_thumb/1/img/thumb.jpg',
        ext: 'mp4',
        bitrate: 2176000,
        width: 1280,
        height: 720,
      },
      {
        kind: 'gif',
        url: 'https://video.twimg.com/tweet_video/anim.mp4',
        previewUrl: 'https://pbs.twimg.com/tweet_video_thumb/gif.jpg',
        ext: 'mp4',
        bitrate: 0,
      },
    ]);

    const parsed = parseTweetResult(rwebResult);
    expect(parsed?.mediaItems?.length).toBe(3);

    // xweb media_entities2 shape
    const xwebItems = parseMediaItems({
      media_entities2: [
        {
          type: 'photo',
          media_url_https: 'https://pbs.twimg.com/media/XwebPhoto.png',
        },
      ],
    });
    expect(xwebItems[0]?.url).toBe('https://pbs.twimg.com/media/XwebPhoto?format=png&name=orig');
  });

  it('去重重复 orig 照片与视频，兼容无扩展名/带 query 参数 URL，跳过非法域名与控制字符', () => {
    expect(toOriginalPhotoUrl('https://pbs.twimg.com/media/NoExt?foo=bar')).toEqual({
      url: 'https://pbs.twimg.com/media/NoExt?foo=bar&format=jpg&name=orig',
      ext: 'jpg',
    });
    expect(toOriginalPhotoUrl('https://pbs.twimg.com/media/NoExt')).toEqual({
      url: 'https://pbs.twimg.com/media/NoExt?format=jpg&name=orig',
      ext: 'jpg',
    });
    expect(toOriginalPhotoUrl('https://user:pass@pbs.twimg.com/media/A.jpg')).toBeNull();
    expect(toOriginalPhotoUrl('http://pbs.twimg.com/media/A.jpg')).toBeNull();
    expect(toOriginalPhotoUrl('https://pbs.twimg.com/')).toBeNull();
    expect(toOriginalPhotoUrl('https://pbs.twimg.com/media/A.jpg\n')).toBeNull();

    const items = parseMediaItems({
      media_entities2: [
        null,
        {
          type: 'photo',
          media_url_https: 'https://pbs.twimg.com/media/Dup.jpg?name=small',
        },
        {
          type: 'photo',
          media_url_https: 'https://pbs.twimg.com/media/Dup?format=jpg&name=large',
        },
        {
          type: 'photo',
          media_url_https: 'https://evil.example/media/Bad.jpg',
        },
        {
          type: 'video',
          media_url_https: 'https://pbs.twimg.com/thumb/bad\u0000.jpg',
          video_info: {
            variants: [
              {
                content_type: 'video/mp4',
                bitrate: -10,
                url: 'https://video.twimg.com/1/neg.mp4',
              },
              {
                content_type: 'video/mp4',
                bitrate: 500,
                url: 'https://user:pass@video.twimg.com/1/cred.mp4',
              },
              {
                content_type: 'video/mp4',
                bitrate: 1000,
                url: 'https://video.twimg.com/1/ok.mp4',
              },
            ],
          },
        },
        {
          type: 'video',
          video_info: {
            variants: [
              {
                content_type: 'video/mp4',
                bitrate: 1000,
                url: 'https://video.twimg.com/1/ok.mp4',
              },
            ],
          },
        },
      ],
    });
    expect(items).toEqual([
      {
        kind: 'photo',
        url: 'https://pbs.twimg.com/media/Dup?format=jpg&name=orig',
        previewUrl: 'https://pbs.twimg.com/media/Dup.jpg?name=small',
        ext: 'jpg',
      },
      {
        kind: 'video',
        url: 'https://video.twimg.com/1/ok.mp4',
        ext: 'mp4',
        bitrate: 1000,
      },
    ]);
  });
});
