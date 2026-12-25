import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ApiClient } from '@/api/client'
import type { SessionSummary } from '@/types/api'
import { I18nProvider } from '@/lib/i18n-context'
import { ToastProvider } from '@/lib/toast-context'
import { SessionList } from './SessionList'

afterEach(cleanup)

function session(): SessionSummary {
    return {
        id: 'session-1',
        active: true,
        thinking: false,
        activeAt: 1,
        updatedAt: 1,
        metadata: {
            path: '/work/app',
            name: 'Target session',
            flavor: 'codex',
            codexDisconnectGeneration: 'generation'
        },
        metadataVersion: 0,
        agentStateVersion: 1,
        todosUpdatedAt: 0,
        todoProgress: null,
        pendingRequestsCount: 0,
        pendingRequestKinds: [],
        pendingRequests: [],
        backgroundTaskCount: 0,
        futureScheduledMessageCount: 0,
        nextScheduledAt: null,
        model: null,
        effort: null,
        attachedJob: null,
        attachedJobUpdatedAt: 0,
    }
}

function renderList(api: ApiClient, target: SessionSummary) {
    return render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
            <ToastProvider>
                <I18nProvider>
                    <SessionList
                        sessions={[target]}
                        selectedSessionId={null}
                        onSelect={vi.fn()}
                        onNewSession={vi.fn()}
                        onRefresh={vi.fn()}
                        isLoading={false}
                        renderHeader={false}
                        api={api}
                    />
                </I18nProvider>
            </ToastProvider>
        </QueryClientProvider>
    )
}

function openRowMenu() {
    const row = screen.getByRole('button', { name: /Target session/ })
    fireEvent.mouseDown(row, { button: 2, clientX: 10, clientY: 10 })
    fireEvent.mouseUp(row, { button: 2, clientX: 10, clientY: 10 })
    fireEvent.contextMenu(row, { clientX: 10, clientY: 10 })
}

describe('SessionList disconnect', () => {
    for (const active of [true, false]) {
        it(`targets only the right-clicked session (active=${active})`, async () => {
            const target = session()
            target.active = active
            if (!active) target.metadata!.codexExitUnconfirmed = true
            const disconnectCodex = vi.fn()
            const confirmCodexExit = vi.fn()
            const api = { disconnectCodex, confirmCodexExit } as unknown as ApiClient
            renderList(api, target)
            const group = screen.getByRole('button', { name: 'app 1' })
            if (group.getAttribute('aria-expanded') === 'false') fireEvent.click(group)
            openRowMenu()
            const name = active ? 'Disconnect session' : 'Confirm disconnection'
            fireEvent.click(await screen.findByRole('menuitem', { name }))
            const dialog = await screen.findByRole('dialog', { name })
            expect(disconnectCodex).not.toHaveBeenCalled()
            expect(confirmCodexExit).not.toHaveBeenCalled()
            fireEvent.click(within(dialog).getByRole('button', { name }))
            await waitFor(() => expect(active ? disconnectCodex : confirmCodexExit)
                .toHaveBeenCalledWith(target.id, active ? 'generation' : target.metadataVersion))
            expect(active ? confirmCodexExit : disconnectCodex).not.toHaveBeenCalled()
        })
    }
})
