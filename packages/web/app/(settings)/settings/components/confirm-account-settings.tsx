'use client';

import { Fragment } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { useFormContext } from 'react-hook-form';
import { Icons } from '@/components/icons';
import { AccountForm } from './account-form-provider';
import { cn } from '@/lib/utils';
import { useAccountUsername } from './account-form';

export function ConfirmAccountSettings({
  shouldFlash,
}: {
  shouldFlash?: boolean;
}) {
  const { formState, reset } = useFormContext<AccountForm>();
  const { canSubmit } = useAccountUsername();

  // Only show if the form has been modified
  if (!formState.isDirty) return null;

  return (
    <Fragment>
      <Card
        className={cn(
          'mx-auto md:left-[175px] fixed z-sticky bottom-20 right-0 left-0 w-full max-w-md transition-colors duration-300',
          shouldFlash && 'ring-2 ring-error'
        )}
      >
        <CardHeader>
          <div className='flex flex-col md:flex-row gap-2 items-center justify-between'>
            <span>You have unsaved changes!</span>
            <div className='flex items-center gap-3 w-full md:w-max'>
              <Button
                type='submit'
                className='grow'
                disabled={
                  !formState.isValid || !canSubmit || formState.isSubmitting
                }
                isLoading={formState.isSubmitting}
                icon={<Icons.save className='size-4' />}
              >
                Save
              </Button>
              <Button
                type='button'
                onClick={() => reset()}
                variant='secondary'
                icon={<Icons.undo className='size-4' />}
              >
                Revert
              </Button>
            </div>
          </div>
        </CardHeader>
      </Card>
    </Fragment>
  );
}
