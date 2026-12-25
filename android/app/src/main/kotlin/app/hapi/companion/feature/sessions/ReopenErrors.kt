package app.hapi.companion.feature.sessions

import app.hapi.companion.R
import app.hapi.data.api.ApiError
import app.hapi.protocol.wire.arrayOrNull
import app.hapi.protocol.wire.objOrNull
import app.hapi.protocol.wire.stringOrNull
import kotlinx.serialization.json.Json

/**
 * Human-readable message for a reopen/resume failure (web
 * `formatReopenError`, `reopenError.ts`): the hub 422s with
 * `{error, missing: [...]}` when required metadata is gone (e.g. a Cursor
 * session without `cursorSessionId`); other errors carry `{error, code?}`.
 * Falls back to the raw exception message when the body is unparseable, and
 * to null when there is no message at all — the UI layer then shows its
 * localized "failed to reopen" fallback (B-M5a).
 */
fun formatReopenError(error: Exception): String? {
    val fallback = error.message
    val body = (error as? ApiError)?.body ?: return fallback
    val parsed = try {
        Json.parseToJsonElement(body).objOrNull
    } catch (_: Exception) {
        null
    } ?: return fallback
    val message = parsed["error"].stringOrNull ?: return fallback
    val missing = parsed["missing"].arrayOrNull?.mapNotNull { it.stringOrNull }.orEmpty()
    return if (missing.isEmpty()) message else "$message (missing: ${missing.joinToString(", ")})"
}

/** A generic resume_failed or HTTP 500 alone is not a lock conflict. */
internal fun sessionErrorHint(error: Exception, archived: Boolean = false): Int? {
    val api = error as? ApiError
    val conflict = Regex("""\balready has an active writer\b""", RegexOption.IGNORE_CASE)
    return when {
        conflict.containsMatchIn(error.message.orEmpty()) || conflict.containsMatchIn(api?.body.orEmpty()) ->
            R.string.chat_writer_conflict
        api?.code == "session_inactive" ->
            if (archived) R.string.chat_session_archived else R.string.chat_session_offline
        else -> null
    }
}

/** Keep raw Hub responses out of destructive-action dialogs, including older Hub errors. */
internal fun removalHint(error: Exception, project: Boolean = false): Int {
    val api = error as? ApiError
    return when {
        api?.code == "codex_resume_unconfirmed" ||
            api?.body?.contains("Codex resume startup is unconfirmed", ignoreCase = true) == true ->
            R.string.exit_unconfirmed
        api?.code == "attached_job_running" -> R.string.remove_job
        api?.code == "project_changed" -> R.string.remove_changed
        api?.code == "project_busy" -> R.string.remove_busy
        api?.code == "session_active" -> R.string.sessions_error_delete_active
        project && api?.status in listOf(404, 405) -> R.string.remove_upgrade
        api?.status == 409 -> R.string.remove_changed
        else -> R.string.remove_unknown
    }
}
