/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          sky: '#38bdf8',
          cinema: '#e50914',
          surface: '#0b1120',
          panel: '#111827'
        }
      }
    }
  },
  plugins: []
};
