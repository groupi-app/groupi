'use client';

import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Icons } from '@/components/icons';
import dynamic from 'next/dynamic';
import { useFormContext, type Visibility } from './form-context';
import { Button } from '@/components/ui/button';
import {
  EventImageUpload,
  type FocalPoint,
} from '@/components/event-image-upload';

const LocationInput = dynamic(
  () =>
    import('@/components/location-input').then(mod => ({
      default: mod.LocationInput,
    })),
  {
    ssr: false,
    loading: () => (
      <Input
        data-test='new-event-location'
        placeholder="123 Main St... or 'My house'"
        disabled
      />
    ),
  }
);

// Visibility options with display labels
const VISIBILITY_OPTIONS: Array<{
  value: Visibility;
  label: string;
  description: string;
  disabled?: boolean;
}> = [
  {
    value: 'PRIVATE',
    label: 'Private',
    description: 'Only event members can view this event',
  },
  {
    value: 'FRIENDS',
    label: 'Friends can discover',
    description: 'Your friends can find and read event logistics',
  },
  {
    value: 'PUBLIC',
    label: 'Public (coming soon)',
    description:
      'Anyone can read event logistics; admission is configured separately',
    disabled: true,
  },
];

const formSchema = z.object({
  title: z.string().min(1, {
    message: 'Event Title is required',
  }),
  description: z
    .string()
    .max(1000, { message: 'Description must be less than 1000 characters.' })
    .optional(),
  location: z
    .string()
    .max(200, { message: 'Location must be less than 200 characters.' })
    .optional(),
  locationPlace: z.object({ placeId: z.string().min(1) }).optional(),
  visibility: z.enum(['PRIVATE', 'FRIENDS', 'PUBLIC']).optional(),
});

interface NewEventInfoProps {
  onNext: () => void;
  groupName?: string;
  groupEvent?: boolean;
}

export default function NewEventInfo({
  onNext,
  groupName,
  groupEvent,
}: NewEventInfoProps) {
  const { formState, setFormState } = useFormContext();
  const [imageFile, setImageFile] = useState<File | null>(
    formState.imageFile ?? null
  );
  const [focalPoint, setFocalPoint] = useState<FocalPoint | null>(
    formState.imageFocalPoint ?? null
  );

  const handleFocalPointChange = (newFocalPoint: FocalPoint | null) => {
    setFocalPoint(newFocalPoint);
  };

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: formState.title,
      description: formState.description,
      location: formState.location,
      locationPlace: formState.locationPlace,
      visibility: formState.visibility ?? 'PRIVATE',
    },
    mode: 'onChange',
  });

  // Sync form with context when context changes
  useEffect(() => {
    form.reset({
      title: formState.title || '',
      description: formState.description || '',
      location: formState.location || '',
      locationPlace: formState.locationPlace,
      visibility: formState.visibility ?? 'PRIVATE',
    });
  }, [
    formState.title,
    formState.description,
    formState.location,
    formState.locationPlace,
    formState.visibility,
    form,
  ]);

  function onSubmit(data: z.infer<typeof formSchema>) {
    setFormState({
      ...formState,
      ...data,
      visibility: (data.visibility as Visibility) ?? 'PRIVATE',
      imageFile: imageFile ?? undefined,
      imageFocalPoint: focalPoint ?? undefined,
    });
    onNext();
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        <div className='gap-6 flex flex-col'>
          <FormField
            control={form.control}
            name='title'
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  Title
                  <span className='text-destructive align-text-top font-black'>
                    *
                  </span>
                </FormLabel>
                <FormControl>
                  <Input
                    data-test='new-event-title'
                    placeholder='Groupi Party!'
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  The title of your event. (required)
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='description'
            render={({ field }) => (
              <FormItem>
                <FormLabel>Description</FormLabel>
                <FormControl>
                  <Textarea
                    data-test='new-event-description'
                    placeholder='Join us for food and festivities...'
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  A brief description of your event.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <div className='space-y-2'>
            <label className='text-sm font-medium leading-none'>
              Cover Image
            </label>
            <EventImageUpload
              file={imageFile}
              onFileChange={setImageFile}
              focalPoint={focalPoint}
              onFocalPointChange={handleFocalPointChange}
            />
            <p className='text-sm text-muted-foreground'>
              Add an optional cover image for your event.
            </p>
          </div>
          <FormField
            control={form.control}
            name='location'
            render={({ field }) => (
              <FormItem>
                <FormLabel>Location</FormLabel>
                <FormControl>
                  <LocationInput
                    dataTest='new-event-location'
                    value={field.value}
                    name={field.name}
                    onBlur={field.onBlur}
                    ref={field.ref}
                    onLocationChange={(label, place) => {
                      field.onChange(label);
                      form.setValue('locationPlace', place);
                    }}
                  />
                </FormControl>
                <FormDescription>
                  The location where your event is taking place.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          {groupName === undefined ? (
            <FormField
              control={form.control}
              name='visibility'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Event Visibility</FormLabel>
                  <Select
                    onValueChange={field.onChange}
                    defaultValue={field.value || 'PRIVATE'}
                  >
                    <FormControl>
                      <SelectTrigger data-test='new-event-visibility'>
                        <SelectValue placeholder='Select who can discover this event' />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {VISIBILITY_OPTIONS.map(option => (
                        <SelectItem
                          key={option.value}
                          value={option.value}
                          disabled={option.disabled}
                        >
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Control who can discover and join this event.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : groupEvent ? (
            <p className='break-words text-sm text-muted-foreground'>
              Part of <strong className='text-foreground'>{groupName}</strong>.{' '}
              Group membership governs access. External guests start disabled.
            </p>
          ) : (
            <p className='break-words text-sm text-muted-foreground'>
              Shared with{' '}
              <strong className='text-foreground'>{groupName}</strong>. You can
              send invitations after creating the event.
            </p>
          )}
          <div className='flex justify-end'>
            <Button
              data-test='new-event-next-button'
              className='flex items-center gap-1'
              variant={'secondary'}
              type='submit'
            >
              <span>Next</span>
              <Icons.forward className='text-sm' />
            </Button>
          </div>
        </div>
      </form>
    </Form>
  );
}
