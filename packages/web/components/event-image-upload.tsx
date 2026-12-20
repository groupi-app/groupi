'use client';

import {
  useState,
  useRef,
  useCallback,
  useMemo,
  useEffect,
  useId,
} from 'react';
import { Move } from 'lucide-react';
import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  ALLOWED_MIME_TYPES,
  MAX_FILE_SIZE,
} from '@/hooks/convex/use-file-upload';
import {
  ImageFocalPointPicker,
  calculateObjectPosition,
  type FocalPoint,
} from '@/components/image-focal-point-picker';

export type { FocalPoint };

interface EventImageUploadProps {
  /** Existing image URL (for edit mode) */
  imageUrl?: string | null;
  /** File object for pending upload */
  file?: File | null;
  /** Called when a file is selected or removed */
  onFileChange: (file: File | null) => void;
  /** Called when an existing image should be removed (edit mode) */
  onRemoveExisting?: () => void;
  /** Current focal point for the image */
  focalPoint?: FocalPoint | null;
  /** Called when focal point changes */
  onFocalPointChange?: (focalPoint: FocalPoint | null) => void;
  disabled?: boolean;
}

// Module-level cache for blob URLs to avoid creating duplicates
const blobUrlCache = new WeakMap<File, string>();

function getOrCreateBlobUrl(file: File | null | undefined): string | null {
  if (!file) return null;

  let url = blobUrlCache.get(file);
  if (!url) {
    url = URL.createObjectURL(file);
    blobUrlCache.set(file, url);
  }
  return url;
}

