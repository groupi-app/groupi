import { useState, type ReactNode } from 'react';
import { View, TextInput } from 'react-native';
import {
  useToolRouter,
  useToolCommunity as useGroup,
  belongsToOwner,
  type ContentOwnerId,
} from '../content/event-tool-scope';
import type { Id } from 'convex/_generated/dataModel';
import {
  useActionMenu,
  type ActionMenuOption,
} from '@/components/ui/action-menu';
import { ContentCardActions } from '../content/content-card-actions';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { showConfirmDialog } from '@/components/ui/confirm-dialog';
import * as hooks from '@/hooks/use-group-forms';
import { GroupQuestionEditor } from './group-question-editor';
import { GroupQuestionField } from './group-questionnaire';
import { GroupPageControls } from './group-page-controls';
import { GroupToolListItem } from './group-tool-list-item';
type Form = NonNullable<ReturnType<typeof hooks.useForm>>;
type GroupId = ContentOwnerId;
type ToolId = Id<'groupTools'>;
function valueText(value: Form['answers'][string] | undefined) {
  return value === undefined
    ? 'No answer saved'
    : Array.isArray(value)
      ? value.join(', ')
      : typeof value === 'boolean'
        ? value
          ? 'Yes'
          : 'No'
        : String(value);
}
export function OrdinaryFormGate({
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
  const policy = hooks.useFormPolicy(group ? { groupId } : 'skip');
  if (group === undefined) return <Text>Loading Group…</Text>;
  if (!group) return <Text>Current Group membership is required.</Text>;
  if (group.joiningQuestionnaire?.canAccessMemberContent === false)
    return (
      <View className='gap-3'>
        <Text>Complete required onboarding before accessing Group forms.</Text>
        <Button
          accessibilityLabel='Complete required Group onboarding'
          onPress={() => router.push(`/groups/${groupId}/questionnaire`)}
        >
          Complete onboarding
        </Button>
      </View>
    );
  if (policy === undefined) return <Text>Loading forms policy…</Text>;
  if (!policy.enabled && !(management && group.canManageMembers))
    return (
      <Text>
        Forms are disabled. Your own saved history remains available through its
        direct link.
      </Text>
    );
  return <>{children}</>;
}
export function GroupFormsHub({ groupId }: { groupId: GroupId }) {
  return (
    <View className='gap-3'>
      <OrdinaryFormGate groupId={groupId} management>
        <FormsList groupId={groupId} />
      </OrdinaryFormGate>
    </View>
  );
}
function FormsList({ groupId }: { groupId: GroupId }) {
  const router = useToolRouter();
  const [cursor, setCursor] = useState<string | null>(null);
  const page = hooks.useForms({
    groupId,
    paginationOpts: { numItems: 20, cursor },
  });
  const policy = hooks.useFormPolicy({ groupId });
  const group = useGroup(groupId);
  return (
    <View className='gap-3'>
      {policy && !policy.enabled && (
        <Text>
          Forms are disabled. Eligible managers can manage preserved
          configurations.
        </Text>
      )}
      {policy?.enabled &&
      policy.canCreate !== false &&
      (policy.creation === 'MEMBERS' || group?.canManageMembers) ? (
        <Button
          accessibilityLabel='Create form'
          onPress={() => router.push(`/groups/${groupId}/forms/create`)}
        >
          Create form
        </Button>
      ) : null}
      {page === undefined ? (
        <Text>Loading forms…</Text>
      ) : page.page.length === 0 ? (
        <Text>No forms on this page.</Text>
      ) : (
        page.page.map(form => (
          <GroupToolListItem
            key={form._id}
            kind='form'
            href={`/groups/${groupId}/forms/${form._id}`}
            title={form.title}
            enabled={policy?.enabled === true}
            canManage={group?.canManageMembers === true}
          />
        ))
      )}
      <GroupPageControls
        page={page}
        cursor={cursor}
        onPage={setCursor}
        label='Forms'
      />
    </View>
  );
}
export function GroupFormPolicy({ groupId }: { groupId: GroupId }) {
  const policy = hooks.useFormPolicy({ groupId });
  const configure = hooks.useConfigureFormPolicy();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!policy) return <Text>Loading forms policy…</Text>;
  if (!policy.canConfigure)
    return <Text>Only the Group owner can configure forms policy.</Text>;
  async function save(enabled: boolean, creation: 'MANAGERS' | 'MEMBERS') {
    setBusy(true);
    try {
      await configure({ groupId, enabled, creation });
      setMessage('Forms policy saved.');
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not save policy.'
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <View className='gap-3'>
      <Text>
        Owner policy controls ordinary forms, separately from admission and
        joining questionnaires. Disabling forms preserves saved responses.
      </Text>
      <Button
        accessibilityLabel='Enable Group forms'
        accessibilityRole='checkbox'
        accessibilityState={{ checked: policy.enabled, disabled: busy }}
        disabled={busy}
        onPress={() => save(!policy.enabled, policy.creation)}
      >
        {policy.enabled ? 'Forms enabled' : 'Forms disabled'}
      </Button>
      {(['MANAGERS', 'MEMBERS'] as const).map(creation => (
        <Button
          key={creation}
          accessibilityLabel={`Form creation ${creation}`}
          accessibilityRole='radio'
          accessibilityState={{
            checked: policy.creation === creation,
            disabled: busy,
          }}
          disabled={busy}
          onPress={() => save(policy.enabled, creation)}
        >
          {creation === 'MANAGERS'
            ? 'Managers create forms'
            : 'All members create forms'}
        </Button>
      ))}
      {message ? <Text accessibilityRole='alert'>{message}</Text> : null}
    </View>
  );
}
export function GroupOrdinaryFormEditor({
  groupId,
  toolId,
}: {
  groupId: GroupId;
  toolId?: ToolId;
}) {
  return (
    <OrdinaryFormGate groupId={groupId} management>
      <EditorLoader groupId={groupId} toolId={toolId} />
    </OrdinaryFormGate>
  );
}
function EditorLoader({
  groupId,
  toolId,
}: {
  groupId: GroupId;
  toolId?: ToolId;
}) {
  const group = useGroup(groupId);
  const form = hooks.useFormManagement(
    toolId && group?.canManageMembers ? { toolId } : 'skip'
  );
  const policy = hooks.useFormPolicy({ groupId });
  if (toolId && group && !group.canManageMembers)
    return <Text>Current eligible managers can manage this form.</Text>;
  if (!toolId && policy?.canCreate === false)
    return (
      <Text>
        Creating content is unavailable under current Event permissions.
      </Text>
    );
  if (!toolId && policy && !policy.enabled)
    return <Text>Form creation is unavailable while forms are disabled.</Text>;
  if (toolId && !form) return <Text>Loading form…</Text>;
  if (form && !belongsToOwner(form, groupId))
    return <Text>Form belongs to another context.</Text>;
  if (
    form
      ? !form.canManage
      : policy?.creation !== 'MEMBERS' && !group?.canManageMembers
  )
    return <Text>Form management is unavailable under owner policy.</Text>;
  return (
    <FormEditor key={form?.version ?? 'new'} groupId={groupId} form={form} />
  );
}
function FormEditor({
  groupId,
  form,
}: {
  groupId: GroupId;
  form?: NonNullable<ReturnType<typeof hooks.useFormManagement>>;
}) {
  const router = useToolRouter();
  const create = hooks.useCreateForm();
  const configure = hooks.useConfigureForm();
  const remove = hooks.useDeleteForm();
  const [title, setTitle] = useState(form?.title ?? 'New form');
  const [description, setDescription] = useState(form?.description ?? '');
  const [questions, setQuestions] = useState<Form['questions']>(
    form?.questions ?? []
  );
  const [visibility, setVisibility] = useState<'MANAGERS' | 'MEMBERS'>(
    form?.resultsVisibility ?? 'MANAGERS'
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function save() {
    setBusy(true);
    try {
      const data = { title, description, questions };
      if (form) {
        await configure({ toolId: form._id, version: form.version, ...data });
        setMessage('Form saved. Original answered definitions are retained.');
      } else {
        const id = await create({
          groupId,
          ...data,
          resultsVisibility: visibility,
        });
        router.replace(`/groups/${groupId}/forms/${id}`);
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not save form.'
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <View className='gap-3'>
      <TextInput
        accessibilityLabel='Form title'
        editable={!busy}
        value={title}
        onChangeText={setTitle}
      />
      <TextInput
        accessibilityLabel='Form description'
        editable={!busy}
        value={description}
        onChangeText={setDescription}
        multiline
      />
      <Text>Results visibility is fixed at creation.</Text>
      {form ? (
        <Text>
          {visibility === 'MANAGERS'
            ? 'Private to managers'
            : 'Shared with members'}
        </Text>
      ) : (
        (['MANAGERS', 'MEMBERS'] as const).map(mode => (
          <Button
            key={mode}
            disabled={busy}
            accessibilityLabel={`Form results ${mode}`}
            accessibilityRole='radio'
            accessibilityState={{
              checked: visibility === mode,
              disabled: busy,
            }}
            onPress={() => setVisibility(mode)}
          >
            {mode === 'MANAGERS'
              ? 'Private to managers'
              : 'Shared with members'}
          </Button>
        ))
      )}
      <GroupQuestionEditor
        questions={questions}
        onChange={setQuestions}
        disabled={busy}
      />
      <Button
        accessibilityLabel='Save form'
        disabled={busy}
        accessibilityState={{ busy, disabled: busy }}
        onPress={save}
      >
        Save form
      </Button>
      {form ? (
        <Button
          accessibilityLabel='Delete form'
          disabled={busy}
          onPress={() =>
            showConfirmDialog({
              title: 'Delete form?',
              message:
                'This permanently deletes this form and all saved responses and revisions.',
              destructive: true,
              onConfirm: () => {
                setBusy(true);
                void remove({ toolId: form._id })
                  .then(() => router.replace(`/groups/${groupId}/forms`))
                  .catch(error =>
                    setMessage(
                      error instanceof Error
                        ? error.message
                        : 'Could not delete form.'
                    )
                  )
                  .finally(() => setBusy(false));
              },
            })
          }
        >
          Delete form
        </Button>
      ) : null}
      {message ? <Text accessibilityRole='alert'>{message}</Text> : null}
    </View>
  );
}
export function GroupOrdinaryForm({
  groupId,
  toolId,
}: {
  groupId: GroupId;
  toolId: ToolId;
}) {
  return (
    <OrdinaryFormGate groupId={groupId}>
      <AnswerLoader groupId={groupId} toolId={toolId} />
    </OrdinaryFormGate>
  );
}
function AnswerLoader({
  groupId,
  toolId,
}: {
  groupId: GroupId;
  toolId: ToolId;
}) {
  const form = hooks.useForm({ toolId });
  if (!form) return <Text>Loading form…</Text>;
  if (!belongsToOwner(form, groupId))
    return <Text>Form belongs to another context.</Text>;
  return (
    <FormAnswers
      key={`${form.version}-${form.responseRevision}`}
      groupId={groupId}
      form={form}
    />
  );
}
function FormAnswers({ groupId, form }: { groupId: GroupId; form: Form }) {
  const router = useToolRouter();
  const { showActionMenu } = useActionMenu();
  const submit = hooks.useSubmitFormResponse();
  const remove = hooks.useRemoveFormResponse();
  const [answers, setAnswers] = useState(form.answers);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await action();
      setMessage(success);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not save response.'
      );
    } finally {
      setBusy(false);
    }
  }
  const options: ActionMenuOption[] = [];
  if (form.canManage) {
    options.push({
      label: 'Manage form',
      icon: 'settings-outline',
      onPress: () => router.push(`/groups/${groupId}/forms/${form._id}/manage`),
    });
  }
  if (form.canReview) {
    options.push({
      label: 'View responses',
      icon: 'document-text-outline',
      onPress: () =>
        router.push(`/groups/${groupId}/forms/${form._id}/results`),
    });
  }
  if (form.savedVersion !== null) {
    options.push({
      label: 'Remove my response',
      icon: 'trash-outline',
      destructive: true,
      disabled: busy,
      onPress: () =>
        showConfirmDialog({
          title: 'Remove your response?',
          message: 'This deletes your saved response and its history.',
          destructive: true,
          onConfirm: () =>
            void run(() => remove({ toolId: form._id }), 'Response removed.'),
        }),
    });
  }
  return (
    <View className='gap-3'>
      <View className='flex-row items-start justify-between gap-2'>
        <Text className='flex-1' accessibilityRole='header'>
          {form.title}
        </Text>
        {options.length ? (
          <ContentCardActions
            title={form.title}
            onPress={() => showActionMenu({ title: form.title, options })}
          />
        ) : null}
      </View>
      {form.description ? <Text>{form.description}</Text> : null}
      <Text>
        {form.resultsVisibility === 'MANAGERS'
          ? 'Your answers are visible to you and eligible managers.'
          : 'Your answers are visible to eligible members.'}
      </Text>
      {form.questions.map(q => (
        <GroupQuestionField
          key={q.id}
          question={q}
          value={answers[q.id]}
          disabled={busy}
          onChange={value => {
            const next = { ...answers };
            if (value === undefined) delete next[q.id];
            else next[q.id] = value;
            setAnswers(next);
          }}
        />
      ))}
      <Button
        accessibilityLabel='Submit'
        disabled={busy}
        accessibilityState={{ busy, disabled: busy }}
        onPress={() =>
          run(
            () =>
              submit({
                toolId: form._id,
                version: form.version,
                expectedRevision: form.responseRevision,
                answers,
              }),
            'Response submitted.'
          )
        }
      >
        Submit
      </Button>
      {message ? <Text accessibilityRole='alert'>{message}</Text> : null}
    </View>
  );
}
export function GroupOrdinaryFormResults({
  groupId,
  toolId,
}: {
  groupId: GroupId;
  toolId: ToolId;
}) {
  return (
    <OrdinaryFormGate groupId={groupId}>
      <ResultsLoader groupId={groupId} toolId={toolId} />
    </OrdinaryFormGate>
  );
}
function ResultsLoader({
  groupId,
  toolId,
}: {
  groupId: GroupId;
  toolId: ToolId;
}) {
  const form = hooks.useForm({ toolId });
  if (!form) return <Text>Loading result permissions…</Text>;
  if (!belongsToOwner(form, groupId) || !form.canReview)
    return <Text>Results are private to current managers.</Text>;
  return <ResponseRecords toolId={toolId} canManage={form.canManage} />;
}
export function GroupOrdinaryFormHistory({ toolId }: { toolId: ToolId }) {
  return <ResponseRecords toolId={toolId} history />;
}
function ResponseRecords({
  toolId,
  history = false,
  canManage = false,
}: {
  toolId: ToolId;
  history?: boolean;
  canManage?: boolean;
}) {
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const args = { toolId, paginationOpts: { numItems: 20, cursor } };
  const own = hooks.useFormHistory(history ? args : 'skip');
  const results = hooks.useFormResults(history ? 'skip' : args);
  const page = history ? own : results;
  const remove = hooks.useRemoveFormResult();
  const removeOwn = hooks.useRemoveFormResponse();
  return (
    <View className='gap-3'>
      <Text>Saved responses retain their original question definitions.</Text>
      {page === undefined ? (
        <Text>Loading saved responses…</Text>
      ) : page.page.length === 0 ? (
        <Text>No saved responses on this page.</Text>
      ) : (
        page.page.map(record => (
          <View
            key={record._id}
            className='gap-2 rounded-card border border-border p-3'
          >
            <Text>
              {record.personId ? 'Member response' : 'Anonymous response'} ·
              revision {record.revision} · form version {record.version}
            </Text>
            {record.questions.map(q => (
              <Text key={q.id}>
                {q.label}: {valueText(record.answers[q.id])}
              </Text>
            ))}
            <Text>{new Date(record.updatedAt).toLocaleString()}</Text>
            {!history && canManage ? (
              <Button
                accessibilityLabel={`Remove form result ${record._id}`}
                disabled={busy}
                onPress={() =>
                  showConfirmDialog({
                    title: 'Remove result?',
                    message:
                      'This permanently removes the response. Identified response history is also removed.',
                    destructive: true,
                    onConfirm: () => {
                      setBusy(true);
                      void remove({
                        responseId: record._id as Id<'groupFormResponses'>,
                      })
                        .then(() => setMessage('Result removed.'))
                        .catch(error =>
                          setMessage(
                            error instanceof Error
                              ? error.message
                              : 'Could not remove result.'
                          )
                        )
                        .finally(() => setBusy(false));
                    },
                  })
                }
              >
                Remove result
              </Button>
            ) : null}
          </View>
        ))
      )}
      {history && page && page.page.length > 0 ? (
        <Button
          accessibilityLabel='Remove my saved form history'
          disabled={busy}
          onPress={() =>
            showConfirmDialog({
              title: 'Remove your response and history?',
              message:
                'This permanently removes your saved response and all your identified revisions.',
              destructive: true,
              onConfirm: () => {
                setBusy(true);
                void removeOwn({ toolId })
                  .then(() =>
                    setMessage('Your response and history were removed.')
                  )
                  .catch(error =>
                    setMessage(
                      error instanceof Error
                        ? error.message
                        : 'Could not remove history.'
                    )
                  )
                  .finally(() => setBusy(false));
              },
            })
          }
        >
          Remove my response and history
        </Button>
      ) : null}
      <GroupPageControls
        page={page}
        cursor={cursor}
        onPage={setCursor}
        label={history ? 'Form history' : 'Form results'}
      />
      {message ? <Text accessibilityRole='alert'>{message}</Text> : null}
    </View>
  );
}
