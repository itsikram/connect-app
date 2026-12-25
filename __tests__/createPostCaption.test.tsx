/// <reference types="jest" />
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockPost = jest.fn();
const mockGet = jest.fn();
const mockPick = jest.fn();
const mockTextCaption = jest.fn();
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { get: (...args: unknown[]) => mockGet(...args), post: (...args: unknown[]) => mockPost(...args) },
}));
jest.mock('../src/services/aiAgentService', () => ({
  generatePostCaption: (...args: unknown[]) => mockTextCaption(...args),
  helpMeWritePost: jest.fn(),
}));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: (...args: unknown[]) => mockPick(...args),
  MediaTypeOptions: { Images: 'Images', Videos: 'Videos' },
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/components/SystemBarsModal', () => {
  const mockReact = require('react');
  return { __esModule: true, default: ({ visible, children }: any) => (visible ? mockReact.createElement('Modal', null, children) : null) };
});
jest.mock('../src/components/KeyboardSafeView', () => ({ __esModule: true, default: 'KeyboardSafeView' }));
jest.mock('../src/components/ProfileImage', () => ({ __esModule: true, default: 'ProfileImage' }));
jest.mock('../src/components/VoiceTextInput', () => ({ __esModule: true, default: 'VoiceTextInput' }));
jest.mock('../src/components/MentionTextInput', () => ({ __esModule: true, default: 'MentionTextInput' }));
jest.mock('../src/components/modern', () => ({ ModernButton: 'ModernButton' }));
jest.mock('../src/contexts/AuthContext', () => {
  const mockReact = require('react');
  return { AuthContext: mockReact.createContext({ user: { profile: { _id: 'me', fullName: 'Rafi' } } }) };
});
jest.mock('../src/contexts/ModernToastContext', () => ({ useModernToast: () => ({ showToast: jest.fn() }) }));
let mockLanguage = 'eng';
jest.mock('../src/contexts/SettingsContext', () => ({ useSettings: () => ({ settings: { language: mockLanguage } }) }));
jest.mock('../src/lib/chatUpload', () => ({ UPLOAD_TIMEOUT_MS: 1000 }));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true }) };
});

import CreatePost from '../src/components/CreatePost';

const forms: Array<Record<string, any[]>> = [];
class FakeForm {
  parts: Record<string, any[]> = {};
  append(name: string, value: any) {
    (this.parts[name] = this.parts[name] || []).push(value);
  }
}
const realFormData = (globalThis as any).FormData;
beforeAll(() => { (globalThis as any).FormData = FakeForm; });
afterAll(() => { (globalThis as any).FormData = realFormData; });

// The first render loads the whole theme, which is slow on a busy PC.
jest.setTimeout(30000);

const photo = (n: number) => ({ uri: `file:///p${n}.jpg`, name: `p${n}.jpg`, mimeType: 'image/jpeg' });
let tree: renderer.ReactTestRenderer;
const open = async (shared: any) => {
  await act(async () => { tree = renderer.create(<CreatePost shared={shared} />); });
};
const button = (label: string | RegExp) =>
  tree.root.findAll(n => typeof n.props.onPress === 'function' &&
    (typeof label === 'string' ? n.props.accessibilityLabel === label || n.props.title === label : label.test(n.props.accessibilityLabel || '')))[0];
const press = async (label: string | RegExp) => act(async () => { await button(label).props.onPress(); });
const field = () => tree.root.findAll(n => (n.type as any) === 'MentionTextInput')[0];
const draft = () => field().props.value;
const words = () => tree.root.findAll(n => typeof n.type === 'string')
  .flatMap(n => n.children.filter(child => typeof child === 'string')).join('\n');

beforeEach(() => {
  forms.length = 0;
  mockLanguage = 'eng';
  mockGet.mockReset().mockResolvedValue({ data: [] });
  mockTextCaption.mockReset();
  mockPick.mockReset();
  mockPost.mockReset().mockImplementation(async (_url: string, form: FakeForm) => {
    forms.push(form.parts);
    return { data: { caption: 'Lake at dusk' } };
  });
});
afterEach(async () => { await act(async () => { tree?.unmount(); }); });

const AI = /^Write a caption from your photos?$/;

