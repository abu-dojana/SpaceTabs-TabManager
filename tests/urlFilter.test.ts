import { describe, expect, it } from 'vitest';
import { formatTabDomain, extractDomain, isValidWebFavicon } from '@/utils/urlFilter';

describe('formatTabDomain', () => {
  it('formats standard web domains and strips leading www.', () => {
    expect(formatTabDomain('https://arxiv.org/abs/1706.03762')).toBe('arxiv.org');
    expect(formatTabDomain('https://www.patreon.com/abudojana')).toBe('patreon.com');
    expect(formatTabDomain('https://drive.google.com/drive/folders/abc')).toBe('drive.google.com');
    expect(formatTabDomain('http://localhost:3000/dashboard')).toBe('localhost:3000');
  });

  it('unwraps suspended placeholder URLs cleanly', () => {
    expect(
      formatTabDomain(
        'chrome-extension://ilhjhdcbnejopdeoalcodakelfjpagjm/suspended.html#https://www.github.com/openai'
      )
    ).toBe('github.com');
    expect(
      formatTabDomain(
        'chrome-extension://ilhjhdcbnejopdeoalcodakelfjpagjm/suspended.html?url=https%3A%2F%2Farxiv.org%2Fpdf%2F1'
      )
    ).toBe('arxiv.org');
  });

  it('handles browser internal schemes, file URLs, and blank pages gracefully', () => {
    expect(formatTabDomain('chrome://extensions/?id=abc')).toBe('chrome://extensions');
    expect(formatTabDomain('brave://settings/shields')).toBe('brave://settings');
    expect(formatTabDomain('file:///C:/Users/docs/paper.pdf')).toBe('local file');
    expect(formatTabDomain('about:blank')).toBe('');
    expect(formatTabDomain('')).toBe('');
    expect(formatTabDomain(undefined)).toBe('');
  });

  it('preserves extractDomain behavior for tab grouping', () => {
    expect(extractDomain('https://www.arxiv.org/abs/1')).toBe('arxiv.org');
    expect(extractDomain('chrome://extensions/')).toBe('extensions');
  });
});

describe('isValidWebFavicon', () => {
  it('accepts only http/https favicon URLs and rejects data/extension/blob URIs', () => {
    expect(isValidWebFavicon('https://www.youtube.com/favicon.ico')).toBe(true);
    expect(isValidWebFavicon('http://localhost:3000/icon.png')).toBe(true);
    expect(isValidWebFavicon('data:image/png;base64,iVBORw0KGgo=')).toBe(false);
    expect(isValidWebFavicon('data:image/svg+xml,<svg/>')).toBe(false);
    expect(isValidWebFavicon('chrome-extension://abc/icon-16.png')).toBe(false);
    expect(isValidWebFavicon('blob:https://example.com/123')).toBe(false);
    expect(isValidWebFavicon('')).toBe(false);
    expect(isValidWebFavicon(undefined)).toBe(false);
  });
});
