import { formatReadTime, secureReadMs } from '../src/lib/secureReadTime';

const seconds = (text: string, attachment = '') => secureReadMs({ text, attachment }) / 1000;
const words = (count: number) => Array(count).fill('word').join(' ');

describe('secureReadMs', () => {
  it('follows the length of the message', () => {
    expect(seconds('ok')).toBe(5);
    expect(seconds(words(10))).toBe(7);
    expect(seconds(words(50))).toBe(23);
    expect(seconds(words(300))).toBe(123); // the old rule cut this off at 60
  });

  it('gives codes and phone numbers time to be noted down', () => {
    expect(seconds('The code is 482913')).toBeGreaterThan(seconds('The code is ready'));
    expect(seconds('+8801712345678')).toBeCloseTo(11.4);
    expect(seconds('কোড ৪৮২৯১৩')).toBeCloseTo(7);
  });

  it('reads text without spaces by its length, not as one word', () => {
    expect(seconds('a'.repeat(100))).toBeCloseTo(10.44);
    expect(seconds('你好'.repeat(20))).toBeCloseTo(13.4);
  });

  it('adds time to look at a photo, on top of its caption', () => {
    expect(seconds('', 'https://x.test/p.jpg')).toBe(18);
    expect(seconds(words(10), 'https://x.test/p.jpg')).toBe(22);
  });

  it('stays sane for empty and for the longest message the server takes', () => {
    expect(secureReadMs(null)).toBe(5000);
    expect(seconds('word '.repeat(800))).toBeLessThan(6 * 60);
    // One unbroken 4000-character block is the slowest kind of text.
    expect(seconds('你'.repeat(4000))).toBeLessThan(18 * 60);
  });
});

it('formats the time left', () => {
  expect(formatReadTime(4200)).toBe('5s');
  expect(formatReadTime(59000)).toBe('59s');
  expect(formatReadTime(65000)).toBe('1:05');
  expect(formatReadTime(-5)).toBe('0s');
});
