/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        star: {
          primary: '#6B5BD6',
          deep: '#3B2A7A',
          pink: '#F6A8D8',
          cyan: '#9FE3F5',
          gold: '#F5D27A'
        }
      }
    }
  },
  plugins: []
};
