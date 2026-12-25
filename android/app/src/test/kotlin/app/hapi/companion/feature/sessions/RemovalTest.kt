package app.hapi.companion.feature.sessions

import app.hapi.companion.R
import app.hapi.data.api.ApiError
import app.hapi.protocol.wire.SessionSummary
import app.hapi.protocol.wire.SessionSummaryMetadata
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class RemovalTest {
    @Test fun distinguishesFailedResumesFromOtherConflicts() {
        assertEquals(R.string.exit_unconfirmed, removalHint(ApiError(409, "codex_resume_unconfirmed")))
        assertEquals(R.string.exit_unconfirmed, removalHint(ApiError(500, body = "Codex resume startup is unconfirmed")))
        assertEquals(R.string.remove_job, removalHint(ApiError(409, "attached_job_running")))
        assertEquals(R.string.remove_changed, removalHint(ApiError(409, "project_changed")))
        assertEquals(R.string.remove_upgrade, removalHint(ApiError(404), project = true))
        assertEquals(R.string.remove_unknown, removalHint(ApiError(500)))
    }

    @Test fun confirmExitOnlyForPendingOfflineCodex() {
        val meta = SessionSummaryMetadata(path = "/work", flavor = "codex", codexExitUnconfirmed = true)
        val row = SessionSummary("sid", active = false, metadata = meta)
        assertTrue(row.canConfirmExit())
        assertFalse(row.copy(active = true).canConfirmExit())
        assertFalse(row.copy(metadata = meta.copy(lifecycleState = "idle")).canConfirmExit())
        assertFalse(row.copy(metadata = meta.copy(codexExitUnconfirmed = null)).canConfirmExit())
        assertFalse(row.copy(metadata = meta.copy(flavor = "claude")).canConfirmExit())
    }
}
