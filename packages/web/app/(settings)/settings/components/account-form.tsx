'use client';

import { useFormContext } from 'react-hook-form';
import { Form } from '@/components/ui/form';
import { toast } from 'sonner';
import { useMutation } from 'convex/react';
import { AccountForm as AccountFormType } from './account-form-provider';
import { useUsernameAvailability } from '@groupi/shared/hooks';
import { api } from '@/convex/_generated/api';
import { createContext, useContext } from 'react';
import { useRouter } from 'next/navigation';

const AccountFormContext = createContext<ReturnType<
  typeof useUsernameAvailability
> | null>(null);

export function useAccountUsername() {
  const context = useContext(AccountFormContext);
  if (!context) {
    throw new Error('useAccountUsername must be used within AccountForm');
  }
  return context;
}

export function AccountForm({ children }: { children: React.ReactNode }) {
  const methods = useFormContext<AccountFormType>();
  const router = useRouter();
  const updateUserProfile = useMutation(api.users.mutations.updateUserProfile);

  const availability = useUsernameAvailability(
    api.users.queries.checkUsernameAvailability,
    methods.watch('username') ?? '',
    methods.formState.defaultValues?.username
  );

  const onSubmit = async (data: AccountFormType) => {
    const { username, canSubmit } = availability;
    if (
      !username ||
      !canSubmit ||
      data.username !== methods.getValues('username')
    )
      return;

    try {
      await updateUserProfile({
        username,
        name: data.email, // Using email as name for now
      });

      toast.success('Account settings updated');
      // Refresh router - cookie cache is now only 10 seconds, so updates should appear quickly
      router.refresh();
    } catch (error) {
      if (!availability.handleSaveError(error, username)) {
        toast.error('Could not save account settings. Try again.');
      }
    }
  };

  return (
    <AccountFormContext.Provider value={availability}>
      <Form {...methods}>
        <form id='account-form' onSubmit={methods.handleSubmit(onSubmit)}>
          {children}
        </form>
      </Form>
    </AccountFormContext.Provider>
  );
}
