import http from 'node:http'

// Node-only half of instrumentation.js: send server fetches through HTTPS_PROXY when one is set
if (process.env.HTTPS_PROXY || process.env.HTTP_PROXY) http.setGlobalProxyFromEnv?.()
