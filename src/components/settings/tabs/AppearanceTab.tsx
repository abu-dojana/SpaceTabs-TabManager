import React from 'react';
import {
  Palette,
  Columns,
  Moon,
  Sun,
  Check,
  PanelLeft,
  PanelRight,
  Layout,
  Pipette,
} from 'lucide-react';
import { ThemeOptionCard } from '../ui/ThemeOptionCard';
import { ToggleRow } from '../ui/ToggleRow';
import { ACCENT_PRESETS, DARK_PALETTES, LIGHT_PALETTES } from '../data/themePalettes';
import { getContrastTextColor } from '@/utils/color';
import { DEFAULT_ACCENT_COLOR, type DarkPalette, type LightPalette } from '@/services/settings';

interface AppearanceTabProps {
  isLight: boolean;
  sidebarTheme: 'dark' | 'light';
  dashboardTheme: 'dark' | 'light';
  accentColor: string;
  darkPalette: DarkPalette;
  lightPalette: LightPalette;
  sidebarWidth: number;
  rightFloatingPanel?: boolean;
  rightPanelWidth?: number;
  showSectionActiveDot?: boolean;
  onApplyPreset: (sb: 'dark' | 'light', dbTheme: 'dark' | 'light') => void;
  onSidebarThemeChange: (theme: 'dark' | 'light') => void;
  onSidebarWidthChange: (width: number) => void;
  onToggleRightFloatingPanel?: () => void;
  onRightPanelWidthChange?: (width: number) => void;
  onToggleSectionActiveDot?: () => void;
  onDashboardThemeChange: (theme: 'dark' | 'light') => void;
  onAccentColorChange: (color: string) => void;
  onDarkPaletteChange: (palette: DarkPalette) => void;
  onLightPaletteChange: (palette: LightPalette) => void;
}

