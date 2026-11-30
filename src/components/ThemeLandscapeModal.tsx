import React, { useState, useRef } from 'react';
import {
  X,
  Upload,
  Check,
  RotateCcw,
  Sliders,
  Eye,
  Film,
  Sparkles,
  Disc,
  Shield,
  Trash2,
  Paintbrush,
  Palette,
  LayoutTemplate,
  Shapes,
} from 'lucide-react';
import {
  CustomThemeRecord,
  DEFAULT_DIY_STYLE,
  DiyCardRadius,
  DiyHeroArtMode,
  DiyIconPack,
  DiyIconShape,
  DiyPlayerStyle,
  DiyScreenStyle,
  DiyWidgetArtShape,
  DiyWidgetStyle,
  LandscapeTheme,
  LANDSCAPE_THEMES,
  LandscapeThemeConfig,
  OverlayEffectType,
  ThemeCategory,
} from '../types/themeLandscape';
import { triggerHaptic } from '../services/audioEngine';

interface ThemeLandscapeModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: LandscapeThemeConfig;
  onUpdateConfig: (newConfig: LandscapeThemeConfig) => void;
  customThemes: CustomThemeRecord[];
  onSaveCustomTheme: (theme: CustomThemeRecord) => Promise<void> | void;
  onDeleteCustomTheme: (themeId: string) => Promise<void> | void;
  currentTrackCover?: string;
}

const OVERLAY_OPTIONS: { id: 'theme-default' | OverlayEffectType; label: string }[] = [
  { id: 'theme-default', label: 'Match Active Theme' },
  { id: 'aurora-waves', label: 'Aurora Waves' },
  { id: 'prism-rays', label: 'Prism Light Rays' },
  { id: 'scanlines', label: 'Cyber Scanlines' },
  { id: 'rain', label: 'Neon Rain' },
  { id: 'embers', label: 'Glowing Embers' },
  { id: 'stars', label: 'Cosmic Starfield' },
  { id: 'digital-rain', label: 'Digital Code Rain' },
  { id: 'fireflies', label: 'Forest Fireflies' },
  { id: 'candles', label: 'Floating Candles' },
  { id: 'portal', label: 'Energy Vortex' },
  { id: 'red-smoke', label: 'Crimson Smoke' },
  { id: 'snow', label: 'Nordic Snow' },
  { id: 'sandstorm', label: 'Sandstorm Drift' },
  { id: 'none', label: 'Clean Backdrop (None)' },
];

const ACCENT_SWATCHES = ['#38bdf8', '#8b5cf6', '#f43f5e', '#f59e0b', '#10b981', '#eab308'];

