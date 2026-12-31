import {quick} from './quick.mjs'

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/') {
      url.pathname = '/index.html'
      return env.ASSETS.fetch(new Request(url, request))
    }
    if (url.pathname !== '/api/quick') {
      return env.ASSETS.fetch(request)
    }
    const origin = request.headers.get('origin')
    if (origin && origin !== url.origin) {
      return Response.json({error:'请从原球房打开邀请'}, {status:403})
    }
    const type = request.headers.get('content-type') || ''
    if (request.method !== 'POST' || !type.toLowerCase().startsWith('application/json')) {
      return Response.json({error:'请求格式不符'}, {status:400})
    }
    return quick(request, env.DB)
  }
}
