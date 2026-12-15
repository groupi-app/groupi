/* eslint-disable @typescript-eslint/no-explicit-any */
// Deliberately synthetic boundary data; production components run unchanged.
import React, { useState } from 'react';
import { ConditionRow } from '@/features/addons/authoring/condition-row';
import type { AutomationCondition } from '@/features/addons/model/custom-addon-schema';
import { createRoot } from 'react-dom/client';
import InviteListsSettings from '@/app/(settings)/settings/invite-lists/page';
import { UnifiedInviteDialog } from '@/components/unified-invite-dialog';
import { NavigationGuardProvider } from '@/app/(settings)/settings/components/navigation-guard-context';
import { useInviteDialogStore } from '@/stores/invite-dialog-store';
import { fixture } from './component-convex';

function ConditionFixture() {
  const [condition, setCondition] = useState<AutomationCondition>({
    field: 'first',
    operator: 'equals',
    value: '',
  });
  const [removed, setRemoved] = useState(false);
  return (
    <main className='px-6' data-condition>
      {!removed && (
        <ConditionRow
          condition={condition}
          fieldOptions={[
            { value: 'first', label: 'Initial field', group: 'Fields' },
            {
              value: 'second',
              label:
                'A much longer selected field name to exercise narrow reflow',
              group: 'Fields',
            },
          ]}
          onChange={partial =>
            setCondition(current => ({ ...current, ...partial }))
          }
          onRemove={() => setRemoved(true)}
        />
      )}
    </main>
  );
}
const root = createRoot(document.getElementById('root')!);
let revision = 0;
function mount(mode: 'settings' | 'invite', preserveHistory = false) {
  useInviteDialogStore.setState({
    open: false,
    eventId: null,
    defaultTab: 'link',
  });
  fixture.reset();
  if (!preserveHistory)
    history.replaceState(
      {},
      '',
      mode === 'settings' ? '/settings/invite-lists' : '/event/event'
    );
  const content = (
    <NavigationGuardProvider key={++revision}>
      {mode === 'settings' ? (
        <InviteListsSettings />
      ) : (
        <>
          <button
            onClick={() =>
              useInviteDialogStore.getState().openDialog('event' as any, 'list')
            }
          >
            Open invitation fixture
          </button>
          <UnifiedInviteDialog />
        </>
      )}
    </NavigationGuardProvider>
  );
  root.render(
    (window as any).fixtureBootstrapDefer ? (
      <React.StrictMode>{content}</React.StrictMode>
    ) : (
      content
    )
  );
}
Object.assign(window, {
  componentFixture: {
    fixture,
    mount,
    mountCondition: () => root.render(<ConditionFixture />),
    store: useInviteDialogStore,
  },
});
if (!(window as any).fixtureBootstrapDefer) mount('settings');
