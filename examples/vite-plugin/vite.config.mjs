import { defineConfig } from 'vite'
import { portableDoc } from './src/plugin.mjs'

export default defineConfig({ plugins: [portableDoc()] })
