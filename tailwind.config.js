/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}', './preview-harness/app.tsx'],
  theme: {
    extend: {
      colors: {
        ...Object.fromEntries(['primary', 'neutral'].map(name => [name, Object.fromEntries(
          [50,100,200,300,400,500,600,700,800,900].map(step => [step, `rgb(var(--${name}-${step}) / <alpha-value>)`])
        )])),
        ...Object.fromEntries(['canvas', 'paper', 'line', 'success', 'warning', 'danger', 'info', 'success-soft', 'warning-soft', 'danger-soft', 'info-soft'].map(name => [name, `rgb(var(--${name}) / <alpha-value>)`])),
      },
      fontSize: Object.fromEntries(['micro','caption','body','section','screen','display','hero'].map(name => [name, [`var(--type-${name})`, { lineHeight: `var(--leading-${name})` }]])),
      spacing: { page: 'var(--space-page)', card: 'var(--space-card)', touch: 'var(--touch)', action: 'var(--action)', tile: 'var(--tile)' },
      borderRadius: { card: 'var(--radius-card)', control: 'var(--radius-control)', pill: 'var(--radius-pill)' },
      boxShadow: { card: 'var(--shadow-card)', floating: 'var(--shadow-floating)' },
    },
  },
  plugins: [],
};