test('every photo of the post goes to the AI, also those shared from another app', async () => {
  mockLanguage = 'bn';
  await open({ text: 'with friends', files: [photo(1), photo(2)] });
  await press(AI);
  expect(mockPost.mock.calls[0][0]).toBe('/ai-chat/photo-caption');
  expect(forms[0].photos.map(p => p.uri)).toEqual(['file:///p1.jpg', 'file:///p2.jpg']);
  expect(forms[0].draft).toEqual(['with friends']);
  expect(forms[0].language).toEqual(['bn']);
  expect(draft()).toBe('Lake at dusk');
  await press('Undo AI rewrite');
  expect(draft()).toBe('with friends');
});

test('a removed photo is not described, and at most four are sent', async () => {
  await open({ text: '', files: [1, 2, 3, 4, 5, 6].map(photo) });
  await press('Remove image 1');
  await press(AI);
  expect(forms[0].photos.map(p => p.uri)).toEqual([2, 3, 4, 5].map(n => `file:///p${n}.jpg`));
});

test('photos picked in the composer are sent as files', async () => {
  mockPick.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.jpg' }, { uri: 'file:///b.png', mimeType: 'image/png', fileName: 'b.png' }] });
  await open({ text: '', files: [] });
  expect(button(AI)).toBeUndefined();
  await press('Add Photo');
  expect(mockPick.mock.calls[0][0].base64).toBeFalsy();
  await press(AI);
  expect(forms[0].photos.map(p => [p.uri, p.type])).toEqual([['file:///a.jpg', 'image/jpeg'], ['file:///b.png', 'image/png']]);
});

test('a failure is shown in the composer and the draft stays', async () => {
  await open({ text: 'my own words', files: [photo(1)] });
  mockPost.mockRejectedValueOnce({ response: { status: 429, data: { message: 'AI is busy right now. Try again in a minute.' } } });
  await press(AI);
  expect(draft()).toBe('my own words');
  expect(words()).toContain('AI is busy right now. Try again in a minute.');
  mockPost.mockRejectedValueOnce({ response: { status: 404, data: { message: 'Cannot POST /x' } } });
  await press(AI);
  expect(words()).not.toContain('Cannot POST');
  expect(words()).toContain('AI could not write a caption right now');
  mockPost.mockRejectedValueOnce(new Error('Network Error'));
  await press(AI);
  expect(words()).toContain('Check your internet');
});

test('without a photo a failed caption does not replace the draft either', async () => {
  await open({ text: 'my own words', files: [] });
  mockTextCaption.mockRejectedValueOnce(new Error('org_1 has no credit'));
  const accessory = field().props.rightAccessory;
  await act(async () => { await accessory.props.onPress(); });
  expect(draft()).toBe('my own words');
  expect(words()).toContain('AI could not write a caption right now');
  expect(words()).not.toContain('org_1');
});

test('words typed, or photos changed, while the AI writes are kept', async () => {
  await open({ text: '', files: [photo(1), photo(2)] });
  let answer: (value: any) => void = () => {};
  mockPost.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
  await act(async () => { button(AI).props.onPress(); });
  await act(async () => { field().props.onChangeText('typed'); });
  await act(async () => { answer({ data: { caption: 'Late' } }); });
  expect(draft()).toBe('typed');

  await act(async () => { button(AI).props.onPress(); });
  const { signal } = mockPost.mock.calls[1][2];
  await press('Remove image 1');
  expect(signal.aborted).toBe(true);
  await act(async () => { answer({ data: { caption: 'About the removed photo' } }); });
  expect(draft()).toBe('typed');
  expect(words()).toContain('Your photos changed');
  expect(button(AI).props.disabled).toBe(false);
});

test('the help buttons sit near the caption and apart from Add Photo', async () => {
  const { StyleSheet } = require('react-native');
  await open({ text: '', files: [] });
  expect(StyleSheet.flatten(field().props.style).marginBottom || 0).toBe(0);
  let node: any = button('Help me write');
  while (node && !(StyleSheet.flatten(node.props.style)?.marginBottom)) node = node.parent;
  const { marginTop, marginBottom } = StyleSheet.flatten(node.props.style);
  expect(marginTop).toBeGreaterThanOrEqual(8);
  expect(marginBottom).toBeGreaterThan(marginTop);
});
