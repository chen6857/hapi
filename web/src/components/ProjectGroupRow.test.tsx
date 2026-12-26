import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { ApiError, type ApiClient } from '@/api/client'
import type { SessionSummary } from '@/types/api'
import { I18nProvider } from '@/lib/i18n-context'
import { ToastProvider, useToast } from '@/lib/toast-context'
import { ProjectGroupRow } from './ProjectGroupRow'

afterEach(cleanup)

const target = { directory: '/work/proj', machineId: 'mac', sessions: [{ id: 'one' }, { id: 'hidden' }] }

function LastToast() {
    return <output>{useToast().toasts.at(-1)?.body}</output>
}

async function openMenu(active = false) {
    const api = {
        syncProject: vi.fn(async () => ({ imported: 1, skipped: 2, failed: 0 })),
        previewProjectRemoval: vi.fn(async () => target),
        removeProject: vi.fn(async () => {}),
        archiveSession: vi.fn(), disconnectCodex: vi.fn(), deleteSession: vi.fn()
    }
    const row = { id: 'one', active, metadata: { machineId: 'mac', path: target.directory } } as SessionSummary
    render(
        <QueryClientProvider client={new QueryClient()}>
            <ToastProvider>
                <LastToast />
                <I18nProvider>
                    <ProjectGroupRow className="" displayName="proj" directory={target.directory}
                        sessions={[row]} api={api as unknown as ApiClient}>proj</ProjectGroupRow>
                </I18nProvider>
            </ToastProvider>
        </QueryClientProvider>
    )
    fireEvent.contextMenu(screen.getByText('proj'), { clientX: 10, clientY: 10 })
    return api
}

it('syncs the exact project immediately without a picker or destructive calls', async () => {
    const api = await openMenu(true)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sync sessions' }))
    await waitFor(() => expect(api.syncProject).toHaveBeenCalledWith('mac', '/work/proj'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.archiveSession).not.toHaveBeenCalled()
    expect(api.removeProject).not.toHaveBeenCalled()
})

it('reports appended messages even when no new session was created', async () => {
    const api = await openMenu()
    const stats = { imported: 0, updated: 1, appended: 4, busy: 2, conflicts: 1, skipped: 0, failed: 0,
        conflictDetails: [{ title: 'Old', reason: 'history_mismatch' }]
    }
    api.syncProject.mockResolvedValueOnce(stats)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sync sessions' }))
    expect(await screen.findByText(/Old · History could not be aligned safely/)).toBeTruthy()
    expect(await screen.findByText(/updated 1, messages appended 4.*busy 2, conflicts 1/)).toBeTruthy()
})

async function openRemoval(active = false) {
    const api = await openMenu(active)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove project' }))
    const modal = await screen.findByRole('dialog')
    await within(modal).findByText(/all 2 HAPI sessions/)
    expect(modal).toHaveTextContent('/work/proj')
    expect(api.previewProjectRemoval).toHaveBeenCalledWith('mac', '/work/proj')
    expect(api.removeProject).not.toHaveBeenCalled()
    return { api, confirm: within(modal).getByRole('button', { name: 'Remove project' }) }
}

it('confirms the full Hub snapshot including hidden rows, with no CLI controls', async () => {
    const { api, confirm } = await openRemoval()
    fireEvent.click(confirm)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.removeProject).toHaveBeenCalledWith(target)
    expect(api.archiveSession).not.toHaveBeenCalled()
    expect(api.disconnectCodex).not.toHaveBeenCalled()
    expect(api.deleteSession).not.toHaveBeenCalled()
})

it('blocks active projects and permits cancelling without deletion', async () => {
    const { api, confirm } = await openRemoval(true)
    expect(confirm).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(api.removeProject).not.toHaveBeenCalled()
})

it('shows a conflict without silently retrying changed membership', async () => {
    const { api, confirm } = await openRemoval()
    api.removeProject.mockRejectedValueOnce(new ApiError('changed', 409, 'project_changed'))
    fireEvent.click(confirm)
    await screen.findByText(/Project unavailable or sessions changed/)
    expect(api.removeProject).toHaveBeenCalledTimes(1)
})
