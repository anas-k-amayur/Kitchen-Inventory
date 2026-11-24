export const Colors = {
  // Brand & Palette
  primary: '#2D5A3C', // Deep Sage Green
  primaryDark: '#1E3E29',
  primaryLight: '#447B56',
  primaryTint: '#E8F2EC',

  // Surfaces & Backgrounds
  background: '#F2F7F4', // Soft Sage surface
  surface: '#FFFFFF',
  surfaceSubtle: '#F7FAF8',
  border: '#D7E5DC',
  borderLight: '#E8F0EA',

  // Status Badges & Accents
  // Optimal / OK
  optimalText: '#1E8449',
  optimalBg: '#D4EFDF',
  optimalBorder: '#A9DFBF',

  // Low Stock / Restock Needed (Crimson)
  dangerText: '#922B21',
  dangerBg: '#FADBD8',
  dangerBorder: '#F5B7B1',

  // Overstocked (Warm Amber)
  warningText: '#9A7D0A',
  warningBg: '#FCF3CF',
  warningBorder: '#F9E79F',

  // Neutrals & Text
  textPrimary: '#1A2920',
  textSecondary: '#546A5E',
  textMuted: '#84968C',
  textLight: '#FFFFFF',

  // Interactive
  buttonDisabled: '#C0CECA',
  divider: '#E4EDE7',
  shadowColor: '#1A3324',
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
};

export const BorderRadius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 18,
  full: 9999,
};

export const Typography = {
  fontSizes: {
    xs: 11,
    sm: 13,
    md: 15,
    lg: 17,
    xl: 20,
    xxl: 24,
    xxxl: 30,
  },
  fontWeights: {
    regular: '400' as const,
    medium: '500' as const,
    semibold: '600' as const,
    bold: '700' as const,
  },
};