export function EventImageUpload({
  imageUrl,
  file,
  onFileChange,
  onRemoveExisting,
  focalPoint,
  onFocalPointChange,
  disabled = false,
}: EventImageUploadProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focalPointPickerOpen, setFocalPointPickerOpen] = useState(false);
  const [imageNaturalSize, setImageNaturalSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [containerSize, setContainerSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageContainerRef = useRef<HTMLDivElement>(null);
  const errorId = useId();

  // Get or create blob URL - useMemo ensures we don't recreate on every render
  // WeakMap cache ensures same File always gets same URL
  // Blob URLs are automatically cleaned up when File is garbage collected
  const blobUrl = useMemo(() => getOrCreateBlobUrl(file), [file]);

  // Handle image load to get natural dimensions
  const handleImageLoad = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      const img = e.currentTarget;
      setImageNaturalSize({
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
      // Also update container size
      if (imageContainerRef.current) {
        setContainerSize({
          width: imageContainerRef.current.offsetWidth,
          height: imageContainerRef.current.offsetHeight,
        });
      }
    },
    []
  );

  // Update container size on window resize
  useEffect(() => {
    const updateContainerSize = () => {
      if (imageContainerRef.current) {
        setContainerSize({
          width: imageContainerRef.current.offsetWidth,
          height: imageContainerRef.current.offsetHeight,
        });
      }
    };
    window.addEventListener('resize', updateContainerSize);
    return () => window.removeEventListener('resize', updateContainerSize);
  }, []);

  // Calculate correct object-position that centers the focal point
  const objectPosition = useMemo(() => {
    if (!focalPoint || !imageNaturalSize || !containerSize) {
      return undefined;
    }
    const pos = calculateObjectPosition(
      focalPoint.x,
      focalPoint.y,
      imageNaturalSize.width,
      imageNaturalSize.height,
      containerSize.width,
      containerSize.height
    );
    return `${pos.x}% ${pos.y}%`;
  }, [focalPoint, imageNaturalSize, containerSize]);

  const handleFileSelect = useCallback(
    (selectedFile: File) => {
      if (disabled) return;

      if (!ALLOWED_MIME_TYPES.IMAGE.includes(selectedFile.type)) {
        setError(
          selectedFile.type
            ? 'This image format is not supported. Choose a JPG, PNG, GIF, WebP, or SVG.'
            : 'This file has no recognized image format. Save it as a JPG, PNG, GIF, WebP, or SVG and try again.'
        );
        return;
      }
      if (selectedFile.size > MAX_FILE_SIZE) {
        setError(
          `This photo is too large. Choose an image that is ${MAX_FILE_SIZE / (1024 * 1024)} MB or smaller, or compress it and try again.`
        );
        return;
      }
      setError(null);
      onFileChange(selectedFile);
    },
    [disabled, onFileChange]
  );

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const input = e.currentTarget;
      const selectedFile = input.files?.[0];
      input.value = '';
      if (selectedFile) {
        handleFileSelect(selectedFile);
      }
    },
    [handleFileSelect]
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      if (!disabled) {
        setIsDragging(true);
      }
    },
    [disabled]
  );

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);

      const droppedFile = e.dataTransfer.files?.[0];
      if (droppedFile) {
        handleFileSelect(droppedFile);
      }
    },
    [handleFileSelect]
  );

  const handleRemove = useCallback(() => {
    setError(null);
    onFileChange(null);
    if (onRemoveExisting) {
      onRemoveExisting();
    }
    // Clear focal point when image is removed
    if (onFocalPointChange) {
      onFocalPointChange(null);
    }
  }, [onFileChange, onRemoveExisting, onFocalPointChange]);

  const handleFocalPointSave = useCallback(
    (newFocalPoint: FocalPoint) => {
      if (onFocalPointChange) {
        onFocalPointChange(newFocalPoint);
      }
    },
    [onFocalPointChange]
  );

  const handleFocalPointCancel = useCallback(() => {
    // No action needed, just close the picker
  }, []);

  const handleClick = useCallback(() => {
    if (!disabled && fileInputRef.current) {
      fileInputRef.current.click();
    }
  }, [disabled]);

  // Display blob URL (new file) or existing image URL
  const displayUrl = blobUrl || imageUrl;
  const showDragFeedback = isDragging && !disabled;
  const dropHandlers = {
    onDragOver: handleDragOver,
    onDragLeave: handleDragLeave,
    onDrop: handleDrop,
  };

  return (
    <div className='space-y-2'>
      {error && (
        <p id={errorId} role='alert' className='text-sm text-error'>
          {error}
        </p>
      )}
      <input
        ref={fileInputRef}
        type='file'
        accept={ALLOWED_MIME_TYPES.IMAGE.join(',')}
        onChange={handleInputChange}
        disabled={disabled}
        hidden
      />

      {displayUrl ? (
        <div className='flex flex-col gap-2 max-w-md'>
          <div
            ref={imageContainerRef}
            onClick={handleClick}
            {...dropHandlers}
            className={cn(
              'relative aspect-[21/9] w-full overflow-hidden rounded-card border transition-opacity md:aspect-[32/9]',
              disabled
                ? 'cursor-not-allowed opacity-50'
                : 'cursor-pointer hover:opacity-90',
              showDragFeedback && 'ring-2 ring-primary'
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- Blob URLs for upload preview require native img */}
            <img
              src={displayUrl}
              alt='Event cover image preview'
              className='w-full h-full object-cover'
              style={objectPosition ? { objectPosition } : undefined}
              onLoad={handleImageLoad}
            />
          </div>
          <div className='flex flex-wrap gap-2'>
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={handleClick}
              disabled={disabled}
              aria-describedby={error ? errorId : undefined}
            >
              Change cover image
            </Button>
            {onFocalPointChange && (
              <Button
                type='button'
                variant='outline'
                size='sm'
                className='w-fit'
                onClick={() => setFocalPointPickerOpen(true)}
                disabled={disabled}
              >
                <Move className='size-4' />
                Adjust Position
              </Button>
            )}
            <Button
              type='button'
              variant='destructive-ghost'
              size='sm'
              className=' w-fit'
              onClick={handleRemove}
              disabled={disabled}
            >
              <Icons.x className='size-4 mr-1' />
              Remove image
            </Button>
          </div>
        </div>
      ) : (
        <div
          {...dropHandlers}
          className={cn('max-w-md', disabled && 'cursor-not-allowed')}
        >
          <button
            type='button'
            onClick={handleClick}
            disabled={disabled}
            aria-label='Add a cover image'
            aria-describedby={error ? errorId : undefined}
            className={cn(
              'flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-card border-2 border-dashed p-8 text-center transition-colors focus-visible:outline-2 focus-visible:outline-ring',
              showDragFeedback
                ? 'border-primary bg-primary/5'
                : 'border-muted-foreground/25 enabled:hover:border-muted-foreground/50',
              disabled ? 'pointer-events-none opacity-50' : 'cursor-pointer'
            )}
          >
            <Icons.image
              aria-hidden='true'
              className='size-10 text-muted-foreground'
            />
            <span className='flex flex-col gap-1'>
              <span className='text-sm font-medium'>Add a cover image</span>
              <span className='text-xs text-muted-foreground'>
                Drag and drop or click to upload
              </span>
            </span>
          </button>
        </div>
      )}

      {/* Focal point picker modal */}
      {displayUrl && onFocalPointChange && (
        <ImageFocalPointPicker
          imageUrl={displayUrl}
          initialFocalPoint={focalPoint ?? undefined}
          onSave={handleFocalPointSave}
          onCancel={handleFocalPointCancel}
          open={focalPointPickerOpen}
          onOpenChange={setFocalPointPickerOpen}
        />
      )}
    </div>
  );
}
