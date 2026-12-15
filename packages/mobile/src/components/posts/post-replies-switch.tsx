import { View } from 'react-native';
import { Switch } from '@/components/ui/switch';
import { Text } from '@/components/ui/text';

export function PostRepliesSwitch({
  repliesDisabled,
  disabled,
  onChange,
}: {
  repliesDisabled: boolean;
  disabled: boolean;
  onChange: (repliesDisabled: boolean) => void;
}) {
  return (
    <View className='flex-row items-center justify-between gap-3 border-t border-border px-4 py-3'>
      <Text className='flex-1 text-sm text-foreground'>Allow replies</Text>
      <Switch
        accessibilityLabel='Allow replies'
        checked={!repliesDisabled}
        disabled={disabled}
        onCheckedChange={allowed => onChange(!allowed)}
      />
    </View>
  );
}
