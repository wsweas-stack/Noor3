import { mergeConfig } from 'vite';
import config from './vite.config.js';

export default mergeConfig(config, {
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3001',
    },
  },
});
