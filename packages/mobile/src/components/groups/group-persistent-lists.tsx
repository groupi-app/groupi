import { useRef, useState, type ReactNode } from 'react';
import { View, TextInput, Modal, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  useToolRouter,
  useToolCommunity as useGroup,
  belongsToOwner,
  type ContentOwnerId,
} from '../content/event-tool-scope';
import type { Id } from 'convex/_generated/dataModel';
import { ConvexError } from 'convex/values';
import { listEntryRequestId } from '@groupi/shared/utils';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { showConfirmDialog } from '@/components/ui/confirm-dialog';
import { useGlobalUser } from '@/context/global-user-context';
import { useAddEntryAttempt, useBringClaimAttempt } from './list-request-retry';
import * as hooks from '@/hooks/use-group-lists';
import { GroupPageControls } from './group-page-controls';
import { GroupToolListItem } from './group-tool-list-item';
type GroupId = ContentOwnerId;
type ToolId = Id<'groupTools'>;
type List = NonNullable<ReturnType<typeof hooks.useList>>;
type Entry = NonNullable<
  ReturnType<typeof hooks.useListEntries>
>['page'][number];
function message(error: unknown) {
  const data: unknown = error instanceof ConvexError ? error.data : null;
  if (
    data &&
    typeof data === 'object' &&
    'message' in data &&
    typeof data.message === 'string'
  )
    return data.message;
  return error instanceof Error
    ? error.message
    : 'The action could not be saved. Try again.';
}
function ListGate({
  groupId,
  children,
  management = false,
}: {
  groupId: GroupId;
  children: ReactNode;
  management?: boolean;
}) {
  const router = useToolRouter();
  const group = useGroup(groupId);
  const policy = hooks.useListPolicy(group ? { groupId } : 'skip');
  if (group === undefined) return <Text>Loading Group…</Text>;
  if (!group)
    return (
      <Text>
        Current Group membership is required. Use your saved entries link for
        personal recovery.
      </Text>
    );
  if (group.joiningQuestionnaire?.canAccessMemberContent === false)
    return (
      <View className='gap-3'>
        <Text>Complete required onboarding before accessing Group lists.</Text>
        <Button
          accessibilityLabel='Complete required Group onboarding'
          onPress={() => router.push(`/groups/${groupId}/questionnaire`)}
        >
          Complete onboarding
        </Button>
      </View>
    );
  if (policy === undefined) return <Text>Loading lists policy…</Text>;
  if (!policy.enabled && !(management && group.canManageMembers))
    return (
      <Text>
        Lists are disabled. Your own saved entries remain available through
        their direct link.
      </Text>
    );
  return <>{children}</>;
}
export function GroupListsHub({ groupId }: { groupId: GroupId }) {
  return (
    <View className='gap-3'>
      <ListGate groupId={groupId} management>
        <Lists groupId={groupId} />
      </ListGate>
    </View>
  );
}
function Lists({ groupId }: { groupId: GroupId }) {
  const router = useToolRouter();
  const [cursor, setCursor] = useState<string | null>(null);
  const page = hooks.useLists({
    groupId,
    paginationOpts: { numItems: 20, cursor },
  });
  const policy = hooks.useListPolicy({ groupId });
  const group = useGroup(groupId);
  return (
    <View className='gap-3'>
      {policy && !policy.enabled ? (
        <Text>
          Lists are disabled. Eligible managers can manage preserved
          configurations.
        </Text>
      ) : null}
      {policy?.enabled &&
      policy.canCreate !== false &&
      (policy.creation === 'MEMBERS' || group?.canManageMembers) ? (
        <Button
          accessibilityLabel='Create list'
          onPress={() => router.push(`/groups/${groupId}/lists/create`)}
        >
          Create list
        </Button>
      ) : null}
      {page === undefined ? (
        <Text>Loading lists…</Text>
      ) : page.page.length === 0 ? (
        <Text>No lists on this page.</Text>
      ) : (
        page.page.map(list => (
          <GroupToolListItem
            key={list._id}
            kind='list'
            href={`/groups/${groupId}/lists/${list._id}`}
            title={list.title}
            enabled={policy?.enabled === true}
            canManage={group?.canManageMembers === true}
          />
        ))
      )}
      <GroupPageControls
        page={page}
        cursor={cursor}
        onPage={setCursor}
        label='Lists'
      />
    </View>
  );
}
export function GroupListPolicy({ groupId }: { groupId: GroupId }) {
  const policy = hooks.useListPolicy({ groupId });
  const configure = hooks.useConfigureListPolicy();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  if (!policy) return <Text>Loading lists policy…</Text>;
  if (!policy.canConfigure)
    return <Text>Only the Group owner can configure lists policy.</Text>;
  async function save(enabled: boolean, creation: 'MANAGERS' | 'MEMBERS') {
    setBusy(true);
    try {
      await configure({ groupId, enabled, creation });
      setNotice('Lists policy saved.');
    } catch (error) {
      setNotice(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View className='gap-3'>
      <Text>
        Lists {policy.enabled ? 'enabled' : 'disabled'}. Creation:{' '}
        {policy.creation === 'MEMBERS'
          ? 'eligible members'
          : 'eligible managers'}
        . Contributions remain independent of Events and Invite Lists.
      </Text>
      <Button
        disabled={busy}
        accessibilityLabel={
          policy.enabled ? 'Disable Group lists' : 'Enable Group lists'
        }
        onPress={() => save(!policy.enabled, policy.creation)}
      >
        {policy.enabled ? 'Disable' : 'Enable'} lists
      </Button>
      <Button
        disabled={busy}
        accessibilityLabel='Allow eligible members to create lists'
        onPress={() => save(policy.enabled, 'MEMBERS')}
      >
        Allow member creation
      </Button>
      <Button
        disabled={busy}
        accessibilityLabel='Limit list creation to managers'
        onPress={() => save(policy.enabled, 'MANAGERS')}
      >
        Managers create lists
      </Button>
      {notice ? <Text accessibilityRole='alert'>{notice}</Text> : null}
    </View>
  );
}
export function GroupListEditor({
  groupId,
  toolId,
}: {
  groupId: GroupId;
  toolId?: ToolId;
}) {
  return (
    <ListGate groupId={groupId} management={!!toolId}>
      {toolId ? (
        <ExistingEditor groupId={groupId} toolId={toolId} />
      ) : (
        <CreateEditor groupId={groupId} />
      )}
    </ListGate>
  );
}
function CreateEditor({ groupId }: { groupId: GroupId }) {
  const group = useGroup(groupId);
  const policy = hooks.useListPolicy({ groupId });
  if (!group || !policy) return <Text>Loading creation permissions…</Text>;
  if (policy.canCreate === false)
    return (
      <Text>
        Creating content is unavailable under current Event permissions.
      </Text>
    );
  if (policy.creation === 'MANAGERS' && !group.canManageMembers)
    return <Text>Only eligible managers can create lists.</Text>;
  return <Editor groupId={groupId} />;
}
function ExistingEditor({
  groupId,
  toolId,
}: {
  groupId: GroupId;
  toolId: ToolId;
}) {
  const list = hooks.useListManagement({ toolId });
  if (list && !belongsToOwner(list, groupId))
    return <Text>List belongs to another community.</Text>;
  return list ? (
    <Editor key={`${toolId}:${list.version}`} groupId={groupId} list={list} />
  ) : (
    <Text>Loading list settings…</Text>
  );
}
function Editor({ groupId, list }: { groupId: GroupId; list?: List }) {
  const router = useToolRouter();
  const create = hooks.useCreateList(),
    configure = hooks.useConfigureList(),
    remove = hooks.useDeleteList();
  const [title, setTitle] = useState(list?.title ?? '');
  const [description, setDescription] = useState(list?.description ?? '');
  const [visibility, setVisibility] = useState<'MANAGERS' | 'MEMBERS'>(
    list?.resultsVisibility ?? 'MEMBERS'
  );
  const [listType, setListType] = useState<List['listType']>(
    list?.listType ?? 'CHECKLIST'
  );
  const [selectedAddPolicy, setAddPolicy] = useState(list?.addPolicy);
  const addPolicy =
    selectedAddPolicy ??
    (listType === 'BRING' ? 'CREATOR_MANAGERS' : 'PARTICIPANTS');
  const savePending = useRef(false);
  const [completionPolicy, setCompletionPolicy] = useState<
    List['completionPolicy']
  >(list?.completionPolicy ?? 'PARTICIPANTS');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  if (list && !list.canConfigure)
    return <Text>Current eligible manager access is required.</Text>;
  async function save() {
    if (savePending.current || busy || !title.trim()) return;
    savePending.current = true;
    setBusy(true);
    const options = {
      listType,
      addPolicy,
      ...(listType === 'CHECKLIST' ? { completionPolicy } : {}),
    };
    try {
      if (list) {
        await configure({
          toolId: list._id,
          version: list.version,
          title,
          description,
          ...options,
        });
        setNotice('List settings saved.');
      } else {
        const id = await create({
          groupId,
          title,
          description,
          ...options,
          resultsVisibility: visibility,
        });
        router.replace(`/groups/${groupId}/lists/${id}`);
      }
    } catch (error) {
      setNotice(message(error));
    } finally {
      savePending.current = false;
      setBusy(false);
    }
  }
  return (
    <View className='gap-3'>
      <TextInput
        accessibilityLabel='List title'
        maxLength={100}
        className='border border-border rounded-input p-3 text-foreground'
        value={title}
        onChangeText={setTitle}
      />
      <TextInput
        accessibilityLabel='List description'
        maxLength={2000}
        multiline
        className='border border-border rounded-input p-3 text-foreground'
        value={description}
        onChangeText={setDescription}
      />
      <Button
        accessibilityLabel='List settings'
        disabled={busy}
        onPress={() => setSettingsOpen(true)}
      >
        List settings
      </Button>
      <Modal
        visible={settingsOpen}
        animationType='slide'
        onRequestClose={() => setSettingsOpen(false)}
      >
        <SafeAreaView style={{ flex: 1 }}>
          <ScrollView
            contentContainerClassName='gap-3 p-4'
            className='bg-background'
            accessibilityViewIsModal
          >
            <Text accessibilityRole='header'>List settings</Text>
            <Text>List type</Text>
            {listTypes.map(({ value, label }) => (
              <Button
                key={value}
                accessibilityLabel={label}
                variant={listType === value ? 'default' : 'outline'}
                accessibilityState={{ selected: listType === value }}
                disabled={Boolean(
                  list &&
                    value !== list.listType &&
                    (((value === 'BRING') !== (list.listType === 'BRING') &&
                      list.hasEntries) ||
                      (value === 'BRING' && visibility === 'MANAGERS'))
                )}
                onPress={() => {
                  setListType(value);
                  if (value === 'BRING') setVisibility('MEMBERS');
                }}
              >
                {label}
              </Button>
            ))}
            {list && (list.hasEntries || visibility === 'MANAGERS') && (
              <Text className='text-muted-foreground'>
                Create a separate list to switch between Bring and other types
                when this list contains items or has private visibility.
              </Text>
            )}
            <Text>Who can add items?</Text>
            <PolicyOptions value={addPolicy} onChange={setAddPolicy} />
            {listType === 'CHECKLIST' && (
              <>
                <Text>Who can complete items?</Text>
                <PolicyOptions
                  value={completionPolicy}
                  onChange={setCompletionPolicy}
                  completion
                />
              </>
            )}
            {listType !== 'BRING' && (
              <>
                <Text>Entry visibility is fixed at creation.</Text>
                {list ? (
                  <Text>
                    {visibility === 'MEMBERS'
                      ? 'Members see results'
                      : 'Managers see results'}
                  </Text>
                ) : (
                  <>
                    <Button
                      variant={visibility === 'MEMBERS' ? 'default' : 'outline'}
                      accessibilityLabel='List visible to members'
                      accessibilityState={{
                        selected: visibility === 'MEMBERS',
                      }}
                      onPress={() => setVisibility('MEMBERS')}
                    >
                      Members see results
                    </Button>
                    <Button
                      variant={
                        visibility === 'MANAGERS' ? 'default' : 'outline'
                      }
                      accessibilityLabel='List visible to managers'
                      accessibilityState={{
                        selected: visibility === 'MANAGERS',
                      }}
                      onPress={() => setVisibility('MANAGERS')}
                    >
                      Managers see results
                    </Button>
                  </>
                )}
              </>
            )}
            <Button
              accessibilityLabel='Done'
              onPress={() => setSettingsOpen(false)}
            >
              Done
            </Button>
          </ScrollView>
        </SafeAreaView>
      </Modal>
      <Button
        disabled={busy || !title.trim()}
        accessibilityLabel='Save list'
        onPress={save}
      >
        Save list
      </Button>
      {list?.canDelete ? (
        <Button
          disabled={busy}
          variant='destructive'
          accessibilityLabel='Delete list'
          onPress={() =>
            showConfirmDialog({
              title: 'Delete list?',
              message: 'Remove this persistent list and its entries.',
              destructive: true,
              onConfirm: () => {
                setBusy(true);
                void remove({ toolId: list._id })
                  .then(() => router.replace(`/groups/${groupId}/lists`))
                  .catch(error => setNotice(message(error)))
                  .finally(() => setBusy(false));
              },
            })
          }
        >
          Delete list
        </Button>
      ) : null}
      {notice ? <Text accessibilityRole='alert'>{notice}</Text> : null}
    </View>
  );
}
const listTypes = [
  { value: 'SIMPLE', label: 'Simple list' },
  { value: 'CHECKLIST', label: 'Checklist' },
  { value: 'BRING', label: 'Bring list' },
] as const;

function PolicyOptions(
  props:
    | {
        value: List['addPolicy'];
        onChange: (policy: List['addPolicy']) => void;
        completion?: false;
      }
    | {
        value: List['completionPolicy'];
        onChange: (policy: List['completionPolicy']) => void;
        completion: true;
      }
) {
  return (
    <View
      className='gap-2'
      accessibilityLabel={
        props.completion ? 'Completion permission' : 'Adding permission'
      }
    >
      <Button
        variant={props.value === 'PARTICIPANTS' ? 'default' : 'outline'}
        accessibilityState={{ selected: props.value === 'PARTICIPANTS' }}
        onPress={() => props.onChange('PARTICIPANTS')}
      >
        All participants
      </Button>
      {props.completion && (
        <Button
          variant={props.value === 'AUTHORS' ? 'default' : 'outline'}
          accessibilityState={{ selected: props.value === 'AUTHORS' }}
          onPress={() => props.onChange('AUTHORS')}
        >
          Item authors and managers
        </Button>
      )}
      <Button
        variant={props.value === 'CREATOR_MANAGERS' ? 'default' : 'outline'}
        accessibilityState={{ selected: props.value === 'CREATOR_MANAGERS' }}
        onPress={() => props.onChange('CREATOR_MANAGERS')}
      >
        List creator and managers
      </Button>
    </View>
  );
}

export function GroupPersistentList({
  groupId,
  toolId,
}: {
  groupId: GroupId;
  toolId: ToolId;
}) {
  const router = useToolRouter();
  const actorId = useGlobalUser().session?.user.id;
  return (
    <View className='gap-3'>
      <Button
        accessibilityLabel='My saved list entries'
        onPress={() => router.push(`/groups/${groupId}/lists/${toolId}/own`)}
      >
        My saved entries
      </Button>
      <ListGate groupId={groupId}>
        {actorId && (
          <CurrentList
            key={`${actorId}:${toolId}`}
            actorId={actorId}
            groupId={groupId}
            toolId={toolId}
          />
        )}
      </ListGate>
    </View>
  );
}
function CurrentList({
  actorId,
  groupId,
  toolId,
}: {
  actorId: string;
  groupId: GroupId;
  toolId: ToolId;
}) {
  const router = useToolRouter();
  const list = hooks.useList({ toolId });
  const add = hooks.useAddListEntry();
  const [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const requestScope = `${actorId}:${toolId}`;
  const { attempt, begin, clear } = useAddEntryAttempt(requestScope);
  const pending = useRef(false);
  if (!list) return <Text>Loading list…</Text>;
  if (!belongsToOwner(list, groupId))
    return <Text>List belongs to another community.</Text>;
  const bring = list.listType === 'BRING';
  async function submit() {
    if (!list?.canAdd || pending.current) return;
    if (!attempt && (!text.trim() || (bring && !validQuantity(quantity))))
      return;
    pending.current = true;
    const body = begin({
      toolId,
      requestId: listEntryRequestId(),
      text,
      version: list.version,
      ...(bring ? { quantity: Number(quantity) } : {}),
    });
    setBusy(true);
    try {
      const result = await add(body);
      setNotice(
        result.state === 'REMOVED'
          ? 'This request already succeeded; its entry was removed.'
          : 'Entry saved.'
      );
      clear(body);
      setText('');
      setQuantity('1');
    } catch (error) {
      if (!attempt && error instanceof ConvexError) {
        clear(body);
        setNotice(message(error));
      } else {
        setNotice(
          `${message(error)} Retry uses the same saved request. Inspect your entries before starting a new request; requests expire after 24 hours.`
        );
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <View className='gap-3'>
      <Text>{list.title}</Text>
      <Text>{list.description}</Text>
      {list.canConfigure ? (
        <Button
          accessibilityLabel='Manage list'
          onPress={() =>
            router.push(`/groups/${groupId}/lists/${toolId}/manage`)
          }
        >
          Manage configuration
        </Button>
      ) : null}
      {(list.canAdd || attempt) && (
        <>
          <TextInput
            accessibilityLabel='New list entry'
            editable={!attempt && !busy}
            maxLength={2000}
            className='border border-border rounded-input p-3 text-foreground'
            value={attempt?.text ?? text}
            onChangeText={setText}
          />
          {(bring || attempt?.quantity !== undefined) && (
            <QuantityInput
              label='Quantity needed'
              editable={!attempt && !busy}
              value={
                attempt?.quantity !== undefined
                  ? String(attempt.quantity)
                  : quantity
              }
              onChange={setQuantity}
            />
          )}
          <Button
            disabled={
              !list.canAdd ||
              busy ||
              !(attempt?.text ?? text).trim() ||
              (!attempt && bring && !validQuantity(quantity))
            }
            accessibilityLabel={
              attempt ? 'Retry saved list entry' : 'Add list entry'
            }
            onPress={submit}
          >
            {attempt ? 'Retry saved entry' : 'Add entry'}
          </Button>
          {attempt ? (
            <Button
              accessibilityLabel='Start a new list entry after inspection'
              disabled={busy}
              onPress={() =>
                showConfirmDialog({
                  title: 'Start a new request?',
                  message:
                    'Inspect saved entries first. A previous request may have succeeded; using a new request can create a duplicate.',
                  onConfirm: () => {
                    clear(attempt);
                    setNotice(
                      'Enter a new contribution after inspecting saved entries.'
                    );
                  },
                })
              }
            >
              Start new request after inspection
            </Button>
          ) : null}
        </>
      )}
      {notice ? <Text accessibilityRole='alert'>{notice}</Text> : null}
      <Entries toolId={toolId} list={list} claimScope={requestScope} />
    </View>
  );
}
export function GroupOwnListEntries({ toolId }: { toolId: ToolId }) {
  return (
    <View className='gap-3'>
      <Text>My retained entries</Text>
      <Text>
        These are your saved snapshots. Current private configuration is not
        loaded. You may remove your own entries.
      </Text>
      <Entries toolId={toolId} own />
    </View>
  );
}
function Entries({
  toolId,
  list,
  own = false,
  claimScope,
}: {
  toolId: ToolId;
  list?: List;
  own?: boolean;
  claimScope?: string;
}) {
  const [cursor, setCursor] = useState<string | null>(null);
  const args = { toolId, paginationOpts: { numItems: 20, cursor } };
  const ordinary = hooks.useListEntries(own ? 'skip' : args),
    personal = hooks.useOwnListEntries(own ? args : 'skip');
  const page = own ? personal : ordinary;
  const claimResult = hooks.useBringListClaims(
    list?.listType === 'BRING' && page?.page.length
      ? { toolId, entryIds: page.page.map(entry => entry._id) }
      : 'skip'
  );
  const claims =
    claimResult.status === 'success' ? claimResult.data : undefined;
  return (
    <View className='gap-3'>
      {claimResult.status === 'error' && (
        <Text accessibilityRole='alert'>
          Claims are temporarily unavailable. List entries are still visible.
        </Text>
      )}
      {page === undefined ? (
        <Text>Loading entries…</Text>
      ) : page.page.length === 0 ? (
        <Text>No entries on this page.</Text>
      ) : (
        page.page.map(entry => (
          <View
            key={entry._id}
            className='gap-2 border border-border rounded-card p-3'
          >
            <EntryRow
              entry={entry}
              list={list}
              canEdit={!own && entry.canEdit}
              canRemove={entry.canRemove}
            />
            {list?.listType === 'BRING' && claimScope && (
              <BringClaimControls
                requestKey={`${claimScope}:${entry._id}`}
                entry={entry}
                list={list}
                claim={claims?.find(claim => claim.entryId === entry._id)}
              />
            )}
          </View>
        ))
      )}
      <GroupPageControls
        page={page}
        cursor={cursor}
        onPage={setCursor}
        label='List entries'
      />
    </View>
  );
}
function EntryRow({
  entry,
  list,
  canEdit,
  canRemove,
}: {
  entry: Entry;
  list?: List;
  canEdit: boolean;
  canRemove: boolean;
}) {
  const edit = hooks.useEditListEntry(),
    remove = hooks.useRemoveListEntry();
  const complete = hooks.useSetListEntryCompleted();
  const checklist = list?.listType === 'CHECKLIST';
  const bring = list?.listType === 'BRING';
  const [draft, setDraft] = useState<{
    text: string;
    quantity: string;
    baseText: string;
    baseQuantity: number | undefined;
  }>();
  const current = {
    text: entry.text,
    quantity: String(entry.quantity ?? 1),
    baseText: entry.text,
    baseQuantity: entry.quantity,
  };
  const { text, quantity } = draft ?? current;
  const draftConflict =
    draft &&
    (draft.baseText !== entry.text || draft.baseQuantity !== entry.quantity);
  const quantityValid =
    !bring ||
    (validQuantity(quantity) &&
      Number(quantity) >= (entry.claimedQuantity ?? 0));
  const [completionReceipt, setCompletionReceipt] = useState<{
    previousRevision: number;
    completed: boolean;
  }>();
  const confirmedCompletion =
    completionReceipt?.previousRevision === entry.revision
      ? completionReceipt.completed
      : undefined;
  const pending = useRef(false);
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  async function setCompleted() {
    if (
      !list ||
      !checklist ||
      !entry.canComplete ||
      pending.current ||
      busy ||
      confirmedCompletion !== undefined
    )
      return;
    pending.current = true;
    setBusy(true);
    setNotice('');
    try {
      await complete({
        entryId: entry._id,
        version: list.version,
        expectedRevision: entry.revision,
        completed: !entry.completed,
      });
      setCompletionReceipt({
        previousRevision: entry.revision,
        completed: !entry.completed,
      });
    } catch (error) {
      setNotice(message(error));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function save() {
    if (
      !list ||
      !quantityValid ||
      draftConflict ||
      pending.current ||
      busy ||
      confirmedCompletion !== undefined
    )
      return;
    pending.current = true;
    setBusy(true);
    try {
      await edit({
        entryId: entry._id,
        version: list.version,
        expectedRevision: entry.revision,
        text,
        completed: entry.completed,
        ...(bring ? { quantity: Number(quantity) } : {}),
      });
      setDraft(undefined);
      setNotice('Entry saved.');
    } catch (error) {
      setNotice(message(error));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <View className='gap-2'>
      {!list && <Text>{entry.listTitle}</Text>}
      {canEdit ? (
        <>
          <TextInput
            accessibilityLabel={`Edit entry ${entry.text}`}
            editable={!busy}
            value={text}
            maxLength={2000}
            onChangeText={text => setDraft({ ...(draft ?? current), text })}
            className='border border-border rounded-input p-3 text-foreground'
          />
          {bring && (
            <QuantityInput
              label={`Quantity needed for ${entry.text}`}
              editable={!busy}
              value={quantity}
              onChange={quantity =>
                setDraft({ ...(draft ?? current), quantity })
              }
            />
          )}
          {bring && !quantityValid && (
            <Text className='text-error'>
              Enter a quantity from {Math.max(1, entry.claimedQuantity ?? 0)} to
              999.
            </Text>
          )}
          {draftConflict && (
            <>
              <Text accessibilityRole='alert'>
                This item changed while you were editing it.
              </Text>
              <Button disabled={busy} onPress={() => setDraft(undefined)}>
                Use current item
              </Button>
            </>
          )}
          <Button
            disabled={
              busy ||
              Boolean(draftConflict) ||
              confirmedCompletion !== undefined ||
              !text.trim() ||
              !quantityValid
            }
            accessibilityLabel={`Save entry ${entry.text}`}
            onPress={save}
          >
            Save entry
          </Button>
        </>
      ) : (
        <Text>{entry.text}</Text>
      )}
      {checklist &&
        (entry.canComplete ? (
          <Button
            disabled={busy || confirmedCompletion !== undefined}
            role='checkbox'
            accessibilityRole='checkbox'
            accessibilityState={{
              checked: confirmedCompletion ?? entry.completed,
            }}
            accessibilityLabel={`Completed: ${entry.text}`}
            onPress={setCompleted}
          >
            {(confirmedCompletion ?? entry.completed)
              ? 'Completed'
              : 'Mark complete'}
          </Button>
        ) : (
          <Text>{entry.completed ? 'Completed' : 'Not completed'}</Text>
        ))}
      <Text className='text-sm text-muted-foreground'>
        Added by{' '}
        {entry.addedByName ?? (entry.personId ? 'Member' : 'Anonymous')}
      </Text>
      {!list && entry.completed && <Text>Completed</Text>}
      {checklist && entry.completed && (
        <Text className='text-sm text-muted-foreground'>
          Completed by {entry.completedByName ?? 'Anonymous'}
        </Text>
      )}
      {canRemove ? (
        <Button
          disabled={busy}
          accessibilityLabel={`Remove entry ${entry.text}`}
          variant='destructive'
          onPress={() =>
            showConfirmDialog({
              title: 'Remove entry?',
              message: entry.text,
              destructive: true,
              onConfirm: () => {
                setBusy(true);
                void remove({
                  entryId: entry._id,
                  expectedRevision: entry.revision,
                })
                  .then(() => setNotice('Entry removed.'))
                  .catch(error => setNotice(message(error)))
                  .finally(() => setBusy(false));
              },
            })
          }
        >
          Remove entry
        </Button>
      ) : null}
      {notice ? <Text accessibilityRole='alert'>{notice}</Text> : null}
    </View>
  );
}

function validQuantity(value: string) {
  return /^\d{1,3}$/.test(value) && Number(value) >= 1;
}

function QuantityInput({
  label,
  value,
  onChange,
  editable,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  editable: boolean;
}) {
  return (
    <View className='gap-1'>
      <Text>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        editable={editable}
        inputMode='numeric'
        maxLength={3}
        className='border border-border rounded-input p-3 text-foreground'
        value={value}
        onChangeText={onChange}
      />
    </View>
  );
}

function BringClaimControls({
  entry,
  list,
  requestKey,
  claim,
}: {
  entry: Entry;
  list: List;
  requestKey: string;
  claim?: Extract<
    ReturnType<typeof hooks.useBringListClaims>,
    { status: 'success' }
  >['data'][number];
}) {
  const setClaim = hooks.useSetBringListClaim();
  const [acknowledged, setAcknowledged] =
    useState<Awaited<ReturnType<typeof setClaim>>>();
  const { attempt, begin, clear } = useBringClaimAttempt(requestKey);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const pending = useRef(false);
  const revision = claim?.myRevision ?? 0;
  const confirmed =
    acknowledged && acknowledged.revision > revision ? acknowledged : undefined;
  const quantity = confirmed?.quantity ?? claim?.myQuantity ?? 0;
  const total =
    confirmed?.totalClaimed ??
    claim?.totalClaimed ??
    entry.claimedQuantity ??
    0;
  const needed = entry.quantity ?? 1;

  async function change(next: number) {
    if (pending.current || !claim) return;
    const body = begin({
      toolId: list._id,
      entryId: entry._id,
      version: list.version,
      expectedClaimRevision: confirmed?.revision ?? revision,
      quantity: next,
    });
    pending.current = true;
    setBusy(true);
    setNotice('');
    try {
      setAcknowledged(await setClaim(body));
      clear(body);
    } catch (error) {
      if (error instanceof ConvexError) {
        clear(body);
        setNotice(message(error));
      } else {
        setNotice(
          'The claim could not be confirmed. Retry to send the same quantity and revision.'
        );
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <View className='gap-2'>
      <Text accessibilityLiveRegion='polite'>
        {total} of {needed} claimed · {needed - total} needed
      </Text>
      {(claim || confirmed) && (
        <Text accessibilityLiveRegion='polite'>Your claim: {quantity}</Text>
      )}
      {claim && claim.claimants.length > 0 && (
        <Text className='text-sm text-muted-foreground'>
          {claim.claimants
            .map(person => `${person.name} (${person.quantity})`)
            .join(', ')}
          {claim.hasMoreClaimants ? ', and others' : ''}
        </Text>
      )}
      {attempt ? (
        <Button
          accessibilityLabel={`Retry claim for ${entry.text}`}
          disabled={busy || !claim}
          onPress={() => change(attempt.quantity)}
        >
          Retry claim
        </Button>
      ) : claim ? (
        <View className='flex-row flex-wrap gap-2'>
          <Button
            accessibilityLabel={`Claim more ${entry.text}`}
            disabled={busy || !claim || total >= needed}
            onPress={() => change(quantity + 1)}
          >
            {quantity === 0 ? 'Claim one' : 'Claim more'}
          </Button>
          {quantity > 1 && (
            <Button
              accessibilityLabel={`Claim fewer ${entry.text}`}
              disabled={busy || !claim}
              onPress={() => change(quantity - 1)}
            >
              Claim fewer
            </Button>
          )}
          {quantity > 0 && (
            <Button
              accessibilityLabel={`Release claim for ${entry.text}`}
              disabled={busy || !claim}
              onPress={() => change(0)}
            >
              Release
            </Button>
          )}
        </View>
      ) : null}
      {notice && <Text accessibilityRole='alert'>{notice}</Text>}
    </View>
  );
}
