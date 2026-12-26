package app.hapi.protocol.wire

import kotlinx.serialization.Serializable

@Serializable
data class ProjectSyncResult(val imported: Int, val skipped: Int, val failed: Int)
