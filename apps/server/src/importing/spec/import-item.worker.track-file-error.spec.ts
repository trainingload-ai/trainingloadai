import { describe, expect, it } from '@jest/globals';
import { TrackSwapError } from 'trackswap';
import { resolvePermanentTrackFileError } from '../import-item.worker';
import { TrackFileValidationError } from '../trackswap-file';

describe('resolvePermanentTrackFileError (BUG-IMPORT-010)', () => {
  it('classifies corrupt/unrecognized FIT decode errors as permanent non-retryable failures', () => {
    expect(
      resolvePermanentTrackFileError(
        new TrackSwapError('DECODE_FAILED', 'Invalid FIT CRC', {
          format: 'fit',
        }),
      ),
    ).toEqual({ code: 'TRACK_FILE_DECODE_FAILED' });

    expect(
      resolvePermanentTrackFileError(
        new TrackSwapError('FORMAT_UNKNOWN', 'Unable to detect input format'),
      ),
    ).toEqual({ code: 'TRACK_FILE_FORMAT_UNKNOWN' });
  });

  it('classifies validation errors (empty/no activities, format mismatch) as permanent', () => {
    expect(
      resolvePermanentTrackFileError(
        new TrackFileValidationError('ACTIVITY_NOT_FOUND', 'No activities'),
      ),
    ).toEqual({ code: 'TRACK_FILE_ACTIVITY_REQUIRED' });

    expect(
      resolvePermanentTrackFileError(
        new TrackFileValidationError('FORMAT_MISMATCH', 'Format mismatch', {
          detectedFormat: 'gpx',
          expectedFormat: 'fit',
        }),
      ),
    ).toEqual({ code: 'TRACK_FILE_FORMAT_MISMATCH' });
  });

  it('keeps transient/unknown runtime errors retryable', () => {
    expect(resolvePermanentTrackFileError(new Error('ECONNRESET'))).toBeNull();
    expect(resolvePermanentTrackFileError(null)).toBeNull();
  });
});
