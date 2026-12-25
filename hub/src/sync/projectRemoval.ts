import { z } from 'zod'

export const ProjectScope = z.object({
    machineId: z.string().min(1),
    directory: z.string().min(1).refine(path => path.trim() === path && path !== 'Other')
}).strict()

export const ProjectRemoval = ProjectScope.extend({
    sessions: z.array(z.object({
        id: z.string().min(1),
        metadataVersion: z.number().int(),
        agentStateVersion: z.number().int(),
        contentRevision: z.number().int(),
        lastSeq: z.number().int(),
        updatedAt: z.number().int()
    }).strict()).min(1)
})

export type ProjectScope = z.infer<typeof ProjectScope>
export type ProjectRemoval = z.infer<typeof ProjectRemoval>

export class ProjectRemovalConflict extends Error {
    constructor(readonly code: 'project_changed' | 'project_busy' | 'codex_resume_unconfirmed') {
        super(code)
    }
}

// Match the sidebar's getSessionProjectPath, never a basename or a path prefix.
export function matchesProject(metadata: unknown, scope: ProjectScope): boolean {
    const m = metadata as { machineId?: unknown; path?: unknown; worktree?: { basePath?: unknown } } | null
    if (!m || m.machineId !== scope.machineId) return false
    const path = m.worktree ? m.worktree.basePath : m.path
    return typeof path === 'string' && path.trim() === scope.directory
}
