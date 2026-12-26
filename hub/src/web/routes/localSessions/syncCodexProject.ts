import { MACHINE_CAPABILITIES } from '@hapi/protocol/runnerCapabilities'
import type { LocalTranscript } from '@hapi/protocol/localTranscript'
import type { Machine, SyncEngine } from '../../../sync/syncEngine'
import type { Store } from '../../../store'
import { collectImportCandidates } from './matchContentPrefix'
import { importLocalTranscript } from './importLocalTranscript'
import { CODEX_LOCAL_SESSION_SOURCE as source } from './sources'

export async function syncCodexProject(
    store: Store, engine: SyncEngine, namespace: string, machine: Machine, cwd: string
) {
    // Older runners silently truncate the machine-wide history at 200 rows.
    if (!machine.metadata?.capabilities?.includes(MACHINE_CAPABILITIES.CodexProjectSync)) return null
    const list = (sessionIds?: string[]) => engine.listLocalSessionsForMachine(machine.id, {
        flavor: 'codex', cwd, projectOnly: true, sessionIds
    })
    const summaries = await list().catch(() => null)
    if (!summaries?.success) return null
    const known = new Set<string>()
    for (const { metadata } of collectImportCandidates(store, namespace, () => engine)) {
        if (!metadata || (metadata.machineId && metadata.machineId !== machine.id)) continue
        for (const key of source.nativeIdKeys) {
            const id = metadata[key]
            if (typeof id === 'string') known.add(id)
        }
    }
    const ids = new Set(summaries.sessions.filter(row =>
        row.flavor === 'codex' && row.cwd === cwd && !('messages' in row)
    ).map(row => row.id))
    const missing = [...ids].filter(id => !known.has(id))
    const result = { imported: 0, skipped: ids.size - missing.length, failed: 0 }
    // Bound full transcript payloads. Each import commits independently.
    const batchSize = 10
    for (let offset = 0; offset < missing.length; offset += batchSize) {
        const batch = missing.slice(offset, offset + batchSize)
        const fetched = await list(batch).catch(() => null)
        if (!fetched?.success) {
            result.failed += batch.length
            continue
        }
        const rows = new Map(fetched.sessions.filter((row): row is LocalTranscript =>
            row.flavor === 'codex' && row.cwd === cwd && 'messages' in row
        ).map(row => [row.id, row]))
        for (const id of batch) {
            const transcript = rows.get(id)
            if (!transcript?.messages.length) {
                result.failed++
                continue
            }
            const outcome = await importLocalTranscript({
                store, engine, namespace, source, transcript, machine, request: { createOnly: true }
            }).catch(() => null)
            if (outcome?.action === 'created') result.imported++
            else if (outcome?.action === 'unchanged') result.skipped++
            else result.failed++
        }
    }
    return result
}
