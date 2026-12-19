import { Dimensions, PixelRatio } from 'react-native';
import { imageAtWidth, isVideoFileUrl, screenImage, sizedImage } from '../src/lib/imageUrl';
import { getProfileImageSource } from '../src/lib/profileImage';

jest.mock('../src/lib/config', () => ({
  __esModule: true,
  default: { SOCKET_BASE_URL: 'https://onlinestorefrontsigns.com' },
}));

const PHOTO = 'https://onlinestorefrontsigns.com/api/media/drive1/1hlCFdk2YVqIOECXKb0Z8q/photo.jpg';

beforeEach(() => {
  jest.spyOn(PixelRatio, 'get').mockReturnValue(3);
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 390, height: 800, scale: 3, fontScale: 1 });
});
afterEach(() => jest.restoreAllMocks());

test('our uploads get the next size up', () => {
  expect(imageAtWidth(PHOTO, 60)).toBe(`${PHOTO}?w=96`);
  expect(imageAtWidth(PHOTO, 641)).toBe(`${PHOTO}?w=960`);
  expect(imageAtWidth(PHOTO, 9000)).toBe(`${PHOTO}?w=1920`);
  expect(sizedImage(PHOTO, 60)).toBe(`${PHOTO}?w=192`);
  expect(screenImage(PHOTO)).toBe(`${PHOTO}?w=960`);
});

test('sizing twice does not stack', () => {
  expect(imageAtWidth(imageAtWidth(PHOTO, 60), 640)).toBe(`${PHOTO}?w=640`);
});

test('everything else is left alone', () => {
  for (const url of [
    '',
    null,
    undefined,
    'file:///data/photo.jpg',
    'data:image/png;base64,AAAA',
    'https://res.cloudinary.com/x/image/upload/v1/a.jpg',
    'https://lh3.googleusercontent.com/a/abc=s96-c',
    'https://onlinestorefrontsigns.com/api/media/drive1/1hlCFdk2YVqIOECXKb0Z8q/clip.mp4',
    'https://onlinestorefrontsigns.com/api/media/status',
  ]) {
    expect(imageAtWidth(url, 100)).toBe(url);
  }
});

test('video links are told apart from pictures', () => {
  const video = PHOTO.replace('photo.jpg', 'video-1797693623020-funny-452.mp4');
  expect(isVideoFileUrl(video)).toBe(true);
  expect(isVideoFileUrl(`${video}?w=960`)).toBe(true);
  expect(isVideoFileUrl('/uploads/CLIP.MOV#t=1')).toBe(true);
  expect(isVideoFileUrl(PHOTO)).toBe(false);
  expect(isVideoFileUrl('https://x.com/my.mp4.jpg')).toBe(false);
  expect(isVideoFileUrl(null)).toBe(false);
});

test('avatars use a small copy', () => {
  expect(getProfileImageSource(PHOTO, 80)?.uri).toBe(`${PHOTO}?w=192`);
  expect(getProfileImageSource(PHOTO)?.uri).toBe(PHOTO);
});
