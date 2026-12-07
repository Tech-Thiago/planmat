import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'

function syncPlanMatEngine(): Plugin {
  const copyEngine = () => {
    const srcDir = path.resolve(__dirname, '../planmat_engine')
    const destDir = path.resolve(__dirname, 'public/planmat_engine')
    fs.mkdirSync(destDir, { recursive: true })
    for (const file of fs.readdirSync(srcDir)) {
      if (file.endsWith('.py')) {
        fs.copyFileSync(path.join(srcDir, file), path.join(destDir, file))
      }
    }
  }

  return {
    name: 'sync-planmat-engine',
    buildStart: copyEngine,
    configureServer(server) {
      copyEngine()
      const srcDir = path.resolve(__dirname, '../planmat_engine')
      server.watcher.add(srcDir)
      server.watcher.on('change', (changedPath) => {
        if (changedPath.startsWith(srcDir) && changedPath.endsWith('.py')) {
          copyEngine()
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), syncPlanMatEngine()],
  worker: {
    format: 'es',
  },
})