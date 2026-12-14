export const colors = {
  // Connect cyan, from the logo. The full scale, light to dark:
  // #E9F9FD #CBF1FA #9BE6F6 #58D8F0 #12C8EA #06ACCE #0790B0 #057A97 #075F78 #0A465A #062D3B
  primary: '#12C8EA',
  primaryLight: '#58D8F0',
  primaryDark: '#0790B0',
  
  // Secondary colors
  secondary: '#075F78',
  secondaryLight: '#06ACCE',
  secondaryDark: '#0A465A',

  // Modern input colors
  inputBackground: '#2F4047',
  
  // Neutral colors
  white: '#FFFFFF',
  black: '#000000',
  gray: {
    50: '#F7FAFB',
    100: '#EEF4F6',
    200: '#E1EAEE',
    300: '#CDD7DA',
    400: '#C1CDD2',
    500: '#A3B5BD',
    600: '#83969E',
    700: '#586a71',
    800: '#3A4F58',
    900: '#172023',
  },
  
  // Modern Status colors
  success: '#00C851',
  warning: '#FF8800',
  error: '#FF4444',
  info: '#0790B0',
  
  // Modern Background colors
  background: {
    light: '#f2f6f8',
    dark: '#080B0D',
    secondary: '#12191c',
    tertiary: '#182023',
  },

  // Modern Text colors
  text: {
    primary: '#E0EAEE',
    secondary: '#A8B9C0',
    light: '#FFFFFF',
    muted: '#83969E',
  },
  
  // Modern Border colors
  border: {
    light: '#E1EAEE',
    dark: '#26343A',
    card: '#26343A',
  },

  // Modern Card colors
  card: {
    background: '#192225',
    border: '#26343A',
    hover: '#222F34',
  },

  // Modern Profile colors
  profile: {
    background: '#1e282c',
  },
} as const;

