export interface ThemeOption {
  id: string;
  label: string;
  desc: string;
  dot: string;
  isDark: boolean;
  /** RGB tint for subtle ambient canvas particles (null disables particles). */
  particleRgb: string | null;
  particleLabel?: string;
}

export const THEMES: ThemeOption[] = [
  { id: 'midnight', label: 'Midnight Snow', desc: 'Obsidian dark + subtle snowfall', dot: '#08080a', isDark: true, particleRgb: '235, 240, 255', particleLabel: 'Snowfall' },
  { id: 'obsidian', label: 'Obsidian OLED', desc: 'Pure #000 black + violet stardust', dot: '#000000', isDark: true, particleRgb: '180, 165, 255', particleLabel: 'Stardust' },
  { id: 'nord', label: 'Nord Frost', desc: 'Arctic slate + frost motes', dot: '#101824', isDark: true, particleRgb: '165, 228, 248', particleLabel: 'Frost' },
  { id: 'emerald', label: 'Emerald Pine', desc: 'Deep forest + subtle fireflies', dot: '#07140f', isDark: true, particleRgb: '125, 232, 178', particleLabel: 'Fireflies' },
  { id: 'ocean', label: 'Abyssal Ocean', desc: 'Deep sapphire + azure drift', dot: '#06121e', isDark: true, particleRgb: '120, 195, 255', particleLabel: 'Motes' },
  { id: 'crimson', label: 'Velvet Dusk', desc: 'Warm burgundy + ember glow', dot: '#160b11', isDark: true, particleRgb: '255, 165, 185', particleLabel: 'Embers' },
  { id: 'cyber', label: 'Cyber Neon', desc: 'Synthwave ink + plasma sparks', dot: '#0c0818', isDark: true, particleRgb: '215, 140, 255', particleLabel: 'Sparks' },
  { id: 'dark', label: 'Warm Studio', desc: 'Clean charcoal tone', dot: '#1b1917', isDark: true, particleRgb: null },
  { id: 'sepia', label: 'Warm Paper', desc: 'Classic parchment reading tone', dot: '#ede3d2', isDark: false, particleRgb: null },
  { id: 'light', label: 'Daylight', desc: 'Crisp alabaster canvas', dot: '#f5f2ec', isDark: false, particleRgb: null },
  { id: 'system', label: 'System Auto', desc: 'Follow OS light or dark', dot: 'linear-gradient(135deg, #f5f2ec 50%, #1b1917 50%)', isDark: false, particleRgb: null },
];

export const DARK_THEMES = new Set(THEMES.filter((t) => t.isDark).map((t) => t.id));

export const UI_FONTS = [
  { id: 'sans', label: 'Default Sans', sample: 'Inter · Clean geometric' },
  { id: 'jakarta', label: 'Plus Jakarta', sample: 'Crisp studio interface' },
  { id: 'serif', label: 'Editorial Serif', sample: 'Classic editorial chrome' },
] as const;

export const CHAT_FONTS = [
  { id: 'sans', label: 'Default Sans', sample: 'Clean neutral prose' },
  { id: 'serif', label: 'Claude Serif', sample: 'Book-like longform reading' },
  { id: 'lora', label: 'Warm Lora', sample: 'Balanced literary serif' },
  { id: 'mono', label: 'Tech Mono', sample: 'JetBrains developer font' },
] as const;

export function applyThemeToDom(pref: string) {
  const clean = pref || 'midnight';
  localStorage.setItem('cortex-appearance', clean);
  const osDark = typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = DARK_THEMES.has(clean) || (clean === 'system' && osDark);
  const el = document.documentElement;
  el.classList.toggle('dark', dark);
  el.classList.toggle('midnight', clean === 'midnight');
  el.setAttribute('data-theme', clean);
}

export function applyFontsToDom(uiFont?: string | null, chatFont?: string | null) {
  const ui = uiFont || localStorage.getItem('cortex-ui-font') || 'sans';
  const chat = chatFont || localStorage.getItem('cortex-chat-font') || 'sans';
  localStorage.setItem('cortex-ui-font', ui);
  localStorage.setItem('cortex-chat-font', chat);
  document.documentElement.setAttribute('data-ui-font', ui);
  document.documentElement.setAttribute('data-chat-font', chat);
}
