import { View, TextInput } from 'react-native';
import type {
  ApplicationAnswers,
  ApplicationQuestion,
} from '@groupi/shared/hooks';
import { Text } from '@/components/ui/text';
import { Button } from '@/components/ui/button';

export function ApplicationFields({
  questions,
  answers,
  setDraft,
  disabled,
}: {
  questions: ApplicationQuestion[];
  answers: ApplicationAnswers;
  setDraft: (answers: ApplicationAnswers) => void;
  disabled: boolean;
}) {
  return (
    <>
      {questions.map(question => (
        <View key={question.id} className='gap-2'>
          <Text>
            {question.label}
            {question.required ? ' (required)' : ''}
          </Text>
          {question.type === 'YES_NO' ||
          ['MULTIPLE_CHOICE', 'DROPDOWN', 'CHECKBOXES'].includes(
            question.type
          ) ? (
            (question.type === 'YES_NO'
              ? ['Yes', 'No']
              : (question.options ?? [])
            ).map(option => {
              const value =
                question.type === 'YES_NO' ? option === 'Yes' : option;
              const checked =
                question.type === 'CHECKBOXES'
                  ? Array.isArray(answers[question.id]) &&
                    (answers[question.id] as string[]).includes(option)
                  : answers[question.id] === value;
              return (
                <Button
                  key={option}
                  variant={checked ? 'default' : 'outline'}
                  accessibilityLabel={`${question.label}: ${option}`}
                  accessibilityRole={
                    question.type === 'CHECKBOXES' ? 'checkbox' : 'radio'
                  }
                  accessibilityState={{ checked }}
                  disabled={disabled}
                  onPress={() =>
                    setDraft({
                      ...answers,
                      [question.id]:
                        question.type === 'CHECKBOXES'
                          ? checked
                            ? (answers[question.id] as string[]).filter(
                                v => v !== option
                              )
                            : [
                                ...(Array.isArray(answers[question.id])
                                  ? (answers[question.id] as string[])
                                  : []),
                                option,
                              ]
                          : value,
                    })
                  }
                >
                  {option}
                </Button>
              );
            })
          ) : (
            <TextInput
              accessibilityLabel={question.label}
              className='rounded-input border border-border p-3 text-foreground'
              multiline={question.type === 'LONG_ANSWER'}
              keyboardType={question.type === 'NUMBER' ? 'numeric' : 'default'}
              editable={!disabled}
              value={String(answers[question.id] ?? '')}
              onChangeText={value => {
                const next = { ...answers };
                if (value === '') delete next[question.id];
                else
                  next[question.id] =
                    question.type === 'NUMBER' ? Number(value) : value;
                setDraft(next);
              }}
            />
          )}
        </View>
      ))}
    </>
  );
}
