import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react-swc';
import { agentBridgePlugin } from './server/agentBridgePlugin';

export default defineConfig({
  plugins: [react(), agentBridgePlugin()],
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('reactflow') || id.includes('@reactflow') || id.includes('d3-')) {
              return 'reactflow-vendor';
            }
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