export const AppearanceTab: React.FC<AppearanceTabProps> = ({
  isLight,
  sidebarTheme,
  dashboardTheme,
  accentColor,
  darkPalette,
  lightPalette,
  sidebarWidth,
  rightFloatingPanel = false,
  rightPanelWidth = 240,
  showSectionActiveDot = true,
  onApplyPreset,
  onSidebarThemeChange,
  onSidebarWidthChange,
  onToggleRightFloatingPanel,
  onRightPanelWidthChange,
  onToggleSectionActiveDot,
  onDashboardThemeChange,
  onAccentColorChange,
  onDarkPaletteChange,
  onLightPaletteChange,
}) => {
  return (
    <div className="space-y-6 animate-in fade-in duration-100">
      <div>
        <div className="flex items-center justify-between mb-1">
          <h3
            className={`text-sm font-bold flex items-center gap-2 ${
              isLight ? 'text-slate-900' : 'text-white'
            }`}
          >
            <Palette className="w-4 h-4 text-pink-400" />
            <span>Appearance & Color Themes</span>
          </h3>
        </div>
        <p className={`text-xs mb-5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
          Customize your workspace appearance. You can change the Sidebar and Dashboard themes independently.
        </p>

        {/* Quick Presets */}
        <div
          className={`mb-6 p-4 rounded-xl border flex items-center justify-between ${
            isLight ? 'bg-slate-50 border-slate-200 shadow-sm' : 'bg-slate-950 border-slate-700'
          }`}
        >
          <div>
            <div className={`font-bold text-xs ${isLight ? 'text-slate-900' : 'text-white'}`}>
              Quick Style Presets
            </div>
            <div className={`text-xs mt-0.5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
              1-click popular color combinations
            </div>
          </div>

          <div className="flex items-center gap-2">
            {[
              { label: 'Split (Dark/Light)', sb: 'dark' as const, db: 'light' as const },
              { label: 'All Dark', sb: 'dark' as const, db: 'dark' as const },
              { label: 'All Light', sb: 'light' as const, db: 'light' as const },
            ].map((p) => {
              const active = sidebarTheme === p.sb && dashboardTheme === p.db;
              return (
                <button
                  key={p.label}
                  onClick={() => onApplyPreset(p.sb, p.db)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition border ${
                    active
                      ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                      : isLight
                      ? 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 shadow-sm'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-600'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 1: Sidebar Theme */}
        <div className="mb-7">
          <div className="flex items-center gap-2 mb-1.5">
            <Columns className="w-4 h-4 text-blue-500" />
            <h4
              className={`text-xs font-bold uppercase tracking-wider ${
                isLight ? 'text-slate-800' : 'text-slate-200'
              }`}
            >
              Sidebar Theme
            </h4>
          </div>
          <p className={`text-xs mb-3.5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
            Color scheme for spaces, sections, and the left navigation menu.
          </p>

          <div className="grid grid-cols-2 gap-4">
            <ThemeOptionCard
              mode="dark"
              variant="sidebar"
              title="Dark Sidebar"
              subtitle="Obsidian charcoal palette"
              isSelected={sidebarTheme === 'dark'}
              isLight={isLight}
              onClick={() => onSidebarThemeChange('dark')}
            />
            <ThemeOptionCard
              mode="light"
              variant="sidebar"
              title="Light Sidebar"
              subtitle="Clean white & crisp borders"
              isSelected={sidebarTheme === 'light'}
              isLight={isLight}
              onClick={() => onSidebarThemeChange('light')}
            />
          </div>
        </div>

        {/* Section: Sidebar Width Slider */}
        <div
          className={`mb-7 p-4 rounded-xl border ${
            isLight ? 'bg-slate-50 border-slate-200 shadow-sm' : 'bg-slate-950 border-slate-750'
          }`}
        >
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-2">
              <PanelLeft className="w-4 h-4 text-blue-500" />
              <h4
                className={`text-xs font-bold uppercase tracking-wider ${
                  isLight ? 'text-slate-800' : 'text-slate-200'
                }`}
              >
                Sidebar Width
              </h4>
            </div>
            <span
              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                sidebarWidth >= 340
                  ? 'bg-purple-500/15 text-purple-400 border-purple-500/30'
                  : sidebarWidth <= 270
                  ? 'bg-blue-500/15 text-blue-400 border-blue-500/30'
                  : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
              }`}
            >
              {sidebarWidth <= 270 ? 'Default' : sidebarWidth >= 340 ? 'Wide' : 'Expanded'} (
              {sidebarWidth || 260}px)
            </span>
          </div>

          <p className={`text-xs mb-4 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
            Slide the width of the sidebar from default to wide so longer space titles and labels are completely visible.
          </p>

          <div className="space-y-3">
            <input
              type="range"
              min={240}
              max={400}
              step={4}
              value={sidebarWidth || 260}
              onChange={(e) => onSidebarWidthChange(Number(e.target.value))}
              className="w-full h-2 rounded-lg cursor-pointer"
            />

            <div className="flex items-center justify-between gap-2 pt-1">
              {[
                { label: 'Default (260px)', val: 260, active: sidebarWidth <= 270 },
                {
                  label: 'Medium (320px)',
                  val: 320,
                  active: sidebarWidth > 270 && sidebarWidth < 340,
                },
                { label: 'Wide (380px)', val: 380, active: sidebarWidth >= 340 },
              ].map((preset) => (
                <button
                  key={preset.val}
                  type="button"
                  onClick={() => onSidebarWidthChange(preset.val)}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold border transition cursor-pointer text-center ${
                    preset.active
                      ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                      : isLight
                      ? 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300 shadow-sm'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Section: Right Floating Panel & Section Indicators */}
        {onToggleRightFloatingPanel && (
          <div className="mb-7 space-y-3.5">
            <div className="flex items-center gap-2 mb-1">
              <PanelRight className="w-4 h-4 text-blue-500" />
              <h4
                className={`text-xs font-bold uppercase tracking-wider ${
                  isLight ? 'text-slate-800' : 'text-slate-200'
                }`}
              >
                Section Navigation & Floating Panel
              </h4>
            </div>

            {onToggleSectionActiveDot && (
              <ToggleRow
                title="Live Status Dots on Active Sections"
                description="Display a blinking green dot on this window's active section and a purple dot on sections with spaces open in other windows."
                checked={showSectionActiveDot !== false}
                onToggle={onToggleSectionActiveDot}
                isLight={isLight}
              />
            )}

            <ToggleRow
              title="Right Floating Panel"
              description="Keep sections compact in the left sidebar and open a floating panel on the right (pushing the canvas) to display spaces when a section is clicked."
              checked={Boolean(rightFloatingPanel)}
              onToggle={onToggleRightFloatingPanel}
              isLight={isLight}
            />

            {onRightPanelWidthChange && (
              <div
                className={`p-4 rounded-xl border ${
                  isLight ? 'bg-slate-50 border-slate-200 shadow-sm' : 'bg-slate-950 border-slate-750'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-2">
                    <PanelRight className="w-4 h-4 text-blue-500" />
                    <h4
                      className={`text-xs font-bold uppercase tracking-wider ${
                        isLight ? 'text-slate-800' : 'text-slate-200'
                      }`}
                    >
                      Right Floating Panel Width
                    </h4>
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-blue-500/15 text-blue-400 border-blue-500/30">
                    {rightPanelWidth <= 210 ? 'Compact' : rightPanelWidth >= 280 ? 'Wide' : 'Default'} ({rightPanelWidth || 240}px)
                  </span>
                </div>
                <p className={`text-xs mb-3.5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
                  Adjust the width of the right floating panel independently from the left sidebar.
                </p>
                <div className="space-y-3">
                  <input
                    type="range"
                    min={180}
                    max={360}
                    step={4}
                    value={rightPanelWidth || 240}
                    onChange={(e) => onRightPanelWidthChange(Number(e.target.value))}
                    className="w-full h-2 rounded-lg cursor-pointer"
                  />
                  <div className="flex items-center justify-between gap-2 pt-1">
                    {[
                      { label: 'Compact (200px)', val: 200, active: rightPanelWidth <= 210 },
                      { label: 'Default (240px)', val: 240, active: rightPanelWidth > 210 && rightPanelWidth < 280 },
                      { label: 'Wide (300px)', val: 300, active: rightPanelWidth >= 280 },
                    ].map((preset) => (
                      <button
                        key={preset.val}
                        type="button"
                        onClick={() => onRightPanelWidthChange(preset.val)}
                        className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold border transition cursor-pointer text-center ${
                          preset.active
                            ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                            : isLight
                            ? 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300 shadow-sm'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Section 2: Dashboard Canvas Theme */}
        <div className="mb-7">
          <div className="flex items-center gap-2 mb-1.5">
            <Layout className="w-4 h-4 text-emerald-500" />
            <h4
              className={`text-xs font-bold uppercase tracking-wider ${
                isLight ? 'text-slate-800' : 'text-slate-200'
              }`}
            >
              Dashboard & Canvas Theme
            </h4>
          </div>
          <p className={`text-xs mb-3.5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
            Color scheme for tabs, resources, markdown notes, and tasks.
          </p>

          <div className="grid grid-cols-2 gap-4">
            <ThemeOptionCard
              mode="dark"
              variant="dashboard"
              title="Dark Dashboard"
              subtitle="Obsidian charcoal background"
              isSelected={dashboardTheme === 'dark'}
              isLight={isLight}
              onClick={() => onDashboardThemeChange('dark')}
            />
            <ThemeOptionCard
              mode="light"
              variant="dashboard"
              title="Light Dashboard"
              subtitle="Clean white workspace"
              isSelected={dashboardTheme === 'light'}
              isLight={isLight}
              onClick={() => onDashboardThemeChange('light')}
            />
          </div>
        </div>

        {/* Section 3: Accent Color Palette */}
        <div className="mb-7">
          <div className="flex items-center gap-2 mb-1.5">
            <Pipette className="w-4 h-4 text-pink-500" />
            <h4
              className={`text-xs font-bold uppercase tracking-wider ${
                isLight ? 'text-slate-800' : 'text-slate-200'
              }`}
            >
              Accent Color
            </h4>
          </div>
          <p className={`text-xs mb-3.5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
            Primary highlight color for active tabs, checkboxes, primary buttons, and focus states.
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            {ACCENT_PRESETS.map((item) => {
              const isSelected = (accentColor || DEFAULT_ACCENT_COLOR).toLowerCase() === item.hex.toLowerCase();
              return (
                <button
                  key={item.hex}
                  onClick={() => onAccentColorChange(item.hex)}
                  title={item.name}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                    isSelected
                      ? 'ring-2 ring-blue-500 border-white shadow-md'
                      : isLight
                      ? 'bg-white border-slate-300 hover:bg-slate-50'
                      : 'bg-slate-950 border-slate-700 hover:bg-slate-900'
                  }`}
                >
                  <span
                    className="w-4 h-4 rounded-full flex items-center justify-center shadow-inner flex-shrink-0"
                    style={{ backgroundColor: item.hex, color: getContrastTextColor(item.hex) }}
                  >
                    {isSelected && <Check className="w-2.5 h-2.5" />}
                  </span>
                  <span className={isLight ? 'text-slate-800' : 'text-slate-200'}>{item.name}</span>
                </button>
              );
            })}

            <div
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border ${
                isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'
              }`}
              title="Choose custom hex color"
            >
              <input
                type="color"
                value={accentColor || DEFAULT_ACCENT_COLOR}
                onChange={(e) => onAccentColorChange(e.target.value)}
                className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
              />
              <span
                className={`text-xs font-mono font-bold ${
                  isLight ? 'text-slate-700' : 'text-slate-300'
                }`}
              >
                {accentColor || DEFAULT_ACCENT_COLOR}
              </span>
            </div>
          </div>
        </div>

        {/* Section 4: Dark Mode Theme Tone */}
        <div className="mb-7">
          <div className="flex items-center gap-2 mb-1.5">
            <Moon className="w-4 h-4 text-blue-400" />
            <h4
              className={`text-xs font-bold uppercase tracking-wider ${
                isLight ? 'text-slate-800' : 'text-slate-200'
              }`}
            >
              Dark Mode Tone & Palette
            </h4>
          </div>
          <p className={`text-xs mb-3.5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
            Select your preferred dark surface tone. Applies when dark mode is enabled.
          </p>

          <div className="grid grid-cols-3 gap-2.5">
            {DARK_PALETTES.map((pal) => {
              const isSelected = (darkPalette || 'obsidian') === pal.id;
              return (
                <div
                  key={pal.id}
                  onClick={() => onDarkPaletteChange(pal.id)}
                  className={`p-2.5 rounded-xl border-2 cursor-pointer transition text-left ${
                    isSelected
                      ? 'border-blue-500 ring-2 ring-blue-500 shadow-md'
                      : isLight
                      ? 'bg-white border-slate-200 hover:border-slate-300'
                      : 'bg-slate-950 border-slate-700 hover:border-slate-500'
                  }`}
                >
                  <div
                    className="w-full h-8 rounded-lg mb-2 p-1 flex gap-1 border border-white/10 shadow-inner"
                    style={{ backgroundColor: pal.bg }}
                  >
                    <div className="w-1/3 h-full rounded" style={{ backgroundColor: pal.card }} />
                    <div
                      className="flex-1 h-full rounded opacity-75"
                      style={{ backgroundColor: pal.card }}
                    />
                  </div>
                  <div
                    className={`font-bold text-xs truncate ${
                      isLight ? 'text-slate-900' : 'text-white'
                    }`}
                  >
                    {pal.name}
                  </div>
                  <div
                    className={`text-[10px] truncate ${
                      isLight ? 'text-slate-500' : 'text-slate-400'
                    }`}
                  >
                    {pal.desc}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Section 5: Light Mode Theme Tone */}
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <Sun className="w-4 h-4 text-amber-500" />
            <h4
              className={`text-xs font-bold uppercase tracking-wider ${
                isLight ? 'text-slate-800' : 'text-slate-200'
              }`}
            >
              Light Mode Tone & Palette
            </h4>
          </div>
          <p className={`text-xs mb-3.5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
            Select your preferred light surface tone. Applies when light mode is enabled.
          </p>

          <div className="grid grid-cols-3 gap-2.5">
            {LIGHT_PALETTES.map((pal) => {
              const isSelected = (lightPalette || 'snow') === pal.id;
              return (
                <div
                  key={pal.id}
                  onClick={() => onLightPaletteChange(pal.id)}
                  className={`p-2.5 rounded-xl border-2 cursor-pointer transition text-left ${
                    isSelected
                      ? 'border-blue-500 ring-2 ring-blue-500 shadow-md'
                      : isLight
                      ? 'bg-white border-slate-200 hover:border-slate-300'
                      : 'bg-slate-950 border-slate-700 hover:border-slate-500'
                  }`}
                >
                  <div
                    className="w-full h-8 rounded-lg mb-2 p-1 flex gap-1 border border-slate-300 shadow-inner"
                    style={{ backgroundColor: pal.bg }}
                  >
                    <div
                      className="w-1/3 h-full rounded border border-slate-200"
                      style={{ backgroundColor: pal.card }}
                    />
                    <div
                      className="flex-1 h-full rounded border border-slate-200"
                      style={{ backgroundColor: pal.card }}
                    />
                  </div>
                  <div
                    className={`font-bold text-xs truncate ${
                      isLight ? 'text-slate-900' : 'text-white'
                    }`}
                  >
                    {pal.name}
                  </div>
                  <div
                    className={`text-[10px] truncate ${
                      isLight ? 'text-slate-500' : 'text-slate-400'
                    }`}
                  >
                    {pal.desc}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
