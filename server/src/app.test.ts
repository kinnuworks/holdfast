import { describe, expect, it } from 'vitest'
import { buildApp } from './app'

describe('api', () => {
  it('reports health', async () => {
    const res = await buildApp().request('/api/health')
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true })
  })
})
