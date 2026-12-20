import type { ErrorBoundaryProps } from 'expo-router';
import { DetailScreenTemplate } from '@/components/templates/detail-screen-template';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';

export { GroupContentSettingsScreen as default } from '@/components/groups/group-content-settings-screen';

export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <DetailScreenTemplate title='Content settings'>
      <Text accessibilityRole='alert'>
        Could not load Group content settings.
      </Text>
      <Button onPress={retry}>Try again</Button>
    </DetailScreenTemplate>
  );
}
