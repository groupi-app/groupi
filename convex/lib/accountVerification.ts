import type { Doc } from '../betterAuth/_generated/dataModel';

/** Match the verification formats emitted by the installed auth plugins. */
export function isAccountVerification(
  verification: Doc<'verification'>,
  user: { _id: string; email: string }
): boolean {
  const email = user.email.toLowerCase();
  if (
    ['sign-in', 'email-verification', 'forget-password'].some(
      type => verification.identifier === `${type}-otp-${email}`
    )
  ) {
    return true;
  }
  if (
    (verification.identifier.startsWith('reset-password:') ||
      verification.identifier.startsWith('delete-account-')) &&
    verification.value === user._id
  ) {
    return true;
  }

  let value: unknown;
  try {
    value = JSON.parse(verification.value);
  } catch {
    return false;
  }
  if (!value || typeof value !== 'object') return false;

  // Magic-link tokens store { email, name? } under a random identifier.
  if (
    'email' in value &&
    typeof value.email === 'string' &&
    value.email.toLowerCase() === email
  ) {
    return true;
  }
  // Passkey challenges bind the challenge to a user ID when authenticated.
  return (
    'expectedChallenge' in value &&
    typeof value.expectedChallenge === 'string' &&
    'userData' in value &&
    value.userData !== null &&
    typeof value.userData === 'object' &&
    'id' in value.userData &&
    value.userData.id === user._id
  );
}
