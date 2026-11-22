/** @type {import('tailwindcss').Config} */

// Cool graphite neutrals with a faint violet cast (matches --text-* tokens).
const neutral = {
  50: '#F7F6F9',
  100: '#F1F0F4',
  200: '#E4E2E8',
  300: '#CFCCD5',
  400: '#A9A6AF',
  500: '#7E7A87',
  600: '#5F5B68',
  700: '#47444F',
  800: '#2E2B35',
  900: '#1D1B22',
  950: '#121016',
};
// Брендовые шкалы. Стандартные палитры Tailwind (emerald, rose, amber, blue…)
// переопределены ими, чтобы любой «ручной» цвет в разметке попадал в одну гамму
// Mezon: слива — бренд и акцент, шалфей — успех, кирпич — ошибка, охра — внимание.
const plum = {
  50: '#FAF3F7', 100: '#F4E4EE', 200: '#E9C8DC', 300: '#D9A1C2', 400: '#C374A2',
  500: '#AD558D', 600: '#9A3F7C', 700: '#7E3266', 800: '#5E2549', 900: '#4A1F3B', 950: '#2E1124',
};
const sage = {
  50: '#F0F7F3', 100: '#DCEFE4', 200: '#BADFCB', 300: '#8CC8A9', 400: '#5BAA83',
  500: '#2F9A69', 600: '#1E8A5A', 700: '#17704A', 800: '#15583C', 900: '#124832', 950: '#08281B',
};
const brick = {
  50: '#FDF3F2', 100: '#FBE3E1', 200: '#F6C6C1', 300: '#EE9D95', 400: '#E06C61',
  500: '#D44C40', 600: '#CC3A2F', 700: '#B02F25', 800: '#8E2820', 900: '#75251F', 950: '#40100C',
};
const ochre = {
  50: '#FDF7EE', 100: '#FAEBD3', 200: '#F4D5A6', 300: '#ECB86F', 400: '#E19A3E',
  500: '#D4831C', 600: '#C46F00', 700: '#965400', 800: '#7A4507', 900: '#64390B', 950: '#3A1F03',
};
const slateBlue = {
  50: '#F2F5FC', 100: '#E1E8F8', 200: '#C3D1F1', 300: '#97AFE4', 400: '#6585D2',
  500: '#3F66C2', 600: '#2556B5', 700: '#1F4794', 800: '#1D3B77', 900: '#1B335F', 950: '#111F3B',
};

// CSS-variable colours do not support Tailwind's `/opacity` modifier on their own
// (e.g. `bg-macos-blue/10` silently produced no CSS). color-mix restores it.
const withAlpha = (variable) => ({ opacityValue }) =>
  opacityValue === undefined || opacityValue === '1'
    ? `var(${variable})`
    : `color-mix(in srgb, var(${variable}) calc(${opacityValue} * 100%), transparent)`;

