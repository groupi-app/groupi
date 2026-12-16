import type { Doc } from '../betterAuth/_generated/dataModel';

/** Match the verification formats emitted by the installed auth plugins. */
export function isAccountVerification(
  verification: Doc<'verification'>,
  user: { _id: string; email: string }
): boolean {
  const account = verificationAccount(verification);
  return (
    !!account &&
    ('email' in account
      ? account.email === user.email.toLowerCase()
      : account.userId === user._id)
  );
}

export function verificationAccount(
  verification: Pick<Doc<'verification'>, 'identifier' | 'value'>
) {
  const otpEmail =
    /^(?:sign-in|email-verification|forget-password)-otp-(.+)$/.exec(
      verification.identifier
    )?.[1];
  if (otpEmail) return { email: otpEmail };
  if (
    verification.identifier.startsWith('reset-password:') ||
    verification.identifier.startsWith('delete-account-')
  ) {
    return { userId: verification.value };
  }

  let value: unknown;
  try {
    value = JSON.parse(verification.value);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;

  // Magic-link tokens store { email, name? } under a random identifier.
  if ('email' in value && typeof value.email === 'string') {
    return { email: value.email.toLowerCase() };
  }
  // Passkey challenges bind the challenge to a user ID when authenticated.
  if (
    'expectedChallenge' in value &&
    typeof value.expectedChallenge === 'string' &&
    'userData' in value &&
    value.userData !== null &&
    typeof value.userData === 'object' &&
    'id' in value.userData &&
    typeof value.userData.id === 'string'
  )
    return { userId: value.userData.id };
  return null;
}
