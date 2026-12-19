import { defineConfig, type Connect } from 'vite'
import { handleApi } from './server/http.ts'

function attachApi(server: { middlewares: Connect.Server }) {
  server.middlewares.use((req, res, next) => {
    if (req.url?.startsWith('/api/')) handleApi(req, res)
    else next()
  })
}

export default defineConfig(({mode})=>mode==='deployed' ? {
  server:{proxy:{'/api/':{
    target:'https://99xaw9t624.execute-api.ap-southeast-2.amazonaws.com',
    changeOrigin:true,
    configure(proxy) {
      proxy.on('proxyReq', request=>{
        request.removeHeader('cookie')
        request.removeHeader('authorization')
      })
    }
  }}}
} : {
  plugins: [{ name:'railway-api',configureServer:attachApi,configurePreviewServer:attachApi }]
})
