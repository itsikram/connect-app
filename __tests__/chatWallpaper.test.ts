import {
  CHAT_THEMES,
  DEFAULT_CONNECT_CHAT_SETTINGS,
  getChatTheme,
  normalizeConnectChatSettings,
  resolveChatWallpaper,
} from '../src/utils/chatThemes';

describe('chat wallpaper', () => {
  const classic = getChatTheme('classic');

  it('gives a chat with nothing chosen the built-in doodle wallpaper', () => {
    expect(resolveChatWallpaper({}, classic, null).type).toBe('default');
    expect(resolveChatWallpaper(DEFAULT_CONNECT_CHAT_SETTINGS, classic, undefined).type).toBe('default');
    expect(resolveChatWallpaper({ wallpaperSource: 'theme' }, classic, 'https://x.test/mine.jpg').type).toBe('default');
  });

  it("keeps a person's own picture ahead of it", () => {
    expect(resolveChatWallpaper({}, classic, 'https://x.test/mine.jpg')).toMatchObject({
      type: 'image',
      value: 'https://x.test/mine.jpg',
    });
    expect(
      resolveChatWallpaper(
        { wallpaperSource: 'custom', customBackground: 'https://x.test/ours.jpg' },
        classic,
        'https://x.test/mine.jpg',
      ),
    ).toMatchObject({ type: 'image', value: 'https://x.test/ours.jpg' });
  });

  it('leaves the other themes their own gradient', () => {
    CHAT_THEMES.filter(theme => theme.id !== 'classic').forEach(theme => {
      const wallpaper = resolveChatWallpaper({ themeId: theme.id }, theme, null);
      expect(wallpaper.type).toBe('gradient');
      expect(wallpaper.value).toEqual(theme.colors.wallpaper);
    });
  });

  it('dims the wallpaper unless the person turned that off, from the first frame', () => {
    expect(DEFAULT_CONNECT_CHAT_SETTINGS.showBackgroundOverlay).toBe(true);
    expect(normalizeConnectChatSettings({}).showBackgroundOverlay).toBe(true);
    expect(normalizeConnectChatSettings({ showBackgroundOverlay: false }).showBackgroundOverlay).toBe(false);
  });
});
