// Rendering helpers must work without a running Mini Pen server (scripts, tests): no Chromium error page
// that later destroys the evaluate context.
import { describe, it, expect, afterAll } from 'vitest';
import { setBaseUrl, sliceImage, imageSize, closeBrowser } from '../../server/layout.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

describe('layout without a server', () => {
  afterAll(() => closeBrowser());
  it('slices and measures images repeatedly when the base URL is unreachable', async () => {
    setBaseUrl('http://127.0.0.1:9'); // discard port: nothing listens
    for (let i = 0; i < 3; i++) {
      const r = await sliceImage(PNG, { targetWidth: 100, sliceHeight: 100 });
      expect(r.slices.length).toBe(1);
      expect((await imageSize(PNG)).w ?? (await imageSize(PNG)).width).toBe(1);
    }
  }, 30000);
});
