import { describe, expect, it } from 'vitest';
import { detectImageFormat } from './image-magic-bytes.js';

describe('detectImageFormat', () => {
  it('JPEG, PNG, WebP 매직바이트를 정확히 판별한다', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const webp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');

    expect(detectImageFormat(jpeg)).toEqual({
      ext: 'jpg',
      mimeType: 'image/jpeg',
    });
    expect(detectImageFormat(png)).toEqual({
      ext: 'png',
      mimeType: 'image/png',
    });
    expect(detectImageFormat(webp)).toEqual({
      ext: 'webp',
      mimeType: 'image/webp',
    });
  });

  it('SVG, GIF, 일반 텍스트 및 손상된 짧은 버퍼는 null로 거부한다', () => {
    expect(detectImageFormat(Buffer.from('<svg></svg>', 'utf8'))).toBeNull();
    expect(detectImageFormat(Buffer.from('GIF89a...', 'utf8'))).toBeNull();
    expect(detectImageFormat(Buffer.from('hello world', 'utf8'))).toBeNull();
    expect(detectImageFormat(Buffer.from([0xff, 0xd8]))).toBeNull();
    expect(detectImageFormat(Buffer.alloc(0))).toBeNull();
  });
});
