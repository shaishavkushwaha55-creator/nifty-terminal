import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Build ek hi index.html banata hai (saara JS aur CSS andar), taaki bina Node ke double-click se chale.
export default defineConfig({ base: './', plugins: [react(), viteSingleFile()] });
