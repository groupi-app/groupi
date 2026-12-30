import { createDiscordEventAdmissionHooks } from '@groupi/shared/hooks';
import { api } from 'convex/_generated/api';
import { useQuery, useAction } from 'convex/react';

export const { useDiscordEventAdmission } = createDiscordEventAdmissionHooks(
  api,
  { useQuery, useAction }
);
