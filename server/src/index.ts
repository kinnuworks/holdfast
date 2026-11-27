import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { buildApp } from './app.js'

const app = buildApp()
// The built glasses app (app/dist) is served from the same origin for the browser preview.
app.use('/*', serveStatic({ root: '../app/dist' }))

const port = Number(process.env.PORT ?? 8787)
serve({ fetch: app.fetch, port }, info => console.log(`server listening on ${info.port}`))
