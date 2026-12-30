export type DiscordEventConfig = {
  guildId: string;
  guildName: string;
  admissionEnabled?: boolean;
  roleIds?: string[];
  admissionMode?: 'direct' | 'approval';
  publicationMode?: 'limited' | 'full';
};

export type DiscordEventDraft = Required<DiscordEventConfig> & {
  publicationChosen: boolean;
  audience: 'all' | 'selected';
};

/** Omit config only when the organizer sees the new setup choices. */
export function createDiscordEventDraft(
  config?: DiscordEventConfig
): DiscordEventDraft {
  const roleIds = config?.roleIds ?? [];
  return {
    guildId: config?.guildId ?? '',
    guildName: config?.guildName ?? '',
    admissionEnabled: config?.admissionEnabled ?? !config,
    admissionMode: config?.admissionMode ?? 'direct',
    roleIds,
    audience: roleIds.length ? 'selected' : 'all',
    publicationChosen: config?.publicationMode !== undefined,
    publicationMode:
      config?.publicationMode ??
      (roleIds.length || config?.admissionMode === 'approval'
        ? 'limited'
        : 'full'),
  };
}

/** Only pass roleIds for deliberate edits. Never filter saved IDs by the current Discord role list. */
export function updateDiscordEventDraft(
  draft: DiscordEventDraft,
  change: Partial<DiscordEventConfig> & {
    audience?: DiscordEventDraft['audience'];
  }
): DiscordEventDraft {
  const next = { ...draft, ...change };

  if (next.guildId !== draft.guildId) {
    next.roleIds = [];
    next.audience = 'all';
    next.guildName = change.guildName ?? '';
  } else if (change.audience === 'all') next.roleIds = [];
  else if (change.roleIds) next.audience = 'selected';
  if (change.publicationMode) next.publicationChosen = true;
  if (
    !next.publicationChosen &&
    (next.audience === 'selected' || next.admissionMode === 'approval')
  )
    next.publicationMode = 'limited';
  return next;
}

/** Pass the persisted config on edits. Retry with confirmation.key only after organizer consent. */
export function validateDiscordEventDraft(
  draft: DiscordEventDraft,
  previous?: DiscordEventConfig,
  confirmedKey?: string
) {
  const {
    guildId,
    guildName,
    admissionEnabled,
    admissionMode,
    publicationMode,
    roleIds,
    audience,
  } = draft;
  if (!guildId.trim() || !guildName.trim())
    return { error: 'Choose a Discord server.' };
  if (
    audience === 'selected' &&
    (!roleIds.length || roleIds.some(id => !id.trim()))
  )
    return { error: 'Choose at least one role or select all server members.' };
  if (audience === 'all' && roleIds.length)
    return { error: 'Confirm all server members or choose selected roles.' };
  const config = {
    guildId,
    guildName,
    admissionEnabled,
    admissionMode,
    publicationMode,
    roleIds,
  };

  if (expandsDiscordEventAccess(previous, config)) {
    const key = JSON.stringify([previous, config]);
    if (key !== confirmedKey) {
      const revoked =
        previous?.admissionEnabled && previous.guildId !== guildId
          ? `${previous.guildName} will no longer grant access. `
          : '';
      const who = roleIds.length
        ? `Members of ${guildName} with any selected role`
        : `All members of ${guildName}`;
      const action =
        admissionMode === 'approval' ? 'request to join' : 'join directly';
      return {
        confirmation: {
          key,
          message: `${revoked}${who} can ${action} through the Event link.`,
        },
      };
    }
  }
  return { config };
}

export function expandsDiscordEventAccess(
  previous: DiscordEventConfig | undefined,
  next: DiscordEventConfig
): boolean {
  if (!next.admissionEnabled) return false;
  if (!previous?.admissionEnabled || previous.guildId !== next.guildId)
    return true;
  if (
    previous.admissionMode === 'approval' &&
    next.admissionMode !== 'approval'
  )
    return true;
  const oldRoles = new Set(previous.roleIds);
  return (
    oldRoles.size > 0 &&
    (!next.roleIds?.length || next.roleIds.some(id => !oldRoles.has(id)))
  );
}
