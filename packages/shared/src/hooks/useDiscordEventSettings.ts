import { useEffect, useState, useMemo } from 'react';
import {
  createDiscordEventDraft,
  updateDiscordEventDraft,
  validateDiscordEventDraft,
  type DiscordEventConfig,
  type DiscordEventDraft,
} from '../utils/discordEventSettings';

export type DiscordSettingsConfig = DiscordEventConfig & {
  guildIcon?: string | null;
  confirmExpansion?: boolean;
};
type Role = { id: string; name: string };
type ListRoles = (
  guild: Pick<DiscordEventConfig, 'guildId' | 'guildName'>
) => Promise<Role[]>;

function settingsResult(
  draft: DiscordEventDraft,
  previous?: DiscordSettingsConfig,
  key?: string,
  guildIcon?: string | null
) {
  const result = validateDiscordEventDraft(draft, previous, key);
  return {
    ...result,
    config: result.config
      ? {
          ...result.config,
          ...(guildIcon !== undefined ? { guildIcon } : {}),
          ...(key ? { confirmExpansion: true } : {}),
        }
      : undefined,
  };
}

export function createDiscordEventSettingsHooks(useListRoles: () => ListRoles) {
  function useDiscordRoles({ guildId, guildName, roleIds }: DiscordEventDraft) {
    const listRoles = useListRoles();
    const [attempt, setAttempt] = useState(0);
    const request = useMemo(
      () => ({ guildId, guildName, attempt }),
      [guildId, guildName, attempt]
    );
    const [response, setResponse] = useState<{
      request: typeof request;
      roles: Role[] | null;
    }>();
    useEffect(() => {
      let active = true;
      void listRoles({
        guildId: request.guildId,
        guildName: request.guildName,
      }).then(
        roles => {
          if (active) setResponse({ request, roles });
        },
        () => {
          if (active) setResponse({ request, roles: null });
        }
      );
      return () => {
        active = false;
      };
    }, [request, listRoles]);
    const roles = response?.request === request ? response.roles : undefined;
    const options = roles
      ? [
          ...roles,
          ...roleIds
            .filter(id => !roles.some(r => r.id === id))
            .map(id => ({ id, name: 'Unavailable role' })),
        ]
      : [];
    return { roles, options, retry: () => setAttempt(value => value + 1) };
  }
  function useDiscordSettings(
    initial?: DiscordSettingsConfig,
    previous?: DiscordSettingsConfig,
    onChange?: (config: DiscordSettingsConfig) => void
  ) {
    const [draft, setDraft] = useState(() =>
      createDiscordEventDraft(initial?.guildId ? initial : undefined)
    );
    const [icon, setIcon] = useState(initial?.guildIcon);
    const [confirmed, setConfirmed] = useState(() =>
      initial?.confirmExpansion
        ? validateDiscordEventDraft(draft, previous).confirmation?.key
        : undefined
    );
    const result = settingsResult(draft, previous, confirmed, icon);
    function commit(next: DiscordEventDraft, key?: string, guildIcon = icon) {
      setDraft(next);
      setConfirmed(key);
      setIcon(guildIcon);
      onChange?.(
        settingsResult(next, previous, key, guildIcon).config ?? {
          guildId: '',
          guildName: '',
        }
      );
    }
    function change(patch: Parameters<typeof updateDiscordEventDraft>[1]) {
      commit(updateDiscordEventDraft(draft, patch));
    }
    return { draft, result, commit, change };
  }
  return { useDiscordRoles, useDiscordSettings };
}
