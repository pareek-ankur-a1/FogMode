import { defineConfig, type Connect } from 'vite'
import { handleApi } from './server/http.ts'

function attachApi(server: { middlewares: Connect.Server }) {
  server.middlewares.use((req, res, next) => {
    if (req.url?.startsWith('/api/')) handleApi(req, res)
    else next()
  })
}

export default defineConfig({
  plugins: [{ name: 'railway-api', configureServer: attachApi, configurePreviewServer: attachApi }]
})
