import { Platform } from 'react-native';
import {
  GLASS,
  GLASS_BLUR_INTENSITY,
  glassBackdrop,
  glassFill,
  glassHairline,
  withAlpha,
} from '../src/theme/glass';

describe('glass theme tokens', () => {
  it('converts hex colours to rgba and leaves other colours alone', () => {
    expect(withAlpha('#00D4FF', 0.5)).toBe('rgba(0, 212, 255, 0.5)');
    expect(withAlpha('#fff', 0.1)).toBe('rgba(255, 255, 255, 0.1)');
    expect(withAlpha('rgba(1, 2, 3, 0.4)', 0.9)).toBe('rgba(1, 2, 3, 0.4)');
    expect(withAlpha('transparent', 0.9)).toBe('transparent');
  });

  it('only makes surfaces see-through on iOS', () => {
    const original = Platform.OS;
    try {
      (Platform as any).OS = 'ios';
      expect(glassFill('#1E1F20')).toBe('rgba(30, 31, 32, 0.9)');
      (Platform as any).OS = 'android';
      expect(glassFill('#1E1F20')).toBe('#1E1F20');
    } finally {
      (Platform as any).OS = original;
    }
  });

  it('derives a hairline from any theme', () => {
    expect(glassHairline({ text: { primary: '#1A1A1A' } })).toBe('rgba(26, 26, 26, 0.1)');
  });

  it('keeps the backdrop wash clear at the top so there is no seam', () => {
    const [top, middle] = glassBackdrop('#00D4FF', '#8A8AFF', true);
    expect(top).toBe('rgba(0, 212, 255, 0)');
    expect(middle).toBe('rgba(0, 212, 255, 0.07)');
  });

  it('defines every variant for both modes', () => {
    const variants = Object.keys(GLASS_BLUR_INTENSITY);
    for (const mode of ['dark', 'light'] as const) {
      expect(Object.keys(GLASS[mode].fallback).sort()).toEqual([...variants].sort());
      expect(Object.keys(GLASS[mode].overlay).sort()).toEqual([...variants].sort());
    }
  });
});
