import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Чисто статический сайт: собранная папка dist открывается с любого хостинга
// (и потом как мини-приложение Telegram). Пути относительные, ничего внешнего.
export default defineConfig({
  base: './',
  // @/… — путь от src/: свои приказы и цеха (src/custom/) пишут import … from '@/core/custom' откуда угодно
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 4000 },
  server: { host: '127.0.0.1' },
});
