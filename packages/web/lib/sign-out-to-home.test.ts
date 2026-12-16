import { afterEach, expect, it, vi } from 'vitest';
import { signOut } from '@/lib/auth-client';
import { toast } from 'sonner';
import { signOutToHome } from './sign-out-to-home';

vi.mock('@/lib/auth-client', () => ({ signOut: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('waits for successful sign-out before loading the homepage as a new document', async () => {
  const assign = vi.fn();
  vi.stubGlobal('location', { assign });
  const success = { data: { success: true }, error: null } as Awaited<
    ReturnType<typeof signOut>
  >;
  let resolve!: (value: Awaited<ReturnType<typeof signOut>>) => void;
  vi.mocked(signOut).mockReturnValue(new Promise(done => (resolve = done)));

  const pending = signOutToHome();
  expect(assign).not.toHaveBeenCalled();
  resolve(success);
  await pending;

  expect(assign).toHaveBeenCalledExactlyOnceWith('/');
  expect(toast.error).not.toHaveBeenCalled();
});

it('stays on the current page and reports a failed sign-out', async () => {
  const assign = vi.fn();
  vi.stubGlobal('location', { assign });
  vi.mocked(signOut).mockResolvedValue({
    data: null,
    error: { status: 500, statusText: 'Failed to sign out' },
  } as Awaited<ReturnType<typeof signOut>>);

  await signOutToHome();

  expect(assign).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledOnce();
});
