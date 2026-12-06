export const COLORS = {
  // Deep cinema-dark surfaces so photos & videos pop
  background: '#090C12',
  surface: '#121722',
  surfaceElevated: '#1A2130',
  surfaceGlass: 'rgba(18, 23, 34, 0.78)',
  surfaceGlassLight: 'rgba(255, 255, 255, 0.08)',
  border: 'rgba(255, 255, 255, 0.10)',
  borderStrong: 'rgba(255, 255, 255, 0.18)',

  // Text hierarchy
  textPrimary: '#F8FAFC',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',

  // Semantic accents
  keep: '#10B981',
  keepSoft: 'rgba(16, 185, 129, 0.18)',
  keepBorder: 'rgba(16, 185, 129, 0.45)',

  trash: '#EF4444',
  trashSoft: 'rgba(239, 68, 68, 0.18)',
  trashBorder: 'rgba(239, 68, 68, 0.45)',

  undo: '#F59E0B',
  undoSoft: 'rgba(245, 158, 11, 0.18)',

  cloud: '#38BDF8',
  cloudSoft: 'rgba(56, 189, 248, 0.18)',

  accent: '#6366F1',
  accentSoft: 'rgba(99, 102, 241, 0.2)',

  video: '#A855F7',
  videoSoft: 'rgba(168, 85, 247, 0.22)',

  white: '#FFFFFF',
  black: '#000000',
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

export const RADIUS = {
  sm: 10,
  md: 16,
  lg: 24,
  pill: 999,
} as const;
