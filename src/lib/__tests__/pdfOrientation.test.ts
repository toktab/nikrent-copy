import { describe, expect, it } from 'vitest';
import { DEFAULT_PDF_SIZES, normalizePdfSizes } from '../dimensions';

// The drawing's page can be stood on end (the user, 2026-12-23). Settings saved
// before the choice existed have to keep printing landscape, as they did.
describe('PDF first-page orientation', () => {
  it('defaults to landscape, as every sheet printed before', () => {
    expect(DEFAULT_PDF_SIZES.orientation).toBe('landscape');
    expect(normalizePdfSizes({ sizeMode: 'inside' }).orientation).toBe('landscape');
    expect(normalizePdfSizes(undefined).orientation).toBe('landscape');
  });

  it('keeps portrait and auto, and repairs anything else', () => {
    expect(normalizePdfSizes({ orientation: 'portrait' }).orientation).toBe('portrait');
    expect(normalizePdfSizes({ orientation: 'auto' }).orientation).toBe('auto');
    expect(normalizePdfSizes({ orientation: 'sideways' }).orientation).toBe('landscape');
  });
});
