export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 50;
export const USERNAME_TAKEN = 'Username is already taken. Choose another.';
export const USERNAME_RULES =
  'Use 3–50 letters (A–Z), numbers, underscores, or hyphens.';

export function normalizeUsername(value: string) {
  return value.trim().toLowerCase();
}

export function validateUsername(value: string) {
  const trimmed = value.trim();
  if (
    trimmed.length < USERNAME_MIN_LENGTH ||
    trimmed.length > USERNAME_MAX_LENGTH
  ) {
    return { error: 'Username must be between 3 and 50 characters' } as const;
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return {
      error:
        'Username can only contain letters (A–Z), numbers, underscores, and hyphens',
    } as const;
  }
  return { username: normalizeUsername(trimmed) } as const;
}