export const ThemeLandscapeModal: React.FC<ThemeLandscapeModalProps> = ({
  isOpen,
  onClose,
  config,
  onUpdateConfig,
  customThemes,
  onDeleteCustomTheme,
}) => {
  const [activeTab, setActiveTab] = useState<'themes' | 'diy' | 'tuning'>('themes');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [urlInput, setUrlInput] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const allThemes: LandscapeTheme[] = [...customThemes, ...LANDSCAPE_THEMES];
  const currentTheme =
    allThemes.find((t) => t.id === config.activeThemeId) || LANDSCAPE_THEMES[0];
  const currentThemeMedia = config.themeWallpapers[config.activeThemeId];
  const diy: DiyPlayerStyle = { ...DEFAULT_DIY_STYLE, ...(config.diyStyle || {}) };
  const effectiveAccent = diy.customPrimaryHex || currentTheme.accentHex;

  const updateDiy = (patch: Partial<DiyPlayerStyle>) => {
    triggerHaptic(10);
    onUpdateConfig({
      ...config,
      diyStyle: {
        ...diy,
        ...patch,
      },
    });
  };

  const handleSelectTheme = (themeId: string) => {
    triggerHaptic(15);
    onUpdateConfig({
      ...config,
      activeThemeId: themeId,
      useAlbumArtFallback: false,
    });
  };

  const handleToggleAlbumArt = () => {
    triggerHaptic(15);
    onUpdateConfig({
      ...config,
      useAlbumArtFallback: !config.useAlbumArtFallback,
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    triggerHaptic(20);
    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/i.test(file.name);
    const reader = new FileReader();

    reader.onload = () => {
      const result = reader.result as string;
      const updatedWallpapers = {
        ...config.themeWallpapers,
        [config.activeThemeId]: {
          mediaType: isVideo ? ('video' as const) : ('image' as const),
          url: result,
        },
      };

      onUpdateConfig({
        ...config,
        themeWallpapers: updatedWallpapers,
      });
    };

    reader.readAsDataURL(file);
  };

  const handleAddUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;

    triggerHaptic(20);
    const isVideo = /\.(mp4|webm)$/i.test(urlInput);
    onUpdateConfig({
      ...config,
      themeWallpapers: {
        ...config.themeWallpapers,
        [config.activeThemeId]: {
          mediaType: isVideo ? ('video' as const) : ('image' as const),
          url: urlInput.trim(),
        },
      },
    });
    setUrlInput('');
    setShowUrlInput(false);
  };

  const handleResetThemeMedia = () => {
    triggerHaptic(20);
    const updated = { ...config.themeWallpapers };
    delete updated[config.activeThemeId];
    onUpdateConfig({
      ...config,
      themeWallpapers: updated,
    });
  };

  const categories: ('all' | ThemeCategory)[] = [
    'all',
    'Dark & Minimal',
    'Neon & Cyber',
    'Ambient Glow',
  ];

  const activeMediaUrl = currentThemeMedia?.url || currentTheme.defaultWallpaper;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-md p-0 sm:p-4 animate-in fade-in">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#0b111e]/95 backdrop-blur-3xl border border-white/15 p-5 shadow-2xl text-slate-100 max-h-[92vh] flex flex-col">
        {/* Top Handle for mobile */}
        <div className="w-12 h-1.5 bg-slate-700 rounded-full mx-auto mb-3 sm:hidden" />

        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center text-lg font-bold border shadow-md flex-shrink-0"
              style={{
                backgroundColor: `${effectiveAccent}25`,
                color: effectiveAccent,
                borderColor: `${effectiveAccent}60`,
              }}
            >
              ◐
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">
                Themes &amp; DIY Studio
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Active: {currentTheme.name} · {currentTheme.badge}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition min-w-[44px] min-h-[44px] flex items-center justify-center"
            aria-label="Close Studio"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3-Tab Studio Bar */}
        <div className="mt-3 grid grid-cols-3 gap-1 p-1 bg-black/45 rounded-2xl border border-white/10 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setActiveTab('themes');
            }}
            className={`py-2 px-1.5 rounded-xl transition flex items-center justify-center gap-1 min-h-[40px] ${
              activeTab === 'themes'
                ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <span>◐ Themes</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setActiveTab('diy');
            }}
            className={`py-2 px-1.5 rounded-xl transition flex items-center justify-center gap-1 min-h-[40px] ${
              activeTab === 'diy'
                ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-black font-bold shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Paintbrush className="w-3.5 h-3.5 flex-shrink-0" />
            <span>DIY Style</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setActiveTab('tuning');
            }}
            className={`py-2 px-1.5 rounded-xl transition flex items-center justify-center gap-1 min-h-[40px] ${
              activeTab === 'tuning'
                ? 'bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 flex-shrink-0" />
            <span>FX &amp; Blur</span>
          </button>
        </div>

        {/* TAB 1: THEMES COLLECTION */}
        {activeTab === 'themes' && (
          <div className="mt-4 flex-1 overflow-y-auto space-y-4 pr-1">
            {/* Active Theme Showcase Card */}
            <div className="relative rounded-2xl overflow-hidden border border-white/20 p-4 bg-gradient-to-b from-white/[0.08] to-black/60 shadow-xl backdrop-blur-xl">
              <div className="absolute inset-0 -z-10 overflow-hidden opacity-60">
                {activeMediaUrl ? (
                  currentThemeMedia?.mediaType === 'video' ? (
                    <video
                      src={currentThemeMedia.url}
                      autoPlay
                      loop
                      muted
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <img
                      src={activeMediaUrl}
                      alt={currentTheme.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )
                ) : (
                  <div
                    className="w-full h-full"
                    style={{
                      background:
                        currentTheme.gradientCss ||
                        `radial-gradient(circle at 25% 20%, ${effectiveAccent}33, transparent 55%), linear-gradient(160deg, #090d16, #05070d)`,
                    }}
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/65 to-black/35" />
              </div>

              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span
                      className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                      style={{ backgroundColor: effectiveAccent }}
                    />
                    <span className="text-[11px] font-mono text-slate-300 truncate">
                      {currentTheme.badge} · {currentTheme.accentName}
                    </span>
                  </div>
                  <h3 className="text-base font-extrabold text-white truncate">
                    {currentTheme.name}
                  </h3>
                  <p className="text-[11px] text-slate-300 max-w-sm mt-0.5 line-clamp-2">
                    {currentTheme.scenePrompt}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-1 flex-shrink-0 text-[10px] font-mono">
                  <span
                    className="font-bold"
                    style={{ color: effectiveAccent }}
                  >
                    {currentThemeMedia ? 'Custom Media' : 'Clean Theme'}
                  </span>
                  <span className="text-slate-400">
                    FX: {diy.overlayEffectOverride !== 'theme-default' ? diy.overlayEffectOverride : currentTheme.overlayEffect}
                  </span>
                </div>
              </div>

              {/* DIY Upload / Link Media */}
              <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    fileInputRef.current?.click();
                  }}
                  className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 font-bold text-xs text-black flex items-center justify-center gap-1.5 active:scale-95 transition shadow-lg shadow-cyan-500/20 min-h-[42px]"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Photo/Video</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowUrlInput(!showUrlInput)}
                  className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-slate-200 border border-white/10 flex items-center justify-center gap-1.5 transition min-h-[42px]"
                >
                  <Film className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Link Media URL</span>
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/mp4,video/webm,video/*"
                className="hidden"
                onChange={handleFileUpload}
              />

              {showUrlInput && (
                <form onSubmit={handleAddUrl} className="mt-3 flex gap-2">
                  <input
                    type="url"
                    placeholder="Paste photo or mp4 video URL..."
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    className="flex-1 bg-black/60 border border-white/20 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400"
                    autoFocus
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 bg-cyan-500 text-black text-xs font-bold rounded-xl"
                  >
                    Apply
                  </button>
                </form>
              )}

              {currentThemeMedia && (
                <div className="mt-2.5 flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  <span className="text-slate-400 text-[11px]">Custom wallpaper active for this theme</span>
                  <button
                    type="button"
                    onClick={handleResetThemeMedia}
                    className="text-amber-400 hover:text-amber-300 flex items-center gap-1 font-semibold text-[11px]"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Clear Wallpaper</span>
                  </button>
                </div>
              )}
            </div>

            {/* Song Cover Mode Toggle */}
            <button
              type="button"
              onClick={handleToggleAlbumArt}
              className={`w-full p-3.5 rounded-2xl border transition flex items-center justify-between text-left ${
                config.useAlbumArtFallback
                  ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-300'
                  : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-300'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Disc className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                <div>
                  <div className="text-xs font-bold text-white">Dynamic Song Cover Mode</div>
                  <div className="text-[11px] text-slate-400">
                    Use the currently playing song&apos;s artwork as background
                  </div>
                </div>
              </div>
              <div
                className={`w-5 h-5 rounded-full flex items-center justify-center border flex-shrink-0 ${
                  config.useAlbumArtFallback
                    ? 'bg-cyan-400 border-cyan-400 text-black'
                    : 'border-slate-500'
                }`}
              >
                {config.useAlbumArtFallback && <Check className="w-3.5 h-3.5 stroke-[3]" />}
              </div>
            </button>

            {/* Category Filter Row */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-200">
                  Color &amp; Surface Themes ({allThemes.length})
                </span>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-[11px]">
                {categories.map((cat) => {
                  const isSel = categoryFilter === cat;
                  const label = cat === 'all' ? `All (${allThemes.length})` : cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        setCategoryFilter(cat);
                      }}
                      className={`px-3 py-1.5 rounded-xl whitespace-nowrap font-medium transition ${
                        isSel
                          ? 'bg-white text-black font-bold shadow-sm'
                          : 'bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 border border-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Themes Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {allThemes
                .filter((t) => categoryFilter === 'all' || t.category === categoryFilter)
                .map((theme) => {
                  const isSelected = config.activeThemeId === theme.id;
                  const wallpaperUrl =
                    config.themeWallpapers[theme.id]?.url || theme.defaultWallpaper;

                  return (
                    <div
                      key={theme.id}
                      onClick={() => handleSelectTheme(theme.id)}
                      className={`group relative rounded-2xl overflow-hidden cursor-pointer border transition-all active:scale-95 aspect-[4/5] flex flex-col justify-end p-2.5 ${
                        isSelected
                          ? 'border-cyan-400 ring-2 ring-cyan-400/50 shadow-xl shadow-cyan-500/25 scale-[1.02]'
                          : 'border-white/10 hover:border-white/30'
                      }`}
                    >
                      {wallpaperUrl ? (
                        <img
                          src={wallpaperUrl}
                          alt={theme.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-cover transition duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div
                          className="absolute inset-0 w-full h-full transition duration-500 group-hover:scale-105"
                          style={{
                            background:
                              theme.gradientCss ||
                              `radial-gradient(circle at 30% 25%, ${theme.accentHex}38, transparent 60%), linear-gradient(160deg, #090d16, #05070d)`,
                          }}
                        />
                      )}

                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent pointer-events-none" />

                      <div className="relative z-10">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span
                            className="w-2 h-2 rounded-full flex-shrink-0"
                            style={{ backgroundColor: theme.accentHex }}
                          />
                          <span className="text-[10px] font-mono text-slate-300 truncate">
                            {theme.accentName}
                          </span>
                        </div>
                        <h4 className="text-xs font-extrabold text-white leading-tight truncate">
                          {theme.name}
                        </h4>
                        <p className="text-[10px] text-slate-400 truncate mt-0.5">
                          {theme.badge}
                        </p>
                      </div>

                      {theme.isCustomAi && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            triggerHaptic(15);
                            onDeleteCustomTheme(theme.id);
                          }}
                          className="absolute top-2 left-2 z-20 p-1.5 rounded-lg bg-black/70 hover:bg-red-500/80 text-slate-200 hover:text-white border border-white/15 transition"
                          title="Delete custom theme"
                          aria-label={`Delete ${theme.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {isSelected && (
                        <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-cyan-400 text-black flex items-center justify-center font-bold shadow-lg">
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* TAB 2: DIY CUSTOMIZATION STUDIO */}
        {activeTab === 'diy' && (
          <div className="mt-4 flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
            {/* 1. ICONS */}
            <div className="p-3.5 rounded-2xl bg-white/[0.06] border border-white/15 space-y-3">
              <div className="flex items-center gap-2 font-bold text-white text-xs">
                <Shapes className="w-4 h-4 text-cyan-400" />
                <span>1. Icons (Pack Style &amp; Button Shape)</span>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-400 font-medium">Icon Stroke &amp; Style</div>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                  {(
                    [
                      { id: 'classic', label: 'Classic' },
                      { id: 'comic', label: 'Bold Ink' },
                      { id: 'neon', label: 'Neon Glow' },
                      { id: 'duotone', label: 'Duotone' },
                      { id: 'thin', label: 'Ultra Thin' },
                    ] as { id: DiyIconPack; label: string }[]
                  ).map((pack) => (
                    <button
                      key={pack.id}
                      type="button"
                      onClick={() => updateDiy({ iconPack: pack.id })}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-semibold transition min-h-[40px] ${
                        diy.iconPack === pack.id
                          ? 'bg-cyan-500 text-black border-cyan-400 font-bold'
                          : 'bg-black/40 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {pack.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-400 font-medium">Icon Button Shape</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'rounded', label: 'Rounded' },
                      { id: 'circle', label: 'Circle' },
                      { id: 'sharp', label: 'Square' },
                      { id: 'soft', label: 'Squircle' },
                    ] as { id: DiyIconShape; label: string }[]
                  ).map((sh) => (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => updateDiy({ iconShape: sh.id })}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-semibold transition min-h-[40px] ${
                        diy.iconShape === sh.id
                          ? 'bg-cyan-500 text-black border-cyan-400 font-bold'
                          : 'bg-black/40 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {sh.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 2. WIDGET APPEARANCE */}
            <div className="p-3.5 rounded-2xl bg-white/[0.06] border border-white/15 space-y-3">
              <div className="flex items-center gap-2 font-bold text-white text-xs">
                <LayoutTemplate className="w-4 h-4 text-emerald-400" />
                <span>2. Widget Appearance (Mini-Player &amp; Home Widget)</span>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-400 font-medium">Player Bar &amp; Widget Layout</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'docked-bar', label: 'Docked Bar' },
                      { id: 'floating-pill', label: 'Floating Pill' },
                      { id: 'glass-card', label: 'Glass Card' },
                      { id: 'minimal-slim', label: 'Minimal Slim' },
                      { id: 'vinyl-dock', label: 'Spinning Vinyl' },
                    ] as { id: DiyWidgetStyle; label: string }[]
                  ).map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => updateDiy({ widgetStyle: w.id })}
                      className={`py-2 px-2.5 rounded-xl border text-[11px] font-semibold transition min-h-[40px] ${
                        diy.widgetStyle === w.id
                          ? 'bg-emerald-500 text-black border-emerald-400 font-bold'
                          : 'bg-black/40 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-400 font-medium">Widget Cover Shape</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'rounded', label: 'Rounded' },
                      { id: 'circle', label: 'Circle' },
                      { id: 'square', label: 'Square' },
                    ] as { id: DiyWidgetArtShape; label: string }[]
                  ).map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => updateDiy({ widgetArtShape: art.id })}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-semibold transition min-h-[40px] ${
                        diy.widgetArtShape === art.id
                          ? 'bg-emerald-500 text-black border-emerald-400 font-bold'
                          : 'bg-black/40 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {art.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Widget Surface Opacity</span>
                  <span className="font-mono text-emerald-300 font-bold">
                    {Math.round(diy.widgetOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={1.0}
                  step={0.05}
                  value={diy.widgetOpacity}
                  onChange={(e) => updateDiy({ widgetOpacity: Number(e.target.value) })}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateDiy({ widgetShowProgress: !diy.widgetShowProgress })}
                  className={`py-2.5 px-3 rounded-xl border text-[11px] font-bold transition min-h-[42px] ${
                    diy.widgetShowProgress
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-black/40 border-white/10 text-slate-400'
                  }`}
                >
                  Progress Bar: {diy.widgetShowProgress ? 'ON' : 'OFF'}
                </button>

                <button
                  type="button"
                  onClick={() => updateDiy({ widgetShowFavorite: !diy.widgetShowFavorite })}
                  className={`py-2.5 px-3 rounded-xl border text-[11px] font-bold transition min-h-[42px] ${
                    diy.widgetShowFavorite
                      ? 'bg-pink-500/20 border-pink-400 text-pink-200'
                      : 'bg-black/40 border-white/10 text-slate-400'
                  }`}
                >
                  Heart Button: {diy.widgetShowFavorite ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* 3. SCREEN STYLE */}
            <div className="p-3.5 rounded-2xl bg-white/[0.06] border border-white/15 space-y-3">
              <div className="flex items-center gap-2 font-bold text-white text-xs">
                <Eye className="w-4 h-4 text-violet-400" />
                <span>3. Screen Style (Cards, Surface &amp; Full-Player Art)</span>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-400 font-medium">Surface Architecture</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'obsidian-glass', label: 'Obsidian Glass' },
                      { id: 'amoled-black', label: 'AMOLED Black' },
                      { id: 'comic-panel', label: 'High-Contrast Frame' },
                      { id: 'neon-hud', label: 'Neon HUD' },
                      { id: 'borderless-air', label: 'Borderless Air' },
                    ] as { id: DiyScreenStyle; label: string }[]
                  ).map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => updateDiy({ screenStyle: sc.id })}
                      className={`py-2 px-2.5 rounded-xl border text-[11px] font-semibold transition min-h-[40px] ${
                        diy.screenStyle === sc.id
                          ? 'bg-violet-500 text-white border-violet-400 font-bold'
                          : 'bg-black/40 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-400 font-medium">Track &amp; Album Card Corners</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'sharp', label: 'Sharp Box' },
                      { id: 'rounded', label: 'Rounded' },
                      { id: 'pill', label: 'Extra Pill' },
                    ] as { id: DiyCardRadius; label: string }[]
                  ).map((cr) => (
                    <button
                      key={cr.id}
                      type="button"
                      onClick={() => updateDiy({ cardRadius: cr.id })}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-semibold transition min-h-[40px] ${
                        diy.cardRadius === cr.id
                          ? 'bg-violet-500 text-white border-violet-400 font-bold'
                          : 'bg-black/40 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {cr.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-400 font-medium">Now-Playing Hero Frame</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'poster', label: 'Poster' },
                      { id: 'framed', label: 'Framed' },
                      { id: 'vinyl', label: 'Vinyl Disc' },
                      { id: 'aurora-halo', label: 'Aurora Halo' },
                    ] as { id: DiyHeroArtMode; label: string }[]
                  ).map((hm) => (
                    <button
                      key={hm.id}
                      type="button"
                      onClick={() => updateDiy({ heroArtMode: hm.id })}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-semibold transition min-h-[40px] ${
                        diy.heroArtMode === hm.id
                          ? 'bg-violet-500 text-white border-violet-400 font-bold'
                          : 'bg-black/40 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {hm.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 4. COLORS & VISUAL EFFECTS */}
            <div className="p-3.5 rounded-2xl bg-white/[0.06] border border-white/15 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-white text-xs">
                  <Palette className="w-4 h-4 text-amber-400" />
                  <span>4. Colors &amp; Visual Effects</span>
                </div>
                <button
                  type="button"
                  onClick={() => updateDiy(DEFAULT_DIY_STYLE)}
                  className="text-[11px] font-semibold text-amber-300 hover:text-amber-200 flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset DIY</span>
                </button>
              </div>

              {/* Accent Swatches */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 font-medium">Quick Accent Swatches</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateDiy({
                        customPrimaryHex: '',
                        customSecondaryHex: '',
                        customSurfaceHex: '',
                      })
                    }
                    className="text-cyan-300 hover:underline font-semibold"
                  >
                    Follow Theme Default
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  {ACCENT_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => updateDiy({ customPrimaryHex: hex })}
                      className={`w-9 h-9 rounded-full border-2 transition active:scale-90 ${
                        diy.customPrimaryHex.toLowerCase() === hex.toLowerCase()
                          ? 'border-white scale-110 shadow-lg'
                          : 'border-white/25'
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Use accent ${hex}`}
                    />
                  ))}
                </div>
              </div>

              {/* 3 Custom Hex Pickers */}
              <div className="grid grid-cols-3 gap-2">
                <label className="p-2 rounded-xl bg-black/40 border border-white/10 space-y-1 cursor-pointer">
                  <span className="block text-[10px] text-slate-400">Primary Color</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={diy.customPrimaryHex || currentTheme.accentHex}
                      onChange={(e) => updateDiy({ customPrimaryHex: e.target.value })}
                      className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                    />
                    <span className="font-mono text-[10px] text-white truncate">
                      {diy.customPrimaryHex || 'Auto'}
                    </span>
                  </div>
                </label>

                <label className="p-2 rounded-xl bg-black/40 border border-white/10 space-y-1 cursor-pointer">
                  <span className="block text-[10px] text-slate-400">Highlight Color</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={diy.customSecondaryHex || '#8b5cf6'}
                      onChange={(e) => updateDiy({ customSecondaryHex: e.target.value })}
                      className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                    />
                    <span className="font-mono text-[10px] text-white truncate">
                      {diy.customSecondaryHex || 'Auto'}
                    </span>
                  </div>
                </label>

                <label className="p-2 rounded-xl bg-black/40 border border-white/10 space-y-1 cursor-pointer">
                  <span className="block text-[10px] text-slate-400">Surface Tint</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={diy.customSurfaceHex || '#070b14'}
                      onChange={(e) => updateDiy({ customSurfaceHex: e.target.value })}
                      className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                    />
                    <span className="font-mono text-[10px] text-white truncate">
                      {diy.customSurfaceHex || 'Auto'}
                    </span>
                  </div>
                </label>
              </div>

              {/* Visual Effect Override */}
              <div className="space-y-1.5">
                <label className="block text-[11px] text-slate-400 font-medium">
                  Animated Visual Effect Override
                </label>
                <select
                  value={diy.overlayEffectOverride}
                  onChange={(e) =>
                    updateDiy({
                      overlayEffectOverride: e.target.value as 'theme-default' | OverlayEffectType,
                    })
                  }
                  className="w-full bg-black/60 border border-white/15 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                >
                  {OVERLAY_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className="bg-[#0b111e] text-white">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Effect Intensity & Ambient Glow */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Visual Effect Intensity</span>
                  <span className="font-mono text-cyan-300 font-bold">
                    {Math.round(diy.effectIntensity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={1.5}
                  step={0.05}
                  value={diy.effectIntensity}
                  onChange={(e) => updateDiy({ effectIntensity: Number(e.target.value) })}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Ambient Glow Bloom</span>
                  <span className="font-mono text-amber-300 font-bold">
                    {Math.round(diy.glowIntensity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={diy.glowIntensity}
                  onChange={(e) => updateDiy({ glowIntensity: Number(e.target.value) })}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: FX, BLUR & DIM TUNING */}
        {activeTab === 'tuning' && (
          <div className="mt-4 flex-1 overflow-y-auto space-y-4 pr-1">
            <div className="p-3.5 rounded-2xl bg-white/[0.06] border border-white/15">
              <div className="flex items-center justify-between mb-1.5 gap-2">
                <div>
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-cyan-400" />
                    Animated Particles &amp; Waves
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Active effect:{' '}
                    {diy.overlayEffectOverride !== 'theme-default'
                      ? diy.overlayEffectOverride
                      : currentTheme.overlayEffect}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    onUpdateConfig({
                      ...config,
                      enableAtmosphericEffects: !config.enableAtmosphericEffects,
                    });
                  }}
                  className={`px-3 py-2 rounded-full text-xs font-bold transition flex items-center gap-1.5 flex-shrink-0 ${
                    config.enableAtmosphericEffects
                      ? 'bg-cyan-500 text-black shadow-lg shadow-cyan-500/25'
                      : 'bg-white/10 text-slate-400'
                  }`}
                >
                  <span>{config.enableAtmosphericEffects ? 'ON' : 'OFF'}</span>
                </button>
              </div>
              <p className="text-[10px] text-slate-500 mt-1">
                Keep OFF for a clean minimal interface without animated particles.
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.06] border border-white/15 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-purple-400" />
                  Top &amp; Bottom Dark Vignette
                </div>
                <div className="text-[11px] text-slate-400">
                  Gradient frame for crystal-clear song titles &amp; buttons
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  onUpdateConfig({
                    ...config,
                    extraVignette: !config.extraVignette,
                  });
                }}
                className={`px-3 py-2 rounded-full text-xs font-bold transition flex-shrink-0 ${
                  config.extraVignette
                    ? 'bg-purple-500 text-white shadow-md shadow-purple-500/20'
                    : 'bg-white/10 text-slate-400'
                }`}
              >
                {config.extraVignette ? 'ENABLED' : 'OFF'}
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.06] border border-white/15 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                  Frosted Glass Blur
                </span>
                <span className="font-mono text-cyan-300 font-bold">{config.blur}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={25}
                step={1}
                value={config.blur}
                onChange={(e) => onUpdateConfig({ ...config, blur: Number(e.target.value) })}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>0px (Crisp Backdrop)</span>
                <span>25px (Frosted Acrylic)</span>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.06] border border-white/15 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-amber-400" />
                  Background Dim / Darkness
                </span>
                <span className="font-mono text-amber-300 font-bold">
                  {Math.round(config.dim * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.15}
                max={0.85}
                step={0.05}
                value={config.dim}
                onChange={(e) => onUpdateConfig({ ...config, dim: Number(e.target.value) })}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>15% (Bright)</span>
                <span>85% (AMOLED Dark)</span>
              </div>
            </div>
          </div>
        )}

        {/* Modal Footer */}
        <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              onUpdateConfig({
                activeThemeId: 'obsidian-dark',
                themeWallpapers: {},
                enableAtmosphericEffects: false,
                blur: 0,
                dim: 0.4,
                extraVignette: true,
                useAlbumArtFallback: true,
                diyStyle: DEFAULT_DIY_STYLE,
              });
            }}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white px-3 py-2 rounded-xl hover:bg-white/5 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-xs font-bold text-white shadow-lg shadow-cyan-500/25 active:scale-95 transition min-h-[42px]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
