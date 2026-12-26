import type { LocalTranscript, LocalTranscriptSummary } from '@hapi/protocol/localTranscript'
import { codexToTranscript, codexToTranscriptSummary } from '@hapi/protocol/localTranscript'
import type { CodexLocalSessionSummary, CodexLocalSessionWithMessages } from '@hapi/protocol/localTranscript'
import { listLocalCodexSessionSummaries, listLocalCodexSessionsWithMessagesByIds } from '../../codexSessions'
import type { CliLocalSessionSource, LocalSessionSourceListItem } from '../types'

function toItem(session: CodexLocalSessionSummary | CodexLocalSessionWithMessages): LocalSessionSourceListItem {
    return 'messages' in session
        ? codexToTranscript(session as CodexLocalSessionWithMessages)
        : codexToTranscriptSummary(session as CodexLocalSessionSummary)
}

export const codexLocalSessionSource: CliLocalSessionSource = {
    flavor: 'codex',
    list: ({ sessionIds, projectOnly, cwd }) => {
        if (projectOnly && !cwd) throw new Error('Project directory required')
        const sessions = sessionIds
            ? listLocalCodexSessionsWithMessagesByIds(new Set(sessionIds))
            : listLocalCodexSessionSummaries(projectOnly ? Infinity : undefined)
        const scoped = projectOnly ? sessions.filter(session => session.cwd === cwd) : sessions
        return scoped.map((session) => toItem(session)) as Array<LocalTranscriptSummary | LocalTranscript>
    }
}