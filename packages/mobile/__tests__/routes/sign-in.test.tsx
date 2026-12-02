import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  passkeySignIn: vi.fn(),
  requestSignIn: vi.fn(),
  verifyOtp: vi.fn(),
  state: [] as Array<{ value: unknown }>,
  stateIndex: 0,
  replace: vi.fn(),
}));

vi.mock('react', async importOriginal => {
  const actual = (await importOriginal()) as typeof import('react');
  return {
    ...actual,
    useEffect: vi.fn(),
    useRef: <T,>(initial: T) => ({ current: initial }),
    useState: <T,>(initial: T) => {
      const state = (mocks.state[mocks.stateIndex++] ??= { value: initial });
      return [state.value, (value: T) => (state.value = value)];
    },
  };
});
vi.mock('expo-router', () => ({
  router: { replace: mocks.replace },
  useLocalSearchParams: () => ({ returnTo: '/settings/account' }),
}));
vi.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: vi.fn() }));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Path: 'Path',
}));
vi.mock('../../src/components/atoms/logo-sticker', () => ({
  LogoSticker: 'LogoSticker',
}));
vi.mock('../../src/components/ui/text', () => ({ Text: 'Text' }));
vi.mock('../../src/lib/native-auth-actions', () => ({
  requestNativeSignIn: mocks.requestSignIn,
  signInWithNativeSocial: vi.fn(),
  verifyNativeEmailOtp: mocks.verifyOtp,
}));
vi.mock('../../src/lib/native-passkey-client', () => ({
  isNativePasskeyAvailable: () => true,
}));
vi.mock('../../src/lib/auth-client', () => ({
  authClient: { signIn: { passkey: mocks.passkeySignIn } },
}));
vi.mock('uniwind', () => ({ useCSSVariable: () => '#111827' }));

import SignInScreen from '../../app/(auth)/sign-in';

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [
    node,
    ...Children.toArray(node.props.children as ReactNode).flatMap(child =>
      elements(child)
    ),
  ];
}

function renderSignIn() {
  mocks.stateIndex = 0;
  return elements(SignInScreen());
}

describe('native sign-in', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.state.length = 0;
    mocks.passkeySignIn.mockResolvedValue({ data: { user: {} } });
  });

  afterEach(() => vi.useRealTimers());

  it('offers passkey sign-in and returns to the requested screen', async () => {
    const tree = renderSignIn();
    const button = tree.find(
      element => element.props.accessibilityLabel === 'Continue with a passkey'
    );

    expect(button).toBeDefined();
    await (button?.props.onPress as () => Promise<void>)();

    expect(mocks.passkeySignIn).toHaveBeenCalledOnce();
    expect(mocks.replace).toHaveBeenCalledWith('/settings/account');
  });

  it('places passkey after the social sign-in options', () => {
    const labels = renderSignIn()
      .map(element => element.props.accessibilityLabel)
      .filter((label): label is string => typeof label === 'string');

    expect(labels).toEqual([
      'Continue with Discord',
      'Continue with Google',
      'Continue with a passkey',
    ]);
  });

  it('submits the sixth digit once and returns to the requested screen', async () => {
    vi.useFakeTimers();
    mocks.requestSignIn.mockResolvedValue({
      success: true,
      email: 'person@example.com',
    });
    mocks.verifyOtp.mockResolvedValue({ success: true });

    const identifier = renderSignIn().find(
      element => element.props.placeholder === 'Enter your email or username'
    );
    (identifier?.props.onChangeText as (text: string) => void)('person');
    const sendCode = renderSignIn().find(element =>
      Children.toArray(element.props.children as ReactNode).some(
        child =>
          isValidElement<{ children: ReactNode }>(child) &&
          child.props.children === 'Continue with email'
      )
    );
    await (sendCode?.props.onPress as () => Promise<void>)();

    const codeInput = renderSignIn().find(
      element => element.props.placeholder === '000000'
    );
    const enterCode = codeInput?.props.onChangeText as (text: string) => void;
    enterCode('12345');
    expect(mocks.verifyOtp).not.toHaveBeenCalled();

    enterCode('123456');
    enterCode('123456');
    expect(mocks.verifyOtp).toHaveBeenCalledExactlyOnceWith(
      'person@example.com',
      '123456'
    );
    await vi.runAllTimersAsync();
    expect(mocks.replace).toHaveBeenCalledWith('/settings/account');
  });
});
