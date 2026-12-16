'use client';

import { useFormContext } from 'react-hook-form';
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormDescription,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { AccountForm } from './account-form-provider';
import { useAccountUsername } from './account-form';

export function UsernameField() {
  const { control, formState } = useFormContext<AccountForm>();
  const { feedback, error } = useAccountUsername();

  return (
    <FormField
      control={control}
      name='username'
      render={({ field }) => (
        <FormItem>
          <FormLabel>Username</FormLabel>
          <FormControl>
            <Input
              {...field}
              placeholder='Enter username'
              value={field.value ?? ''}
              autoCapitalize='none'
              aria-invalid={!!error}
              readOnly={formState.isSubmitting}
              onChange={event => field.onChange(event.target.value)}
            />
          </FormControl>
          <FormDescription
            aria-live='polite'
            className={error ? 'text-error' : undefined}
          >
            {feedback}
          </FormDescription>
        </FormItem>
      )}
    />
  );
}
