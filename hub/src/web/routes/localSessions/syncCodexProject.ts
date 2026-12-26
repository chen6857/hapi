import { MACHINE_CAPABILITIES } from '@hapi/protocol/runnerCapabilities'
import type { Machine, SyncEngine } from '../../../sync/syncEngine'
import type { Store } from '../../../store'
import { collectImportCandidates } from './matchContentPrefix'
import { projectSyncTarget } from './projectSyncTarget'
import { importLocalTranscript } from './importLocalTranscript'
import { CODEX_LOCAL_SESSION_SOURCE as source } from './sources'

export async function syncCodexProject(
    store: Store, engine: SyncEngine, namespace: string, machine: Machine, cwd: string
) {
    // Require a reader that checks desktop turn boundaries at both reads.
    if (!machine.metadata?.capabilities?.includes(MACHINE_CAPABILITIES.CodexProjectIncremental)) return null
    const list = (sessionIds?: string[]) => engine.listLocalSessionsForMachine(machine.id, {
        flavor: 'codex', cwd, projectOnly: true, sessionIds
    })
    const summaries = await list().catch(() => null)
    if (!summaries?.success) return null
    const candidates = collectImportCandidates(store, namespace, () => engine)
    const result = { imported: 0, updated: 0, appended: 0, skipped: 0, busy: 0, conflicts: 0, failed: 0 }
    const conflictDetails: { title: string; reason: 'multiple_owners' | 'history_mismatch' }[] = []
    const targets = new Map<string, string | null>()
    const unique = new Map(summaries.sessions.filter(row =>
        row.flavor === 'codex' && row.cwd === cwd && !('messages' in row)
    ).map(row => [row.id, row]))
    for (const [id, row] of unique) {
        if (row.extra?.projectTurn !== 'idle') { result.busy++; continue }
        const check = projectSyncTarget(candidates, engine, machine.id, cwd, id)
        if (check.kind === 'busy') result.busy++
        else if (check.kind === 'skip') result.skipped++
        else if (check.kind === 'conflict') {
            result.conflicts++
            conflictDetails.push({ title: row.title || id, reason: 'multiple_owners' })
        }
        else targets.set(id, check.kind === 'existing' ? check.sessionId : null)
    }
    const ids = [...targets.keys()]
    // Bound full transcript payloads. Each import commits independently.
    const batchSize = 10
    for (let offset = 0; offset < ids.length; offset += batchSize) {
        const batch = ids.slice(offset, offset + batchSize)
        const fetched = await list(batch).catch(() => null)
        if (!fetched?.success) {
            result.failed += batch.length
            continue
        }
        const rows = new Map(fetched.sessions.filter(row =>
            row.flavor === 'codex' && row.cwd === cwd
        ).map(row => [row.id, row]))
        for (const id of batch) {
            const transcript = rows.get(id)
            if (transcript && (transcript.extra?.projectTurn !== 'idle'
                || transcript.modifiedAt !== unique.get(id)?.modifiedAt)) {
                result.busy++
                continue
            }
            if (!transcript || !('messages' in transcript) || !transcript.messages.length) {
                result.failed++
                continue
            }
            const outcome = await importLocalTranscript({
                store, engine, namespace, source, transcript, machine,
                request: { projectSync: { cwd, expectedId: targets.get(id)! } }
            }).catch(() => null)
            if (outcome?.action === 'created') result.imported++
            else if (outcome?.action === 'updated') {
                result.updated++
                result.appended += outcome.appended ?? 0
            } else if (outcome?.action === 'unchanged') result.skipped++
            else if (outcome?.error?.code === 'session_active') result.busy++
            else if (outcome?.error?.code === 'transcript_diverged') {
                result.conflicts++
                const owner = targets.get(id)
                const name = candidates.find(row => row.sessionId === owner)?.metadata?.name
                conflictDetails.push({ title: typeof name === 'string' && name ? name : transcript.title || id, reason: 'history_mismatch' })
            }
            else result.failed++
        }
    }
    return conflictDetails.length ? { ...result, conflictDetails } : result
}
