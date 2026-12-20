import { useState, useCallback, useRef } from 'react';
import { View } from 'react-native';
import { Text } from '@/components/ui/text';
import { SafeAreaView } from '@/components/ui/safe-area-view';
import { BackButton } from '@/components/ui/back-button';
import { Button } from '@/components/ui/button';
import { router } from 'expo-router';
import type { Id } from 'convex/_generated/dataModel';
import Animated, {
  SlideInRight,
  SlideInLeft,
  SlideOutLeft,
  SlideOutRight,
} from 'react-native-reanimated';

import {
  CreateEventProvider,
  useCreateEventForm,
} from '@/context/create-event-context';
import { StepIndicator } from '@/components/create-event/step-indicator';
import { EventInfoStep } from '@/components/create-event/event-info-step';
import { DateTypeStep } from '@/components/create-event/date-type-step';
import { SingleDateStep } from '@/components/create-event/single-date-step';
import { MultiDateStep } from '@/components/create-event/multi-date-step';
import { PermissionsStep } from '@/components/create-event/permissions-step';
import { AddonsStep } from '@/components/create-event/addons-step';
import { ReviewStep } from '@/components/create-event/review-step';

type Step =
  | 'info'
  | 'date-type'
  | 'single-date'
  | 'multi-date'
  | 'permissions'
  | 'add-ons'
  | 'review';

const STEP_ORDER: Record<Step, number> = {
  info: 0,
  'date-type': 1,
  'single-date': 2,
  'multi-date': 2,
  permissions: 3,
  'add-ons': 4,
  review: 5,
};

const STEP_TITLES: Record<Step, string> = {
  info: 'Details',
  'date-type': 'Date',
  'single-date': 'Date & Time',
  'multi-date': 'Date Options',
  permissions: 'Permissions',
  'add-ons': 'Add-ons',
  review: 'Review',
};

const ANIMATION_DURATION = 250;

interface CreateEventWizardProps {
  group?: {
    id: Id<'groups'>;
    name: string;
    canShare?: boolean;
    canCreateGroupEvent?: boolean;
  };
  onExit?: () => void;
}

