import { useQueryClient } from '@tanstack/react-query'
import { ApiError, type ApiClient } from '@/api/client'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { queryKeys } from '@/lib/query-keys'
import { useToast } from '@/lib/toast-context'
import { useTranslation } from '@/lib/use-translation'

// Freeze the online process generation or offline metadata version when opening the dialog.
export function DisconnectSessionDialog(props: {
    api: ApiClient | null
    id: string
    title: string
    target: string | number
    current?: string | number
    isPending: boolean
    setDisconnecting: (value: boolean) => void
    onClose: () => void
}) {
    const { api, id, title, target, current, isPending, setDisconnecting, onClose } = props
    const offline = typeof target === 'number'
    const { t } = useTranslation()
    const { addToast } = useToast()
    const queryClient = useQueryClient()
    return (
        <ConfirmDialog
            isOpen
            onClose={onClose}
            title={t(offline ? 'session.action.confirmExit' : 'session.action.disconnect')}
            description={t(offline ? 'dialog.confirmExit.body' : 'dialog.disconnect.body', { name: title })}
            confirmLabel={t(offline ? 'session.action.confirmExit' : 'session.action.disconnect')}
            confirmingLabel={t(offline ? 'dialog.confirmExit.pending' : 'dialog.disconnect.pending')}
            isPending={isPending}
            onConfirm={async () => {
                if (!api || current !== target) {
                    throw new Error(t('dialog.disconnect.blocked'))
                }
                setDisconnecting(true)
                try {
                    if (typeof target === 'number') await api.confirmCodexExit(id, target)
                    else await api.disconnectCodex(id, target)
                    addToast({
                        title: t('dialog.disconnect.done'), body: t(offline ? 'dialog.confirmExit.done' : 'dialog.disconnect.next'),
                        sessionId: id, url: `/sessions/${id}`
                    })
                } catch (error) {
                    throw new Error(t(offline ? 'dialog.confirmExit.failed' : error instanceof ApiError && error.status === 409
                        ? 'dialog.disconnect.blocked' : 'dialog.disconnect.failed'))
                } finally {
                    setDisconnecting(false)
                    void queryClient.invalidateQueries({ queryKey: queryKeys.session(id) })
                    void queryClient.invalidateQueries({ queryKey: queryKeys.sessions })
                }
            }}
        />
    )
}
