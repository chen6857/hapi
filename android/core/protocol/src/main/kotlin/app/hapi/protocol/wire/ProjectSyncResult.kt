package app.hapi.protocol.wire

import kotlinx.serialization.Serializable

@Serializable
data class ProjectSyncResult(
    val imported: Int,
    val skipped: Int,
    val failed: Int,
    val updated: Int = 0,
    val appended: Int = 0,
    val busy: Int = 0,
    val conflicts: Int = 0,
    val conflictDetails: List<ProjectSyncConflict> = emptyList(),
)

@Serializable
data class ProjectSyncConflict(val title: String, val reason: String)
