/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{html,ts}'],
  safelist: [
    // Primary colors
    'bg-primary',
    'text-primary',
    'border-primary',
    'hover:bg-primary',
    // Status colors
    'bg-success',
    'bg-danger',
    'bg-warning',
    'text-white',
    'text-gray-700',
    'bg-gray-100',
    'bg-gray-200',
    'hover:bg-gray-200',
    'bg-green-100',
    'text-green-600',
    'bg-orange-500',
    'hover:bg-orange-600',
    'hover:bg-red-600',
    'animate-pulse',
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#00ACC1',
          light: '#26C6DA',
          dark: '#00838F',
        },
        success: '#43A047',
        danger: '#E53935',
        warning: '#FB8C00',
        surface: '#F5F7FA',
        'surface-dark': '#E8EDF2',
      },
      fontFamily: {
        sans: ['Poppins', 'sans-serif'],
      },
      borderRadius: {
        xl: '16px',
        '2xl': '20px',
      },
    },
  },
  plugins: [],
};
