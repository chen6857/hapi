import { useEffect, useState, type ReactNode } from 'react'
import { MutationObserver, useMutation, useQueryClient } from '@tanstack/react-query'
import { isLiveLifecycleState } from '@hapi/protocol'
import { ApiError, type ApiClient, type ProjectRemoval } from '@/api/client'
import { clearMessageWindow } from '@/lib/message-window-store'
import type { SessionSummary } from '@/types/api'
import { useTranslation } from '@/lib/use-translation'
import { useAddToast } from '@/lib/toast-context'
import { safeCopyToClipboard } from '@/lib/clipboard'
import { queryKeys } from '@/lib/query-keys'
import { usePlatform } from '@/hooks/usePlatform'
import { useLongPress } from '@/hooks/useLongPress'
import { useAnchoredMenu } from '@/hooks/useAnchoredMenu'
import { sessionArchiveMutationKey } from '@/hooks/mutations/useSessionActions'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ArchiveIcon, CopyIcon, PlusIcon, RefreshIcon } from '@/components/icons'

// Same liveness the hub archive route accepts.
export function isArchivable(session: SessionSummary): boolean {
    return session.active || isLiveLifecycleState(session.metadata?.lifecycleState)
}

/**
 * Sidebar project-group header row with a right-click / long-press menu.
 * `sessions` is the whole project group (not just the filtered rows), so
 * "Archive all" also reaches rows floated into the pinned sections.
 */
export function ProjectGroupRow(props: {
    className: string
    directory: string
    displayName: string
    sessions: SessionSummary[]
    api: ApiClient | null
    onClick?: () => void
    expanded?: boolean
    onNewSession?: () => void
    children: ReactNode
}) {
    const { directory, displayName, api, onClick, onNewSession } = props
    const { t } = useTranslation()
    const { haptic } = usePlatform()
    const addToast = useAddToast()
    const queryClient = useQueryClient()
    const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null)
    const [confirmOpen, setConfirmOpen] = useState(false)
    const [removing, setRemoving] = useState(false)
    const machineId = props.sessions[0]?.metadata?.machineId
    const hasProjectScope = api && machineId && directory !== 'Other' && directory.trim()
        && props.sessions.every(s => s.metadata?.machineId === machineId)
    const liveSessions = props.sessions.filter(isArchivable)

    const closeMenu = () => setMenuPoint(null)
    const { menuRef, menuStyle } = useAnchoredMenu({
        isOpen: menuPoint !== null,
        onClose: closeMenu,
        anchorPoint: menuPoint ?? { x: 0, y: 0 },
        align: 'start'
    })
    // Touch long-press and right-click only; taps keep the row's native click.
    const { onTouchStart, onTouchMove, onTouchCancel, onContextMenu } = useLongPress({
        onLongPress: (point) => {
            haptic.impact('medium')
            setMenuPoint(point)
        }
    })

    const sync = useMutation({
        mutationFn: async () => {
            if (!api || !machineId || !hasProjectScope) return
            try {
                const {
                    imported, skipped, failed, updated = 0, appended = 0, busy = 0, conflicts = 0, conflictDetails = []
                } = await api.syncProject(machineId, directory)
                addToast({
                    title: displayName,
                    body: imported || updated || busy || conflicts || failed
                        ? [
                            t('sessions.group.syncResult', { n: imported, updated, appended, s: skipped, busy, conflicts, f: failed }),
                            ...conflictDetails.map(({ title, reason }) => `${title} · ${reason === 'multiple_owners'
                                ? t('sessions.group.syncOwners') : t('sessions.group.syncHistory')}`)
                        ].join('\n')
                        : t('sessions.group.syncEmpty'),
                    sessionId: '', url: ''
                })
            } catch {
                addToast({ title: displayName, body: t('sessions.group.syncError'), sessionId: '', url: '' })
            } finally {
                void queryClient.invalidateQueries({ queryKey: queryKeys.sessions })
            }
        }
    })

    const archiveAll = useMutation({
        mutationFn: async () => {
            if (!api) return
            // Per-session archive key so row spinners and the delete dialog's
            // waiting-for-archive guard see each request.
            const results = await Promise.allSettled(liveSessions.map((s) => {
                const observer = new MutationObserver(queryClient, {
                    mutationKey: sessionArchiveMutationKey(s.id),
                    mutationFn: () => api.archiveSession(s.id)
                })
                // Detach once settled so the mutation can be garbage-collected.
                return observer.mutate().finally(() => observer.reset())
            }))
            void queryClient.invalidateQueries({ queryKey: queryKeys.sessions })
            const failed = results.filter((r) => r.status === 'rejected').length
            if (failed > 0) {
                addToast({
                    title: t('dialog.archive.error'),
                    body: t('dialog.archiveAll.failed', { n: failed, total: results.length }),
                    sessionId: '',
                    url: ''
                })
            }
        }
    })

    const run = (action: () => void) => () => {
        closeMenu()
        action()
    }
    const itemClassName = 'flex w-full items-center gap-3 rounded-md py-2 pl-3 pr-[42px] text-left text-base transition-colors hover:bg-[var(--app-subtle-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-link)]'
    const iconClassName = 'h-[18px] w-[18px] text-[var(--app-hint)]'

    return (
        <>
            <div
                className={props.className}
                style={{ WebkitTouchCallout: 'none' }}
                title={directory}
                role="button"
                tabIndex={0}
                aria-expanded={props.expanded}
                aria-haspopup="menu"
                onClick={onClick && (() => { if (!menuPoint) onClick() })}
                onKeyDown={(event) => {
                    // Ignore keys bubbling from the copy / new-session buttons.
                    if (event.target !== event.currentTarget) return
                    const menuKey = event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')
                    if (!menuKey && event.key !== 'Enter' && event.key !== ' ') return
                    event.preventDefault()
                    if (menuKey || !onClick) {
                        const rect = event.currentTarget.getBoundingClientRect()
                        setMenuPoint({ x: rect.left, y: rect.bottom })
                    } else {
                        onClick()
                    }
                }}
                onTouchStart={(event) => {
                    // Copy / new-session buttons keep plain taps; no long-press there.
                    if (!(event.target as Element).closest('button')) onTouchStart(event)
                }}
                onTouchMove={onTouchMove}
                onTouchCancel={onTouchCancel}
                onContextMenu={onContextMenu}
            >
                {props.children}
            </div>

            {menuPoint ? (
                <div
                    ref={menuRef}
                    role="menu"
                    aria-label={displayName}
                    className="fixed z-50 box-border w-max max-w-[calc(100vw-16px)] rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] p-1 shadow-lg animate-menu-pop"
                    style={menuStyle}
                >
                    <button
                        type="button"
                        role="menuitem"
                        className={itemClassName}
                        onClick={run(() => {
                            safeCopyToClipboard(directory).then(
                                () => haptic.notification('success'),
                                () => haptic.notification('error')
                            )
                        })}
                    >
                        <CopyIcon className={iconClassName} />
                        {t('file.menu.copyPath')}
                    </button>
                    {onNewSession ? (
                        <button type="button" role="menuitem" className={itemClassName} onClick={run(onNewSession)}>
                            <PlusIcon className={iconClassName} />
                            {t('sessions.group.new')}
                        </button>
                    ) : null}
                    {hasProjectScope ? (
                        <button type="button" role="menuitem" className={itemClassName}
                            disabled={sync.isPending} onClick={run(() => sync.mutate())}>
                            <RefreshIcon className={iconClassName} />
                            {t(sync.isPending ? 'sessions.group.syncing' : 'sessions.group.sync')}
                        </button>
                    ) : null}
                    {api && liveSessions.length > 0 ? (
                        <button type="button" role="menuitem" className={itemClassName} onClick={run(() => setConfirmOpen(true))}>
                            <ArchiveIcon className={iconClassName} />
                            {t('sessions.group.archiveAll')}
                        </button>
                    ) : null}
                    {hasProjectScope ? (
                        <button type="button" role="menuitem" className={`${itemClassName} text-red-500`}
                            onClick={run(() => setRemoving(true))}>
                            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
                            </svg>
                            {t('sessions.group.remove')}
                        </button>
                    ) : null}
                </div>
            ) : null}

            {removing && hasProjectScope && api && machineId ? (
                <RemoveProjectDialog key={JSON.stringify([machineId, directory])}
                    api={api} directory={directory} machineId={machineId} displayName={displayName}
                    busy={liveSessions.length > 0} onClose={() => setRemoving(false)} />
            ) : null}

            {confirmOpen ? (
                <ConfirmDialog
                    isOpen
                    onClose={() => setConfirmOpen(false)}
                    title={t('sessions.group.archiveAll')}
                    description={t('dialog.archiveAll.description', { n: liveSessions.length, name: displayName })}
                    confirmLabel={t('dialog.archive.confirm')}
                    confirmingLabel={t('dialog.archive.confirming')}
                    onConfirm={archiveAll.mutateAsync}
                    isPending={archiveAll.isPending}
                    destructive
                />
            ) : null}
        </>
    )
}

