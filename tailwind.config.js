/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 950: '#050a14', 900: '#08111f', 800: '#0c1a2e', 700: '#132642' },
        pitch: { 300: '#8dff6a', 400: '#5cf23c', 500: '#2fe01b', 600: '#16b30b' },
        gold: { 300: '#ffe08a', 400: '#ffc94a', 500: '#f5b21a', 600: '#c98a06' },
      },
      fontFamily: {
        display: ['"Bebas Neue"', '"Arial Narrow"', 'Impact', 'sans-serif'],
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        glow: '0 0 30px rgba(92,242,60,.25)',
        gold: '0 0 35px rgba(255,201,74,.3)',
        panel: '0 24px 60px -24px rgba(0,0,0,.8)',
      },
      backgroundImage: {
        'pitch-grad': 'radial-gradient(circle at 50% 0%, rgba(92,242,60,.18), transparent 55%)',
        'gold-grad': 'linear-gradient(135deg,#ffe08a,#f5b21a 45%,#c98a06)',
      },
      keyframes: {
        flash: { '0%,100%': { opacity: '1' }, '50%': { opacity: '.45' } },
        ticker: { from: { transform: 'translateX(0)' }, to: { transform: 'translateX(-50%)' } },
        pulseRing: {
          '0%': { transform: 'scale(.8)', opacity: '.8' },
          '100%': { transform: 'scale(1.8)', opacity: '0' },
        },
      },
      animation: {
        flash: 'flash .55s ease-in-out infinite',
        ticker: 'ticker 32s linear infinite',
        pulseRing: 'pulseRing 1.6s ease-out infinite',
      },
    },
  },
  plugins: [],
};
