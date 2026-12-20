import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MAX_FILE_SIZE } from '@/hooks/convex/use-file-upload';
import { EventImageUpload } from './event-image-upload';

vi.unmock('@/convex/_generated/api');

describe('EventImageUpload', () => {
  const mockOnFileChange = vi.fn();
  const mockOnRemoveExisting = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('empty state', () => {
    it('renders upload placeholder when no image', () => {
      render(<EventImageUpload onFileChange={mockOnFileChange} />);

      expect(screen.getByText('Add a cover image')).toBeInTheDocument();
      expect(
        screen.getByText('Drag and drop or click to upload')
      ).toBeInTheDocument();
    });

    it('has a named native upload button', () => {
      render(<EventImageUpload onFileChange={mockOnFileChange} />);

      expect(
        screen.getByRole('button', { name: 'Add a cover image' })
      ).toBeEnabled();
    });

    it('shows disabled state when disabled prop is true', () => {
      render(<EventImageUpload onFileChange={mockOnFileChange} disabled />);

      expect(
        screen.getByRole('button', { name: 'Add a cover image' })
      ).toBeDisabled();
    });
  });

  describe.each([
    { state: 'empty', imageUrl: undefined, button: 'Add a cover image' },
    {
      state: 'populated',
      imageUrl: 'https://example.com/cover.jpg',
      button: 'Change cover image',
    },
  ])('$state picker', ({ imageUrl, button }) => {
    it('opens the chooser from the keyboard', async () => {
      const user = userEvent.setup();
      const { container } = render(
        <EventImageUpload imageUrl={imageUrl} onFileChange={mockOnFileChange} />
      );
      const input =
        container.querySelector<HTMLInputElement>('input[type=file]')!;
      const click = vi.spyOn(input, 'click');

      await user.tab();
      expect(screen.getByRole('button', { name: button })).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(click).toHaveBeenCalledOnce();
    });

    it('accepts a supported image dropped onto the cover area', () => {
      render(
        <EventImageUpload imageUrl={imageUrl} onFileChange={mockOnFileChange} />
      );
      const coverArea = imageUrl
        ? screen.getByRole('img', { name: 'Event cover image preview' })
        : screen.getByRole('button', { name: button });
      const file = new File(['image'], 'cover.jpg', { type: 'image/jpeg' });

      fireEvent.drop(coverArea, { dataTransfer: { files: [file] } });

      expect(mockOnFileChange).toHaveBeenCalledExactlyOnceWith(file);
    });

    it('blocks drops, input changes, and chooser clicks while editing is unavailable', () => {
      const { container } = render(
        <EventImageUpload
          imageUrl={imageUrl}
          onFileChange={mockOnFileChange}
          disabled
        />
      );
      const chooser = screen.getByRole('button', { name: button });
      const coverArea = imageUrl
        ? screen.getByRole('img', { name: 'Event cover image preview' })
        : chooser;
      const input =
        container.querySelector<HTMLInputElement>('input[type=file]')!;
      const click = vi.spyOn(input, 'click');
      const file = new File(['image'], 'cover.jpg', { type: 'image/jpeg' });

      expect(chooser).toBeDisabled();
      fireEvent.click(chooser);
      fireEvent.drop(coverArea, { dataTransfer: { files: [file] } });
      fireEvent.change(input, { target: { files: [file] } });

      expect(click).not.toHaveBeenCalled();
      expect(mockOnFileChange).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('with existing image URL', () => {
    it('renders image preview when imageUrl is provided', () => {
      render(
        <EventImageUpload
          imageUrl='https://example.com/image.jpg'
          onFileChange={mockOnFileChange}
        />
      );

      const image = screen.getByAltText('Event cover image preview');
      expect(image).toBeInTheDocument();
      expect(image).toHaveAttribute('src', 'https://example.com/image.jpg');
    });

    it('shows remove button', () => {
      render(
        <EventImageUpload
          imageUrl='https://example.com/image.jpg'
          onFileChange={mockOnFileChange}
        />
      );

      const removeButton = screen.getByRole('button', { name: /remove/i });
      expect(removeButton).toBeInTheDocument();
    });

    it('calls onFileChange with null and onRemoveExisting when remove is clicked', () => {
      render(
        <EventImageUpload
          imageUrl='https://example.com/image.jpg'
          onFileChange={mockOnFileChange}
          onRemoveExisting={mockOnRemoveExisting}
        />
      );

      const removeButton = screen.getByRole('button', { name: /remove/i });
      fireEvent.click(removeButton);

      expect(mockOnFileChange).toHaveBeenCalledWith(null);
      expect(mockOnRemoveExisting).toHaveBeenCalled();
    });
  });

  describe('file input', () => {
    it('has hidden file input', () => {
      render(<EventImageUpload onFileChange={mockOnFileChange} />);

      const fileInput = document.querySelector('input[type="file"]');
      expect(fileInput).toBeInTheDocument();
      expect(fileInput).not.toBeVisible();
    });

    it('accepts image mime types', () => {
      render(<EventImageUpload onFileChange={mockOnFileChange} />);

      const fileInput = document.querySelector('input[type="file"]');
      expect(fileInput).toHaveAttribute(
        'accept',
        'image/jpeg,image/png,image/gif,image/webp,image/svg+xml'
      );
    });
  });

  describe('drag and drop', () => {
    it('shows drag state on drag over', () => {
      render(<EventImageUpload onFileChange={mockOnFileChange} />);

      // Find the drop zone (the clickable area)
      const uploadArea = screen
        .getByText('Add a cover image')
        .closest('[class*="border-dashed"]');
      fireEvent.dragOver(uploadArea!);

      // After drag over, should have border-primary class
      expect(uploadArea?.className).toContain('border-primary');
    });

    it('removes drag state on drag leave', () => {
      render(<EventImageUpload onFileChange={mockOnFileChange} />);

      const uploadArea = screen
        .getByText('Add a cover image')
        .closest('[class*="border-dashed"]');
      fireEvent.dragOver(uploadArea!);
      fireEvent.dragLeave(uploadArea!);

      // After drag leave, should not have border-primary
      expect(uploadArea?.className).not.toContain('border-primary');
    });
  });

  describe('file selection', () => {
    it('calls onFileChange when file is selected', async () => {
      render(<EventImageUpload onFileChange={mockOnFileChange} />);

      const fileInput = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      const file = new File(['test'], 'test.jpg', { type: 'image/jpeg' });

      Object.defineProperty(fileInput, 'files', {
        value: [file],
      });

      fireEvent.change(fileInput);

      expect(mockOnFileChange).toHaveBeenCalledWith(file);
    });

    it('does not call onFileChange for non-image files', async () => {
      render(<EventImageUpload onFileChange={mockOnFileChange} />);

      const fileInput = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      const file = new File(['test'], 'test.txt', { type: 'text/plain' });

      Object.defineProperty(fileInput, 'files', {
        value: [file],
      });

      fireEvent.change(fileInput);

      // Should not be called because the file type is not allowed
      expect(mockOnFileChange).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Choose a JPG, PNG, GIF, WebP, or SVG'
      );
    });

    it('explains the size limit and clears the error when a valid photo is selected', () => {
      render(<EventImageUpload onFileChange={mockOnFileChange} />);
      const fileInput = document.querySelector('input[type="file"]')!;
      const oversized = new File(['test'], 'large.jpg', { type: 'image/jpeg' });
      Object.defineProperty(oversized, 'size', { value: MAX_FILE_SIZE + 1 });
      fireEvent.change(fileInput, { target: { files: [oversized] } });
      expect(mockOnFileChange).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent('10 MB or smaller');

      const valid = new File(['test'], 'small.jpg', { type: 'image/jpeg' });
      fireEvent.change(fileInput, { target: { files: [valid] } });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(mockOnFileChange).toHaveBeenCalledWith(valid);
    });

    it('explains unsupported formats dropped onto the picker', () => {
      render(<EventImageUpload onFileChange={mockOnFileChange} />);
      const dropZone = screen
        .getByText('Add a cover image')
        .closest('[class*="border-dashed"]')!;
      fireEvent.drop(dropZone, {
        dataTransfer: {
          files: [new File(['test'], 'photo.heic', { type: 'image/heic' })],
        },
      });
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Choose a JPG, PNG, GIF, WebP, or SVG'
      );
      expect(mockOnFileChange).not.toHaveBeenCalled();
    });

    it('preserves the draft and focal point when dropping a file without a recognized format', () => {
      const draft = new File(['draft'], 'draft.jpg', { type: 'image/jpeg' });
      const onFocalPointChange = vi.fn();
      const imageUrl = 'https://example.com/current.jpg';
      render(
        <EventImageUpload
          imageUrl={imageUrl}
          file={draft}
          onFileChange={mockOnFileChange}
          focalPoint={{ x: 0.2, y: 0.5 }}
          onFocalPointChange={onFocalPointChange}
        />
      );
      const image = screen.getByRole('img', {
        name: 'Event cover image preview',
      });
      const draftUrl = image.getAttribute('src');
      fireEvent.drop(image, {
        dataTransfer: { files: [new File(['unknown'], 'unverified.jpg')] },
      });

      expect(screen.getByRole('alert')).toHaveTextContent(
        'no recognized image format'
      );
      expect(
        screen.getByRole('button', { name: 'Change cover image' })
      ).toHaveAccessibleDescription(
        expect.stringContaining('Save it as a JPG')
      );
      expect(image).toHaveAttribute('src', draftUrl);
      expect(draftUrl).toMatch(/^blob:/);
      expect(mockOnFileChange).not.toHaveBeenCalled();
      expect(onFocalPointChange).not.toHaveBeenCalled();
      expect(
        screen.getByRole('button', { name: 'Adjust Position' })
      ).toBeEnabled();
    });

    it('accepts choosing the same file again and clears an intervening selection error', async () => {
      const user = userEvent.setup({ applyAccept: false });
      const { container } = render(
        <EventImageUpload onFileChange={mockOnFileChange} />
      );
      const input =
        container.querySelector<HTMLInputElement>('input[type=file]')!;
      const valid = new File(['test'], 'cover.jpg', { type: 'image/jpeg' });

      await user.upload(input, valid);
      await user.upload(input, valid);
      expect(mockOnFileChange).toHaveBeenCalledTimes(2);
      await user.upload(
        input,
        new File(['test'], 'photo.heic', { type: 'image/heic' })
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        'This image format is not supported.'
      );
      await user.upload(input, valid);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(mockOnFileChange).toHaveBeenCalledTimes(3);
    });
  });

  describe('with file prop', () => {
    it('shows blob URL preview when file is provided', () => {
      const file = new File(['test'], 'test.jpg', { type: 'image/jpeg' });

      // Mock URL.createObjectURL
      const mockBlobUrl = 'blob:http://localhost/test-blob-id';
      vi.spyOn(URL, 'createObjectURL').mockReturnValue(mockBlobUrl);

      render(<EventImageUpload file={file} onFileChange={mockOnFileChange} />);

      const image = screen.getByAltText('Event cover image preview');
      expect(image).toBeInTheDocument();
      expect(image).toHaveAttribute('src', mockBlobUrl);
    });

    it('prefers blob URL over imageUrl when both are provided', () => {
      const file = new File(['test'], 'test.jpg', { type: 'image/jpeg' });

      // Mock URL.createObjectURL
      const mockBlobUrl = 'blob:http://localhost/test-blob-id';
      vi.spyOn(URL, 'createObjectURL').mockReturnValue(mockBlobUrl);

      render(
        <EventImageUpload
          imageUrl='https://example.com/image.jpg'
          file={file}
          onFileChange={mockOnFileChange}
        />
      );

      const image = screen.getByAltText('Event cover image preview');
      expect(image).toHaveAttribute('src', mockBlobUrl);
    });
  });
});
