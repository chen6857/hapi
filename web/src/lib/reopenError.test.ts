import { describe, expect, it } from 'vitest'
import { ApiError } from '@/api/client'
import { classifySendError, formatReopenError } from './reopenError'
import zh from './locales/zh-CN'

const t = (key: string) => zh[key as keyof typeof zh]

describe('Codex Web session handoff', () => {
    const inactive = new ApiError('Session is inactive', 409, 'session_inactive')
    const diagnostic = 'Session process exited before webhook for PID 123 (exit code 1). stderr: Error: thread test-id already has an active writer'
    const body = JSON.stringify({ error: diagnostic, code: 'resume_failed' })

    it('distinguishes an offline session from a confirmed archive', () => {
        const offline = classifySendError(inactive, t, false)
        expect(offline.code).toBe('session_inactive')
        expect(offline.message).toContain('离线')
        expect(offline.message).not.toContain('归档')
        expect(formatReopenError(inactive, t)).toBe(offline.message)
        expect(classifySendError(inactive, t, true).message).toContain('已归档')
    })

    it.each([
        new ApiError('HTTP 500 Internal Server Error', 500, 'resume_failed', body),
        new Error('HTTP 500: ' + body),
        new Error(diagnostic),
    ])('shows the same actionable conflict for resume and send', error => {
        const toast = formatReopenError(error, t)
        expect(toast).toContain('写入锁')
        expect(toast).not.toMatch(/归档|PID|test-id|HTTP/)
        expect(classifySendError(error, t, true)).toEqual({ message: toast, code: 'writer_conflict' })
    })

    it('does not infer a lock from the HTTP status or resume_failed alone', () => {
        const other = new ApiError('HTTP 500', 500, 'resume_failed', '{"error":"Runner unavailable"}')
        expect(formatReopenError(other, t)).toBe('Runner unavailable')
        expect(classifySendError(other, t, false).code).toBeNull()
    })
})

describe('formatReopenError', () => {
    it('renders error + missing fields from a 422 ApiError body', () => {
        const error = new ApiError(
            'HTTP 422 Unprocessable Entity: {"error":"Cursor session id is missing","missing":["cursorSessionId"]}',
            422,
            'Cursor session id is missing',
            '{"error":"Cursor session id is missing","missing":["cursorSessionId"]}'
        )

        expect(formatReopenError(error)).toBe(
            'Cursor session id is missing (missing: cursorSessionId)'
        )
    })

    it('renders error only when missing is empty', () => {
        const error = new ApiError(
            'HTTP 503 Service Unavailable: {"error":"No machine online","code":"no_machine_online"}',
            503,
            'no_machine_online',
            '{"error":"No machine online","code":"no_machine_online"}'
        )

        expect(formatReopenError(error)).toBe('No machine online')
    })

    it('falls back to Error.message when there is no JSON body to parse', () => {
        expect(formatReopenError(new Error('boom'))).toBe('boom')
    })

    it('falls back to a generic message when the value is not an Error', () => {
        expect(formatReopenError('plain string')).toBe('Failed to reopen session')
    })

    it('parses JSON embedded in plain Error messages when no ApiError body is set', () => {
        // Older callers wrap the body in the Error message string.
        const error = new Error(
            'HTTP 422: {"error":"Cursor session id is missing","missing":["cursorSessionId","cursorSessionProtocol"]}'
        )

        expect(formatReopenError(error)).toBe(
            'Cursor session id is missing (missing: cursorSessionId, cursorSessionProtocol)'
        )
    })

    it('falls back to the raw message when JSON cannot be parsed', () => {
        const error = new Error('HTTP 500: not actually json {bad}')
        expect(formatReopenError(error)).toBe('HTTP 500: not actually json {bad}')
    })
})
