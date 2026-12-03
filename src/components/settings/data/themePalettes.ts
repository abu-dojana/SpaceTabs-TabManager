import type { DarkPalette, LightPalette } from '@/services/settings';

export const ACCENT_PRESETS = [
  { name: 'Warm Peach', hex: '#f5be86' },
  { name: 'Sakura Rose', hex: '#d76d9b' },
  { name: 'Ocean Blue', hex: '#2563eb' },
  { name: 'Royal Indigo', hex: '#6366f1' },
  { name: 'Violet Purple', hex: '#8b5cf6' },
  { name: 'Emerald Green', hex: '#10b981' },
  { name: 'Sakura Blossom', hex: '#ec4899' },
  { name: 'Crimson Rose', hex: '#f43f5e' },
  { name: 'Amber Gold', hex: '#f59e0b' },
  { name: 'Ocean Cyan', hex: '#06b6d4' },
  { name: 'Sunset Orange', hex: '#f97316' },
] as const;

export const DARK_PALETTES: readonly {
  id: DarkPalette;
  name: string;
  bg: string;
  card: string;
  desc: string;
}[] = [
  { id: 'obsidian', name: 'Obsidian Charcoal', bg: '#0a0a0c', card: '#131316', desc: 'Carbon graphite' },
  { id: 'midnight', name: 'Midnight OLED', bg: '#000000', card: '#0a0a0c', desc: 'True #000000 OLED' },
  { id: 'indigo', name: 'Space Indigo', bg: '#04060e', card: '#0d1226', desc: 'Milky Way & stars' },
  { id: 'afterglow', name: 'Sakura Afterglow', bg: '#171827', card: '#252439', desc: 'Twilight pink-violet' },
  { id: 'slate', name: 'Deep Slate', bg: '#080e1a', card: '#111829', desc: 'Moonlit blueprint' },
  { id: 'forest', name: 'Forest Dark', bg: '#060d0a', card: '#0f1d16', desc: 'Starry pines & mist' },
  { id: 'purplespace', name: 'Purple Space', bg: '#090412', card: '#160c28', desc: 'Aurora & Saturn' },
];

export const LIGHT_PALETTES: readonly {
  id: LightPalette;
  name: string;
  bg: string;
  card: string;
  desc: string;
}[] = [
  { id: 'snow', name: 'Pure Snow', bg: '#f1f5f9', card: '#ffffff', desc: 'Crisp pure white' },
  { id: 'sakura', name: 'Sakura Blossom', bg: '#f7e3ec', card: '#fcf3f6', desc: 'Sakura & spring cream 🌸' },
  { id: 'zinc', name: 'Cool Zinc', bg: '#e5e8ee', card: '#f2f4f8', desc: 'Swiss studio grid' },
  { id: 'sky', name: 'Soft Sky', bg: '#dcebfa', card: '#ecf5fe', desc: 'Cumulus horizon' },
  { id: 'mint', name: 'Fresh Mint', bg: '#dcf0e5', card: '#ebf8f1', desc: 'Botanical mist' },
  { id: 'serenity', name: 'Purple Serenity', bg: '#e8e0f8', card: '#f2ecfc', desc: 'Pastel dusk waves' },
];
