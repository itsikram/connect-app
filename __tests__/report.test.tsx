// Reporting comments, stories, videos, messages, profiles and AI answers, and
// blocking the person afterwards or from their profile.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Linking, Text } from 'react-native';

type Call = { url: string; body: any };
const mockCalls: Call[] = [];
let mockAnswer: (call: Call) => any = () => ({ status: 201 });
const mockStatus = { iBlocked: false };
const fail = (status: number, message = 'No') =>
  Object.assign(new Error(String(status)), { response: { status, data: { message } } });
jest.mock('../src/lib/api', () => {
  const post = async (url: string, body: any) => {
    mockCalls.push({ url, body });
    const answer = mockAnswer({ url, body });
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return {
    __esModule: true,
    default: { post },
    connectAPI: {
      blockUser: (connectId: string) => post('/connects/block', { connectId }),
      unblockUser: (connectId: string) => post('/connects/unblock', { connectId }),
      getBlockStatus: async () => ({ status: 200, data: { ...mockStatus } }),
    },
  };
});
jest.mock('../src/utils/cacheManager', () => ({ __esModule: true, default: {} }));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true, currentTheme: 'dark' }) };
});
jest.mock('../src/contexts/ModernToastContext', () => ({ useModernToast: () => ({ showToast: jest.fn() }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}) }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/components/SystemBarsModal', () => ({ children }: any) => children);
jest.mock('../src/components/glass/GlassSheetFill', () => ({
  __esModule: true,
  default: () => null,
  useGlassFillColor: (color: string) => color,
}));

import ProfileSafetyButton from '../src/components/report/ProfileSafetyButton';
import LegalNote from '../src/components/LegalNote';
import { useReport } from '../src/components/report/useReport';
import { sendReport, type ReportTarget } from '../src/lib/reports';

// The first render loads most of React Native, which is slow on a busy PC.
jest.setTimeout(60000);

let tree: renderer.ReactTestRenderer;
const mount = async (node: React.ReactElement) => {
  await act(async () => {
    tree = renderer.create(node);
  });
};
const button = (label: string) =>
  tree.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
const press = (label: string) => act(async () => button(label).props.onPress());
const shown = () => tree.root.findAll((n) => n.type === Text).map((n) => [n.props.children].flat(9).join('')).join('\n');

const COMMENT: ReportTarget = { kind: 'comment', contentId: 'c1', profileId: 'p2', name: 'Rafi', text: ' buy now ' };
const mockBlocked = jest.fn();
let report: ReturnType<typeof useReport>;
const Screen = () => {
  report = useReport({ onBlocked: mockBlocked });
  return <>{report.sheet}</>;
};

beforeEach(() => {
  mockCalls.length = 0;
  mockAnswer = () => ({ status: 201 });
  mockStatus.iBlocked = false;
  mockBlocked.mockClear();
});

test('a comment is reported with what it says, then its author can be blocked', async () => {
  await mount(<Screen />);
  expect(report.isOpen).toBe(false);
  await act(async () => report.open(COMMENT));
  expect(report.isOpen).toBe(true);
  expect(shown()).toContain('Report comment');
  await press('Spam');
  expect(mockCalls).toEqual([
    { url: '/report/content', body: { kind: 'comment', contentId: 'c1', profileId: 'p2', reason: 'Spam', details: 'buy now' } },
  ]);
  expect(shown()).toContain('Thanks for telling us');
  await press('Block Rafi');
  expect(mockCalls[1]).toEqual({ url: '/connects/block', body: { connectId: 'p2' } });
  expect(mockBlocked).toHaveBeenCalledWith('p2');
  expect(shown()).toContain('Rafi is blocked');
  await press('Done');
  expect(report.isOpen).toBe(false);
});

test('a failed report says why and can be tried again', async () => {
  await mount(<Screen />);
  await act(async () => report.open(COMMENT));
  mockAnswer = () => fail(500, 'Server is busy');
  await press('Spam');
  expect(shown()).toContain('Server is busy');
  mockAnswer = () => ({ status: 201 });
  await press('Hate speech');
  expect(shown()).toContain('Thanks for telling us');
});

test('an AI answer has nobody to block', async () => {
  await mount(<Screen />);
  await act(async () => report.open({ kind: 'ai', contentId: 'a1', text: 'Hello' }));
  await press('False information');
  expect(mockCalls[0].body).toMatchObject({ kind: 'ai', contentId: 'a1', details: 'Hello' });
  expect(shown()).toContain('Thanks for telling us');
  expect(shown()).not.toContain('Block');
});

test('a server without content reports gets a report about the person', async () => {
  mockAnswer = ({ url }) => (url === '/report/content' ? fail(404) : { status: 201 });
  await sendReport(COMMENT, 'Spam');
  expect(mockCalls[1]).toEqual({
    url: '/report/profile',
    body: { profileId: 'p2', reason: 'Spam', details: 'comment c1: buy now' },
  });
  await expect(sendReport({ kind: 'ai', text: 'x' }, 'Spam')).rejects.toThrow('404');
});

test('reporting the same thing again is not an error', async () => {
  mockAnswer = () => fail(409);
  await sendReport(COMMENT, 'Spam');
  await sendReport({ kind: 'profile', profileId: 'p2' }, 'Spam');
  expect(mockCalls.map((call) => call.url)).toEqual(['/report/content', '/report/profile']);
});

test('a profile can be reported, blocked and unblocked', async () => {
  await mount(<ProfileSafetyButton profileId="p2" name="Rafi" />);
  await press('Report or block Rafi');
  await press('Block Rafi');
  expect(mockCalls[0]).toEqual({ url: '/connects/block', body: { connectId: 'p2' } });
  await press('Unblock Rafi');
  expect(mockCalls[1]).toEqual({ url: '/connects/unblock', body: { connectId: 'p2' } });
  mockAnswer = () => fail(500, 'Try later');
  await press('Block Rafi');
  expect(shown()).toContain('Try later');
  mockAnswer = () => ({ status: 201 });
  await press('Report profile');
  await press('Impersonation');
  expect(mockCalls[3]).toEqual({ url: '/report/profile', body: { profileId: 'p2', reason: 'Impersonation', details: '' } });
});

test('someone who is blocked already can be unblocked from their profile', async () => {
  mockStatus.iBlocked = true;
  await mount(<ProfileSafetyButton profileId="p2" name="Rafi" />);
  await press('Report or block Rafi');
  expect(button('Unblock Rafi')).toBeTruthy();
});

test('signing up links to the terms and the privacy policy', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  await mount(<LegalNote action="creating an account" />);
  const links = tree.root.findAll((n) => n.type === Text && n.props.accessibilityRole === 'link');
  await act(async () => links.forEach((link) => link.props.onPress()));
  expect(open.mock.calls.flat()).toEqual([
    'https://connect-bd.online/terms-of-service',
    'https://connect-bd.online/privacy-policy',
  ]);
});