export default {
  // The app ships a single light theme. Using "class" keeps stray `dark:` utilities
  // from switching individual widgets to dark surfaces when the OS is in dark mode.
  darkMode: "class",
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Onest"', '"Inter"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"SF Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        // Brand accent (Mezon plum). `macos-blue` is kept as an alias because
        // most components were written against it and it always meant "primary".
        accent: {
          DEFAULT: withAlpha('--accent'),
          hover: withAlpha('--accent-hover'),
          active: withAlpha('--accent-active'),
          tint: withAlpha('--accent-tint'),
        },
        'macos-blue': withAlpha('--accent'),
        'macos-blue-hover': withAlpha('--accent-hover'),
        'macos-blue-active': withAlpha('--accent-active'),
        'status-blue': withAlpha('--color-blue'),

        // Neutral scale shared by gray/slate/zinc utilities so ad-hoc classes
        // land on the same graphite palette as the design tokens.
        gray: neutral,
        plum,
        sage,
        brick,
        ochre,
        // Сырые палитры Tailwind → брендовые шкалы
        blue: plum,
        purple: plum,
        violet: plum,
        fuchsia: plum,
        pink: plum,
        indigo: plum,
        green: sage,
        emerald: sage,
        teal: sage,
        lime: sage,
        red: brick,
        rose: brick,
        amber: ochre,
        yellow: ochre,
        orange: ochre,
        sky: slateBlue,
        cyan: slateBlue,
        slate: neutral,
        zinc: neutral,
        neutral: neutral,
        'macos-green': withAlpha('--color-green'),
        'macos-red': withAlpha('--color-red'),
        'macos-red-hover': withAlpha('--color-red-hover'),
        'macos-red-active': withAlpha('--color-red-active'),
        'macos-orange': withAlpha('--color-orange'),
        'macos-yellow': withAlpha('--color-yellow'),
        'macos-purple': withAlpha('--color-purple'),
        'macos-pink': withAlpha('--color-pink'),
        'macos-teal': withAlpha('--color-teal'),
        'macos-indigo': withAlpha('--color-indigo'),

        // Semantic Surfaces
        'bg-canvas': withAlpha('--bg-canvas'),
        'bg-grouped': withAlpha('--bg-grouped'),
        'bg-elevated': withAlpha('--bg-elevated'),
        'bg-inset': withAlpha('--bg-inset'),
        
        'surface-primary': withAlpha('--surface-primary'),
        'surface-secondary': withAlpha('--surface-secondary'),
        'surface-overlay': withAlpha('--surface-overlay'),

        // Text Colors
        'text-primary': withAlpha('--text-primary'),
        'text-secondary': withAlpha('--text-secondary'),
        'text-tertiary': withAlpha('--text-tertiary'),
        'text-quaternary': withAlpha('--text-quaternary'),
        'text-on-accent': withAlpha('--text-on-accent'),
        'text-success': withAlpha('--text-success'),
        'text-warning': withAlpha('--text-warning'),
        'text-danger': withAlpha('--text-danger'),
        'text-info': withAlpha('--text-info'),

        // Fill Colors
        'fill-primary': withAlpha('--fill-primary'),
        'fill-secondary': withAlpha('--fill-secondary'),
        'fill-tertiary': withAlpha('--fill-tertiary'),
        'fill-quaternary': withAlpha('--fill-quaternary'),

        // Tints
        'tint-blue': withAlpha('--accent-tint'),
        'tint-info': withAlpha('--tint-blue'),
        'tint-green': withAlpha('--tint-green'),
        'tint-red': withAlpha('--tint-red'),
        'tint-orange': withAlpha('--tint-orange'),
        'tint-purple': withAlpha('--tint-purple'),

        // Borders and Separators
        'separator': withAlpha('--separator'),
        'separator-opaque': withAlpha('--separator-opaque'),
        'border-card': withAlpha('--border-card'),
        'border-field': withAlpha('--border-field'),
      },
      // Shorthand text colours (`text-secondary`, `text-tertiary`…) are used
      // across ~550 call sites; map them onto the text tokens.
      textColor: {
        primary: withAlpha('--text-primary'),
        secondary: withAlpha('--text-secondary'),
        tertiary: withAlpha('--text-tertiary'),
        quaternary: withAlpha('--text-quaternary'),
      },
      // Short aliases already used across pages (`bg-surface`, `bg-canvas`,
      // `border-card`, `bg-muted`) that previously generated no CSS.
      backgroundColor: {
        surface: withAlpha('--surface-primary'),
        canvas: withAlpha('--bg-canvas'),
        muted: withAlpha('--fill-tertiary'),
      },
      borderColor: {
        card: withAlpha('--border-card'),
        field: withAlpha('--border-field'),
      },
      boxShadow: {
        'subtle': 'var(--shadow-subtle)',
        'card': 'var(--shadow-card)',
        'floating': 'var(--shadow-floating)',
        // legacy mappings
        mezon:          "var(--shadow-card)",
        glass:          "var(--shadow-subtle)",
        "glass-lg":     "var(--shadow-card)",
        "glass-xl":     "var(--shadow-floating)",
        "macos-btn":    "var(--shadow-subtle)",
        "macos-input":  "var(--shadow-subtle)",
        "macos-card":   "var(--shadow-card)",
        "macos-floating": "var(--shadow-floating)",
        "macos-window": "var(--shadow-floating)",
      },
      borderRadius: {
        macos:      "var(--radius-lg)",
        panel:      "var(--radius-xl)",
        pill:       "var(--radius-pill)",
        "macos-lg": "var(--radius-xl)",
        "macos-xl": "var(--radius-2xl)",
        window:     "var(--radius-3xl)",
      },
      spacing: {
        0.5: '2px',
        1: '4px',
        1.5: '6px',
        2: '8px',
        2.5: '10px',
        3: '12px',
        4: '16px',
        5: '20px',
        6: '24px',
        8: '32px',
        10: '40px',
        12: '48px',
        14: '56px',
        16: '64px',
      }
    },
  },
  plugins: [],
}
