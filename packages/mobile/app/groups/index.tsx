import { View } from 'react-native';
import { router } from 'expo-router';
import { GroupsPanel } from '@/components/groups/groups-panel';
import { BackButton } from '@/components/ui/back-button';
import { SafeAreaView } from '@/components/ui/safe-area-view';
import { Text } from '@/components/ui/text';

export default function GroupsDirectoryScreen() {
  return (
    <SafeAreaView className='flex-1 bg-background'>
      <View className='flex-row items-center gap-3 border-b border-border px-4 py-3'>
        <BackButton
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace('/(tabs)');
          }}
        />
        <Text
          accessibilityRole='header'
          className='text-lg font-semibold text-foreground'
        >
          Groups
        </Text>
      </View>
      <GroupsPanel />
    </SafeAreaView>
  );
}
