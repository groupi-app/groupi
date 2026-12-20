import { createHash } from 'node:crypto';

export function setupPrefix(checkout) {
  return 'setup/' + createHash('sha256').update(checkout).digest('hex');
}
