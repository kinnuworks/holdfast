import { describe, expect, it } from 'vitest'
import { buildApp } from '../app'
import { Session } from './session'

const fakeSession = { snapshot: async () => [], propose: async () => ({ planId: null, plan: { ok: false, cap: 1, reason: 'x' }, positions: [] }), arm: async () => ({ placed: [], kept: [] }) } as unknown as Session
const deps = { session: fakeSession, token: 't0k', closes: async () => [] }

describe('holdfast routes', () => {
  it('refuses calls without the pairing token', async () => {
    const res = await buildApp(deps).request('/api/hf/state')
    expect(res.status).toBe(401)
  })
  it('says loudly when no exchange key is set', async () => {
    const res = await buildApp({ ...deps, session: null }).request('/api/hf/state', { headers: { Authorization: 'Bearer t0k' } })
    expect(res.status).toBe(503)
    expect((await res.json()).error).toMatch(/exchange key/)
  })
  it('rejects a plan it cannot read instead of guessing', async () => {
    const res = await buildApp(deps).request('/api/hf/plan', { method: 'POST', headers: { Authorization: 'Bearer t0k', 'Content-Type': 'application/json' }, body: JSON.stringify({ transcript: 'hello there' }) })
    expect(res.status).toBe(422)
  })
})
