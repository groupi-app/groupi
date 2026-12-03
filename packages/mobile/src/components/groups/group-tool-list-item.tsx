import { View } from 'react-native';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useEventToolScope, useToolRouter } from '../content/event-tool-scope';

export function GroupToolListItem({
  kind,
  href,
  title,
  enabled,
  canManage,
}: {
  kind: 'form' | 'list' | 'poll';
  href: string;
  title: string;
  enabled: boolean;
  canManage: boolean;
}) {
  const router = useToolRouter();
  const eventId = useEventToolScope();
  const manageHref = `${href}/manage`;
  const showManage = enabled && canManage && !eventId;
  const itemButton = (
    <Button
      variant='outline'
      className={showManage ? 'min-w-0 flex-1' : undefined}
      accessibilityLabel={`${enabled ? 'Open' : 'Manage'} ${kind} ${title}`}
      onPress={() => router.push(enabled ? href : manageHref)}
    >
      {showManage ? <Text numberOfLines={1}>{title}</Text> : title}
    </Button>
  );

  return showManage ? (
    <View className='flex-row items-center gap-2'>
      {itemButton}
      <Button
        variant='ghost'
        accessibilityLabel={`Manage ${kind} ${title}`}
        onPress={() => router.push(manageHref)}
      >
        Manage
      </Button>
    </View>
  ) : (
    itemButton
  );
}