// Theme definitions
export const themes = {
  light: {
    // Deeper brand cyan: 5:1 as text on white and with white text on it
    // (the dark theme's #12C8EA is only 2:1 against white).
    primary: '#057A97',
    onPrimary: '#FFFFFF',
    secondary: '#075F78',
    background: {
      primary: '#FFFFFF',
      secondary: '#F7FAFB',
      tertiary: '#EFF4F6',
    },
    surface: {
      primary: '#FFFFFF',
      secondary: '#F7FAFB',
      elevated: '#FFFFFF',
      header: '#FFFFFF', // Header background color for light mode
    },
    text: {
      primary: '#151C1F',
      secondary: '#5F6368',
      tertiary: '#6B7280',
      inverse: '#FFFFFF',
    },
    border: {
      primary: '#E5EDF0',
      secondary: '#D8DFE2',
      tertiary: '#EFF4F6',
      focus: '#057A97',
      subtle: 'rgba(0, 0, 0, 0.05)',
      muted: 'rgba(0, 0, 0, 0.1)',
      strong: 'rgba(0, 0, 0, 0.2)',
    },
    status: {
      success: '#15803D',
      warning: '#B45309',
      error: '#DC2626',
      info: '#057A97',
    },
    gray: {
      50: '#F7FAFB',
      100: '#EFF4F6',
      200: '#E5EDF0',
      300: '#D8DFE2',
      400: '#BDC1C6',
      500: '#9AA0A6',
      600: '#80868B',
      700: '#5F6368',
      800: '#33454C',
      900: '#1b2529',
    },
  },
  dark: {
    primary: '#12C8EA',
    onPrimary: '#001014',
    secondary: '#06ACCE',
    background: {
      primary: '#080B0D',
      secondary: '#12191c',
      tertiary: '#182023',
    },
    surface: {
      primary: '#192225',
      secondary: '#1e282c',
      elevated: '#222F34',
      header: '#192225', // Header background color for dark mode
    },
    text: {
      primary: '#E0EAEE',
      secondary: '#A8B9C0',
      tertiary: '#83969E',
      inverse: '#151C1F',
    },
    border: {
      primary: '#26343A',
      secondary: '#2F4047',
      tertiary: '#3A4F58',
      focus: '#12C8EA',
      subtle: 'rgba(255, 255, 255, 0.05)',
      muted: 'rgba(255, 255, 255, 0.1)',
      strong: 'rgba(255, 255, 255, 0.2)',
    },
    status: {
      success: '#00C851',
      warning: '#FF8800',
      error: '#FF4444',
      info: '#0790B0',
    },
    gray: {
      50: '#1b2529',
      100: '#33454C',
      200: '#5F6368',
      300: '#80868B',
      400: '#9AA0A6',
      500: '#BDC1C6',
      600: '#D8DFE2',
      700: '#E5EDF0',
      800: '#EFF4F6',
      900: '#F7FAFB',
    },
  },
  blue: {
    primary: '#1565C0',
    onPrimary: '#FFFFFF',
    secondary: '#42A5F5',
    background: {
      primary: '#F5F9FF',
      secondary: '#EDF4FD',
      tertiary: '#E3EEFB',
    },
    surface: {
      primary: '#FFFFFF',
      secondary: '#F5F9FF',
      elevated: '#E3F2FD',
      header: '#FFFFFF', // Header background color for blue theme
    },
    text: {
      primary: '#0F172A',
      secondary: '#334155',
      tertiary: '#64748B',
      inverse: '#FFFFFF',
    },
    border: {
      primary: '#BBDEFB',
      secondary: '#90CAF9',
      tertiary: '#E3F2FD',
      focus: '#1565C0',
      subtle: 'rgba(25, 118, 210, 0.05)',
      muted: 'rgba(25, 118, 210, 0.1)',
      strong: 'rgba(25, 118, 210, 0.2)',
    },
    status: {
      success: '#2E7D32',
      warning: '#F57C00',
      error: '#D32F2F',
      info: '#1976D2',
    },
    gray: {
      50: '#F5F9FF',
      100: '#E3F2FD',
      200: '#BBDEFB',
      300: '#90CAF9',
      400: '#64B5F6',
      500: '#42A5F5',
      600: '#2196F3',
      700: '#1E88E5',
      800: '#1976D2',
      900: '#1565C0',
    },
  },
  green: {
    primary: '#2E7D32',
    onPrimary: '#FFFFFF',
    secondary: '#4CAF50',
    background: {
      primary: '#F4F9F1',
      secondary: '#EAF4E6',
      tertiary: '#DDEDD7',
    },
    surface: {
      primary: '#FFFFFF',
      secondary: '#F1F8E9',
      elevated: '#E8F5E8',
      header: '#FFFFFF', // Header background color for green theme
    },
    text: {
      primary: '#14231A',
      secondary: '#374151',
      tertiary: '#6B7280',
      inverse: '#FFFFFF',
    },
    border: {
      primary: '#C8E6C9',
      secondary: '#A5D6A7',
      tertiary: '#E8F5E8',
      focus: '#2E7D32',
      subtle: 'rgba(46, 125, 50, 0.05)',
      muted: 'rgba(46, 125, 50, 0.1)',
      strong: 'rgba(46, 125, 50, 0.2)',
    },
    status: {
      success: '#2E7D32',
      warning: '#F57C00',
      error: '#D32F2F',
      info: '#1976D2',
    },
    gray: {
      50: '#F1F8E9',
      100: '#E8F5E8',
      200: '#C8E6C9',
      300: '#A5D6A7',
      400: '#81C784',
      500: '#66BB6A',
      600: '#4CAF50',
      700: '#43A047',
      800: '#388E3C',
      900: '#2E7D32',
    },
  },
  purple: {
    primary: '#7B1FA2',
    onPrimary: '#FFFFFF',
    secondary: '#9C27B0',
    background: {
      primary: '#FAF5FC',
      secondary: '#F3E5F5',
      tertiary: '#EBDDF0',
    },
    surface: {
      primary: '#FFFFFF',
      secondary: '#F3E5F5',
      elevated: '#E1BEE7',
      header: '#FFFFFF', // Header background color for purple theme
    },
    text: {
      primary: '#1F1330',
      secondary: '#4B4453',
      tertiary: '#6B6475',
      inverse: '#FFFFFF',
    },
    border: {
      primary: '#CE93D8',
      secondary: '#BA68C8',
      tertiary: '#E1BEE7',
      focus: '#7B1FA2',
      subtle: 'rgba(123, 31, 162, 0.05)',
      muted: 'rgba(123, 31, 162, 0.1)',
      strong: 'rgba(123, 31, 162, 0.2)',
    },
    status: {
      success: '#2E7D32',
      warning: '#F57C00',
      error: '#D32F2F',
      info: '#1976D2',
    },
    gray: {
      50: '#F3E5F5',
      100: '#E1BEE7',
      200: '#CE93D8',
      300: '#BA68C8',
      400: '#AB47BC',
      500: '#9C27B0',
      600: '#8E24AA',
      700: '#7B1FA2',
      800: '#6A1B9A',
      900: '#4A148C',
    },
  },
} as const;

export type ThemeType = keyof typeof themes;
export type ColorKey = keyof typeof colors;

// Helper function to get color with opacity
export const getColorWithOpacity = (color: string, opacity: number): string => {
  const hex = color.replace('#', '');
  const r = parseInt(hex.substr(0, 2), 16);
  const g = parseInt(hex.substr(2, 2), 16);
  const b = parseInt(hex.substr(4, 2), 16);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
};

// Export primary color for easy access
export const primaryColor = colors.primary; 