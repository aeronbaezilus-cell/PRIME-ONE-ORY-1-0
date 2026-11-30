export type OverlayEffectType =
  | 'red-smoke'
  | 'rain'
  | 'stars'
  | 'portal'
  | 'embers'
  | 'fireflies'
  | 'candles'
  | 'digital-rain'
  | 'snow'
  | 'sandstorm'
  | 'aurora-waves'
  | 'prism-rays'
  | 'scanlines'
  | 'none';

export type ThemeCategory =
  | 'Dark & Minimal'
  | 'Neon & Cyber'
  | 'Ambient Glow';

export interface LandscapeTheme {
  id: string;
  name: string;
  category: ThemeCategory;
  scenePrompt: string;
  defaultWallpaper: string;
  gradientCss: string;
  accentHex: string;
  accentName: string;
  accentGlow: string;
  overlayEffect: OverlayEffectType;
  badge: string;
  isCustomAi?: boolean;
  createdAt?: number;
}

export interface CustomThemeRecord extends LandscapeTheme {
  isCustomAi: true;
  wallpaperDataUrl: string;
  width: number;
  height: number;
  artStyle: string;
  createdAt: number;
}

export type DiyIconPack = 'classic' | 'comic' | 'neon' | 'duotone' | 'thin';
export type DiyIconShape = 'rounded' | 'circle' | 'sharp' | 'soft';
export type DiyWidgetStyle = 'docked-bar' | 'floating-pill' | 'glass-card' | 'minimal-slim' | 'vinyl-dock';
export type DiyWidgetArtShape = 'rounded' | 'circle' | 'square';
export type DiyScreenStyle = 'obsidian-glass' | 'amoled-black' | 'comic-panel' | 'neon-hud' | 'borderless-air';
export type DiyCardRadius = 'sharp' | 'rounded' | 'pill';
export type DiyHeroArtMode = 'poster' | 'framed' | 'vinyl' | 'aurora-halo';

export interface DiyPlayerStyle {
  // 1. Icons
  iconPack: DiyIconPack;
  iconShape: DiyIconShape;
  // 2. Widget Appearance
  widgetStyle: DiyWidgetStyle;
  widgetArtShape: DiyWidgetArtShape;
  widgetOpacity: number;
  widgetShowProgress: boolean;
  widgetShowFavorite: boolean;
  // 3. Screen Style
  screenStyle: DiyScreenStyle;
  cardRadius: DiyCardRadius;
  heroArtMode: DiyHeroArtMode;
  // 4. Colors & Visual Effects
  customPrimaryHex: string; // '' = follow active theme
  customSecondaryHex: string; // '' = follow theme complement
  customSurfaceHex: string; // '' = follow dark obsidian
  overlayEffectOverride: 'theme-default' | OverlayEffectType;
  effectIntensity: number; // 0.25 to 1.5
  glowIntensity: number; // 0 to 1.0
}

export const DEFAULT_DIY_STYLE: DiyPlayerStyle = {
  iconPack: 'classic',
  iconShape: 'rounded',
  widgetStyle: 'docked-bar',
  widgetArtShape: 'rounded',
  widgetOpacity: 0.88,
  widgetShowProgress: true,
  widgetShowFavorite: true,
  screenStyle: 'obsidian-glass',
  cardRadius: 'rounded',
  heroArtMode: 'poster',
  customPrimaryHex: '',
  customSecondaryHex: '',
  customSurfaceHex: '',
  overlayEffectOverride: 'theme-default',
  effectIntensity: 0.75,
  glowIntensity: 0.25,
};

