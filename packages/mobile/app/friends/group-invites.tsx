import { Redirect } from 'expo-router';

export default function GroupInviteInboxScreen() {
  return (
    <Redirect href={{ pathname: '/groups', params: { tab: 'invited' } }} />
  );
}
