import { defineConfig } from 'vite';

// Чисто статический сайт: собранная папка dist открывается с любого хостинга
// (и потом как мини-приложение Telegram). Пути относительные, ничего внешнего.
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 4000 },
  server: { host: '127.0.0.1' },
});
