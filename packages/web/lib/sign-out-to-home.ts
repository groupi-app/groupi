'use client';

import { toast } from 'sonner';
import { signOut } from '@/lib/auth-client';

export async function signOutToHome() {
  try {
    const { data, error } = await signOut();
    if (!error && data?.success === true) {
      // A full navigation takes precedence over the authenticated layout's
      // redirect and starts the home route without the previous client state.
      location.assign('/');
      return;
    }
  } catch {
    // Report the same actionable message for a rejected request.
  }
  toast.error('Could not sign out. Try again.');
}