function WizardContent({ group, onExit }: CreateEventWizardProps) {
  const { formState, updateFormState } = useCreateEventForm();
  const [step, setStep] = useState<Step>('info');
  const [category, setCategory] = useState<'INDEPENDENT' | 'GROUP'>(
    group?.canShare === false ? 'GROUP' : 'INDEPENDENT'
  );
  const [direction, setDirection] = useState<1 | -1>(1);
  const pendingStepRef = useRef<Step | null>(null);

  // Two-phase transition: update direction first so the current Animated.View
  // picks up the new exiting animation, then change the step on the next frame
  // so reanimated unmounts with the correct exit direction.
  const goToStep = useCallback(
    (newStep: Step) => {
      if (pendingStepRef.current !== null) return; // prevent double-tap
      const currentOrder = STEP_ORDER[step];
      const newOrder = STEP_ORDER[newStep];
      setDirection(newOrder > currentOrder ? 1 : -1);
      pendingStepRef.current = newStep;
      requestAnimationFrame(() => {
        if (pendingStepRef.current !== null) {
          setStep(pendingStepRef.current);
          pendingStepRef.current = null;
        }
      });
    },
    [step]
  );

  function handleInfoNext() {
    goToStep('date-type');
  }

  function handleSelectSingle() {
    updateFormState({ dateType: 'single' });
    goToStep('single-date');
  }

  function handleSelectMulti() {
    updateFormState({ dateType: 'multi' });
    goToStep('multi-date');
  }

  function handleDateTypeBack() {
    goToStep('info');
  }

  function handleDateNext() {
    goToStep('permissions');
  }

  function handleDecideLater() {
    updateFormState({
      dateType: 'undecided',
      singleEndDate: undefined,
      hasEndTime: false,
      dateOptions: [],
    });
    handleDateNext();
  }

  function handleDateBack() {
    goToStep('date-type');
  }

  function handlePermissionsBack() {
    switch (formState.dateType) {
      case 'undecided':
        return goToStep('date-type');
      case 'multi':
        return goToStep('multi-date');
      case 'single':
        return goToStep('single-date');
    }
  }

  function handlePermissionsNext() {
    goToStep('add-ons');
  }

  function handleAddonsBack() {
    goToStep('permissions');
  }

  function handleAddonsNext() {
    goToStep('review');
  }

  const entering =
    direction === 1
      ? SlideInRight.duration(ANIMATION_DURATION)
      : SlideInLeft.duration(ANIMATION_DURATION);

  const exiting =
    direction === 1
      ? SlideOutLeft.duration(ANIMATION_DURATION)
      : SlideOutRight.duration(ANIMATION_DURATION);

  return (
    <SafeAreaView className='flex-1 bg-background'>
      {/* Header */}
      <View className='flex-row items-center justify-between border-b border-border px-4 py-3'>
        <BackButton
          onPress={() => {
            if (step === 'info') {
              if (onExit) onExit();
              else router.back();
            } else if (step === 'date-type') {
              handleDateTypeBack();
            } else if (step === 'single-date' || step === 'multi-date') {
              handleDateBack();
            } else if (step === 'permissions') {
              handlePermissionsBack();
            } else if (step === 'add-ons') {
              handleAddonsBack();
            } else if (step === 'review') {
              goToStep('add-ons');
            }
          }}
        />
        <Text className='text-lg font-semibold text-foreground'>
          {STEP_TITLES[step]}
        </Text>
        <View className='w-10' />
      </View>

      {/* Step indicator */}
      <StepIndicator totalSteps={6} currentStep={STEP_ORDER[step]} />

      {/* Step content */}
      <Animated.View
        key={step}
        entering={entering}
        exiting={exiting}
        className='flex-1'
      >
        {step === 'info' ? (
          <View className='flex-1'>
            {group?.canShare && group.canCreateGroupEvent ? (
              <View className='gap-2 px-4 pt-4'>
                <Text className='font-semibold text-foreground'>
                  Event type
                </Text>
                <View className='flex-row flex-wrap gap-2'>
                  <Button
                    accessibilityLabel='Independent Event'
                    accessibilityState={{
                      selected: category === 'INDEPENDENT',
                    }}
                    variant={category === 'INDEPENDENT' ? 'default' : 'outline'}
                    onPress={() => setCategory('INDEPENDENT')}
                  >
                    Independent Event
                  </Button>
                  <Button
                    accessibilityLabel='Group Event'
                    accessibilityState={{ selected: category === 'GROUP' }}
                    variant={category === 'GROUP' ? 'default' : 'outline'}
                    onPress={() => setCategory('GROUP')}
                  >
                    Group Event
                  </Button>
                </View>
              </View>
            ) : null}
            <EventInfoStep
              onNext={handleInfoNext}
              groupName={group?.name}
              groupCategory={category}
            />
          </View>
        ) : step === 'date-type' ? (
          <DateTypeStep
            onSelectSingle={handleSelectSingle}
            onSelectMulti={handleSelectMulti}
            onBack={handleDateTypeBack}
            onDecideLater={group ? handleDecideLater : undefined}
          />
        ) : step === 'single-date' ? (
          <SingleDateStep onNext={handleDateNext} onBack={handleDateBack} />
        ) : step === 'multi-date' ? (
          <MultiDateStep onNext={handleDateNext} onBack={handleDateBack} />
        ) : step === 'permissions' ? (
          <PermissionsStep
            onNext={handlePermissionsNext}
            onBack={handlePermissionsBack}
          />
        ) : step === 'add-ons' ? (
          <AddonsStep
            isGroupEvent={category === 'GROUP'}
            onNext={handleAddonsNext}
            onBack={handleAddonsBack}
          />
        ) : (
          <ReviewStep
            onBack={() => goToStep('add-ons')}
            group={group}
            category={category}
          />
        )}
      </Animated.View>
    </SafeAreaView>
  );
}

export function CreateEventWizard(props: CreateEventWizardProps) {
  return (
    <CreateEventProvider>
      <WizardContent {...props} />
    </CreateEventProvider>
  );
}