export const LANDSCAPE_THEMES: LandscapeTheme[] = [
  {
    id: 'obsidian-dark',
    name: 'Obsidian Slate',
    category: 'Dark & Minimal',
    scenePrompt: 'Clean dark studio obsidian backdrop with crisp cyan accents.',
    defaultWallpaper: '',
    gradientCss: 'radial-gradient(circle at 25% 20%, rgba(56, 189, 248, 0.2), transparent 55%), linear-gradient(160deg, #070b14 0%, #0f172a 55%, #04060c 100%)',
    accentHex: '#38bdf8',
    accentName: 'Sky Cyan',
    accentGlow: 'rgba(56, 189, 248, 0.4)',
    overlayEffect: 'none',
    badge: 'HD Default',
  },
  {
    id: 'pure-amoled',
    name: 'Pure AMOLED',
    category: 'Dark & Minimal',
    scenePrompt: 'True pitch-black minimal canvas for crisp OLED contrast.',
    defaultWallpaper: '',
    gradientCss: 'linear-gradient(180deg, #000000 0%, #05070c 100%)',
    accentHex: '#e2e8f0',
    accentName: 'Pure Silver',
    accentGlow: 'rgba(226, 232, 240, 0.3)',
    overlayEffect: 'none',
    badge: 'OLED Black',
  },
  {
    id: 'cyan-horizon',
    name: 'Cyan Horizon',
    category: 'Neon & Cyber',
    scenePrompt: 'Deep midnight ocean tones with electric cyan highlights.',
    defaultWallpaper: '',
    gradientCss: 'radial-gradient(circle at 75% 25%, rgba(6, 182, 212, 0.28), transparent 55%), linear-gradient(165deg, #04131d 0%, #091d2c 52%, #04080f 100%)',
    accentHex: '#06b6d4',
    accentName: 'Cyber Cyan',
    accentGlow: 'rgba(6, 182, 212, 0.45)',
    overlayEffect: 'aurora-waves',
    badge: 'Electric Teal',
  },
  {
    id: 'violet-dusk',
    name: 'Violet Dusk',
    category: 'Ambient Glow',
    scenePrompt: 'Velvet indigo backdrop with soft violet luminescence.',
    defaultWallpaper: '',
    gradientCss: 'radial-gradient(circle at 30% 25%, rgba(168, 85, 247, 0.28), transparent 55%), linear-gradient(160deg, #100920 0%, #170f2e 50%, #06060d 100%)',
    accentHex: '#a855f7',
    accentName: 'Soft Violet',
    accentGlow: 'rgba(168, 85, 247, 0.45)',
    overlayEffect: 'stars',
    badge: 'Twilight Haze',
  },
  {
    id: 'emerald-night',
    name: 'Emerald Night',
    category: 'Ambient Glow',
    scenePrompt: 'Deep forest obsidian with subtle emerald glow.',
    defaultWallpaper: '',
    gradientCss: 'radial-gradient(circle at 65% 25%, rgba(16, 185, 129, 0.24), transparent 55%), linear-gradient(160deg, #04140f 0%, #092019 52%, #05080a 100%)',
    accentHex: '#10b981',
    accentName: 'Emerald',
    accentGlow: 'rgba(16, 185, 129, 0.4)',
    overlayEffect: 'none',
    badge: 'Deep Emerald',
  },
  {
    id: 'crimson-pulse',
    name: 'Crimson Pulse',
    category: 'Ambient Glow',
    scenePrompt: 'Dark studio gradient accented with crisp crimson highlights.',
    defaultWallpaper: '',
    gradientCss: 'radial-gradient(circle at 50% 22%, rgba(244, 63, 94, 0.24), transparent 55%), linear-gradient(160deg, #15070c 0%, #190a11 52%, #06060a 100%)',
    accentHex: '#f43f5e',
    accentName: 'Studio Rose',
    accentGlow: 'rgba(244, 63, 94, 0.42)',
    overlayEffect: 'none',
    badge: 'Studio Rose',
  },
];

export interface CustomThemeMedia {
  mediaType: 'image' | 'video';
  url: string;
}

export interface LandscapeThemeConfig {
  activeThemeId: string;
  themeWallpapers: Record<string, CustomThemeMedia>;
  enableAtmosphericEffects: boolean;
  blur: number; // 0 to 25px
  dim: number; // 0.15 to 0.85
  extraVignette: boolean;
  useAlbumArtFallback: boolean;
  diyStyle?: DiyPlayerStyle;
}

export const DEFAULT_LANDSCAPE_CONFIG: LandscapeThemeConfig = {
  activeThemeId: 'obsidian-dark',
  themeWallpapers: {},
  enableAtmosphericEffects: false,
  blur: 0,
  dim: 0.4,
  extraVignette: true,
  useAlbumArtFallback: true,
  diyStyle: DEFAULT_DIY_STYLE,
};
