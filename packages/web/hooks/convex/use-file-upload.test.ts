import { act, renderHook } from '@testing-library/react';
import { useMutation } from 'convex/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_FILE_SIZE, useFileUpload } from './use-file-upload';

vi.mock('@/convex/_generated/api', () => ({
  api: { files: { mutations: { generateUploadUrl: 'generateUploadUrl' } } },
}));

describe('useFileUpload error guidance', () => {
  const generateUploadUrl = vi.fn();
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.mocked(useMutation).mockReturnValue(
      Object.assign(generateUploadUrl, { withOptimisticUpdate: vi.fn() })
    );
    generateUploadUrl
      .mockReset()
      .mockResolvedValue('https://example.com/upload');
    vi.stubGlobal('fetch', fetchMock.mockReset());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Complete image decoding without depending on jsdom loading blob URLs.
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 100;
        naturalHeight = 100;
        onload?: () => void;
        set src(_value: string) {
          this.onload?.();
        }
      }
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('rejects oversized photos before requesting an upload URL', async () => {
    const { result } = renderHook(() => useFileUpload());
    const file = new File(['photo'], 'cover.jpg', { type: 'image/jpeg' });
    Object.defineProperty(file, 'size', { value: MAX_FILE_SIZE + 1 });
    const onError = vi.fn();
    await act(async () => {
      expect(
        await result.current.uploadFile(file, 'cover', onError)
      ).toBeNull();
    });
    expect(onError).toHaveBeenCalledWith(
      expect.stringContaining('10 MB or smaller')
    );
    expect(generateUploadUrl).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [413, '10 MB or smaller'],
    [415, 'save it as a JPG'],
    [401, 'sign in again'],
    [403, 'sign in again'],
    [500, 'try again in a few minutes'],
  ])('provides recovery guidance for HTTP %s', async (status, guidance) => {
    fetchMock.mockResolvedValue({ ok: false, status });
    const { result } = renderHook(() => useFileUpload());
    const onError = vi.fn();
    await act(async () => {
      expect(
        await result.current.uploadFile(
          new File(['photo'], 'cover.jpg', { type: 'image/jpeg' }),
          'cover',
          onError
        )
      ).toBeNull();
    });
    expect(generateUploadUrl).toHaveBeenCalledWith({ purpose: 'cover' });
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(guidance)
    );
    expect(result.current.isUploading).toBe(false);
  });

  it('suggests checking the connection after a network failure and allows retry', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ storageId: 'stored-photo' }),
      });
    const { result } = renderHook(() => useFileUpload());
    const file = new File(['photo'], 'cover.jpg', { type: 'image/jpeg' });
    const onError = vi.fn();
    await act(async () => {
      await result.current.uploadFile(file, 'cover', onError);
    });
    expect(onError).toHaveBeenCalledWith(
      expect.stringContaining('Check your internet connection')
    );
    expect(result.current.isUploading).toBe(false);
    onError.mockClear();
    await act(async () => {
      expect(
        await result.current.uploadFile(file, 'cover', onError)
      ).toMatchObject({
        storageId: 'stored-photo',
      });
    });
    expect(onError).not.toHaveBeenCalled();
  });

  it('uses safe fallback guidance when preparing the upload fails', async () => {
    generateUploadUrl.mockRejectedValue(new Error('internal details'));
    const { result } = renderHook(() => useFileUpload());
    const onError = vi.fn();
    await act(async () => {
      await result.current.uploadFile(
        new File(['photo'], 'cover.jpg', { type: 'image/jpeg' }),
        'cover',
        onError
      );
    });
    expect(onError).toHaveBeenCalledWith(
      expect.stringContaining('try again in a few minutes')
    );
    expect(onError).not.toHaveBeenCalledWith(
      expect.stringContaining('internal details')
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
