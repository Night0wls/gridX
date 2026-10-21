/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        gridx: {
          bg: '#090e15',
          panel: '#0f1722',
          card: '#172234',
          border: '#1e293b',
          cyan: '#00e5ff',
          emerald: '#34d399',
          amber: '#f59e0b',
          crimson: '#ff4757',
          violet: '#a855f7',
        }
      },
      fontFamily: {
        mono: ['"JetBrains Mono"', 'monospace'],
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      }
    },
  },
  plugins: [],
}
