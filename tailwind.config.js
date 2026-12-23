// Tailwind: paleta slate + cor da marca configurável (variáveis CSS --brand-*, geradas a partir da cor da instituição)
const shade = (n) => `rgb(var(--brand-${n}) / <alpha-value>)`;
module.exports = {
  content: ['./src/**/*.{js,jsx}', './server/**/*.js', './public/player/*.js'],
  darkMode: 'class',
  safelist: [{ pattern: /^bg-brand-(50|100|200|300|400|500|600|700|800|900)$/ }],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Noto Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        dyslexic: ['"OpenDyslexic"', '"Comic Sans MS"', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: { brand: Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((n) => [n, shade(n)])) },
    },
  },
  plugins: [],
};
