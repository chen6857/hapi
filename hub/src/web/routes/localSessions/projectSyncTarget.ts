import type { SyncEngine } from '../../../sync/syncEngine'
import type { ImportCandidate } from './matchContentPrefix'

// Never attach the source's messages to a fork, an ambiguous owner, an
// archive, or a same-named project on a different machine.
export function projectSyncTarget(candidates: ImportCandidate[], engine: SyncEngine,
    machineId: string, cwd: string, id: string) {
    const matches = candidates.filter(({ metadata: m }) =>
        (!m?.machineId || m.machineId === machineId)
        && (m?.codexSessionId === id || m?.codexSourceSessionId === id))
    if (!matches.length) return { kind: 'new' } as const
    if (matches.some(row => row.active)) return { kind: 'busy' } as const
    const owners = matches.filter(row => row.metadata?.codexSessionId === id)
    if (owners.length > 1) return { kind: 'conflict' } as const
    const owner = owners[0]
    const m = owner?.metadata
    if (!owner?.persisted || m?.flavor !== 'codex' || m.machineId !== machineId || m.path !== cwd
        || m.lifecycleState === 'archived' || m.lifecycleState === 'deleted') return { kind: 'skip' } as const
    if (engine.isCodexProjectSyncBusy(owner.sessionId)) return { kind: 'busy' } as const
    return { kind: 'existing', sessionId: owner.sessionId } as const
}
