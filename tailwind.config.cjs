// Gera o CSS do site público (barbearia-cheres-main/style.css). Rodar `npm run build:css` depois de mudar
// classes no index.html, app.js, site.js ou privacidade.html. O admin.html continua com o Tailwind do CDN.
module.exports = {
  content: [
    './barbearia-cheres-main/index.html',
    './barbearia-cheres-main/privacidade.html',
    './barbearia-cheres-main/app.js',
    './barbearia-cheres-main/site.js'
  ],
  theme: {
    extend: {
      colors: {
        ink: '#0a0a0a',
        coal: { DEFAULT: '#121212', 2: '#181818', 3: '#222222' },
        bone: '#f2efe8'
      },
      fontFamily: {
        display: ['"Bebas Neue"', 'Impact', 'sans-serif'],
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif']
      }
    }
  }
};
