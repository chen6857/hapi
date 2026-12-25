import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { Hono } from 'hono'
import { ProjectRemoval } from '../../sync/projectRemoval'
import { Store } from '../../store'
import { SyncEngine } from '../../sync/syncEngine'
import { RpcRegistry } from '../../socket/rpcRegistry'
import type { RpcGateway } from '../../sync/rpcGateway'
import type { WebAppEnv } from '../middleware/auth'
import { createSessionsRoutes } from './sessions'

describe('HAPI project removal', () => {
    let store: Store
    let engine: SyncEngine
    let app: Hono<WebAppEnv>
    const scope = { machineId: 'mac', directory: '/work/project' }
    const create = (tag: string, extra: object = {}, ns = 'ns') =>
        engine.getOrCreateSession(tag, {
            path: scope.directory, machineId: scope.machineId, host: 'mac', flavor: 'codex', ...extra
        }, null, ns)
    const post = (action: string, data: unknown) => app.request('/api/projects/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    })

    beforeEach(() => {
        store = new Store(':memory:')
        engine = new SyncEngine(store, {} as never, new RpcRegistry(), { broadcast() {} } as never)
        app = new Hono<WebAppEnv>()
        app.use('*', async (c, next) => { c.set('namespace', 'ns'); await next() })
        app.route('/api', createSessionsRoutes(() => engine))
    })
    afterEach(() => { engine.stop(); store.close() })

    it('removes only the confirmed directory and worktrees in the current namespace and machine', async () => {
        const a = create('one')
        const b = create('two', { path: '/other/tree', worktree: { basePath: scope.directory, name: 'tree', branch: 'test' } })
        const others = [
            create('other-host', { machineId: 'other' }), create('other-ns', {}, 'other'),
            create('nested', { path: '/work/project/sub' }), create('same-name', { path: '/else/project' })
        ]
        const preview = await post('removal-preview', scope)
        expect(preview.status).toBe(200)
        const target = ProjectRemoval.parse(await preview.json())
        expect(target.sessions).toHaveLength(2)
        expect((await post('remove', scope)).status).toBe(400)
        expect((await post('remove', { ...target, namespace: 'other' })).status).toBe(400)
        expect((await post('remove', { ...target, sessions: target.sessions.slice(1) })).status).toBe(409)
        expect((await post('remove', target)).status).toBe(200)
        for (const s of [a, b]) expect(engine.getSession(s.id)).toBeFalsy()
        for (const s of others) expect(engine.getSession(s.id)).toBeTruthy()
    })

    for (const changed of [false, true]) {
        it(`verifies pending exits without stopping any process, changed=${changed}`, async () => {
            const a = create('one', {
                codexSessionId: 'native', codexResumePending: { machineId: scope.machineId, nativeSessionId: 'native' }
            })
            const b = create('two')
            const rpc = (engine as unknown as { rpcGateway: RpcGateway }).rpcGateway
            let stops = 0
            rpc.stopRunnerSession = async () => { stops++; return 'stopped' }
            rpc.verifySessionExit = async (machineId, sid) => {
                if (changed) engine.handleSessionAlive({ sid: b.id, time: Date.now(), mode: 'remote' })
                return machineId === scope.machineId && sid === a.id
            }
            const response = await post('remove', engine.previewProjectRemoval('ns', scope))
            expect(response.status).toBe(changed ? 409 : 200)
            expect(stops).toBe(0)
            expect(Boolean(store.sessions.getSession(b.id))).toBe(changed)
            expect(Boolean(engine.getSession(a.id)?.metadata?.codexResumePending)).toBe(changed)
        })
    }

    for (const mode of ['active', 'new', 'message', 'queue', 'idle', 'pending', 'rollback']) {
        it('preserves the entire project on ' + mode, async () => {
            const a = create('one')
            const b = create('two', mode === 'idle' ? { lifecycleState: 'idle' } : mode === 'pending' ? {
                codexSessionId: 'native', codexResumePending: { machineId: scope.machineId, nativeSessionId: 'native' }
            } : {})
            if (mode === 'queue') store.messages.addMessage(b.id, { role: 'user' }, 'queued', Date.now() + 60000)
            const target = engine.previewProjectRemoval('ns', scope)
            if (mode === 'active') engine.handleSessionAlive({ sid: b.id, time: Date.now(), mode: 'remote' })
            if (mode === 'new') create('third')
            if (mode === 'message') store.messages.addMessage(a.id, { role: 'agent', content: 'new' })
            let checks = 0
            if (mode === 'pending') {
                const rpc = (engine as unknown as { rpcGateway: RpcGateway }).rpcGateway
                rpc.verifySessionExit = async () => { checks++; return false }
            }
            if (mode === 'rollback') {
                const original = store.sessions.deleteSession.bind(store.sessions)
                store.sessions.deleteSession = (id, ns) => id === target.sessions[1]!.id ? false : original(id, ns)
                await expect(engine.removeProject('ns', target)).rejects.toThrow('Failed to delete')
            } else {
                expect((await post('remove', target)).status).toBe(409)
            }
            if (mode === 'pending') expect(checks).toBe(1)
            for (const s of [a, b]) {
                expect(store.sessions.getSession(s.id)).toBeTruthy()
                expect(engine.getSessions().some(row => row.id === s.id)).toBe(true)
            }
        })
    }
})
