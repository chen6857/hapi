export class CodexExitUnconfirmedError extends Error {
    readonly code = 'codex_resume_unconfirmed'

    constructor() {
        super('Codex resume startup is unconfirmed; check the Runner and retry')
    }
}