function RemoveProjectDialog(props: {
    api: ApiClient
    machineId: string
    directory: string
    displayName: string
    busy: boolean
    onClose: () => void
}) {
    const { api, machineId, directory, displayName, busy, onClose } = props
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const [target, setTarget] = useState<ProjectRemoval | null>(null)
    const [failed, setFailed] = useState(false)
    const [pending, setPending] = useState(false)
    // Snapshot once per dialog. Do not silently expand a confirmed selection on refetch.
    useEffect(() => {
        let cancelled = false
        api.previewProjectRemoval(machineId, directory).then(result => {
            if (cancelled) return
            if (result?.machineId !== machineId || result.directory !== directory || !result.sessions?.length) {
                setFailed(true)
                return
            }
            setTarget(result)
        }).catch(() => { if (!cancelled) setFailed(true) })
        return () => { cancelled = true }
    }, [api, machineId, directory])

    const description = failed ? t('project.remove.changed')
        : !target ? t('project.remove.loading')
        : t('project.remove.body', { name: displayName, n: target.sessions.length, machine: machineId, path: directory })
    return (
        <ConfirmDialog
            isOpen destructive onClose={onClose}
            title={t('sessions.group.remove')}
            description={busy ? description + '\n\n' + t('project.remove.busy') : description}
            confirmLabel={t('sessions.group.remove')}
            confirmingLabel={t('project.remove.pending')}
            isPending={pending}
            isConfirmDisabled={!target || busy || failed}
            onConfirm={async () => {
                if (!target || busy || failed || pending) return
                setPending(true)
                try {
                    await api.removeProject(target)
                    for (const { id } of target.sessions) {
                        queryClient.removeQueries({ queryKey: queryKeys.session(id) })
                        clearMessageWindow(id)
                    }
                } catch (error) {
                    const code = error instanceof ApiError ? error.code : undefined
                    throw new Error(t(code === 'project_busy' ? 'project.remove.busy'
                        : code === 'codex_resume_unconfirmed' ? 'dialog.confirmExit.failed'
                        : code === 'project_changed' ? 'project.remove.changed' : 'project.remove.failed'))
                } finally {
                    setPending(false)
                    void queryClient.invalidateQueries({ queryKey: queryKeys.sessions })
                }
            }}
        />
    )
}
