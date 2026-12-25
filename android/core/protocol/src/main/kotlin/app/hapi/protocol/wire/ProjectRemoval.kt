package app.hapi.protocol.wire

import kotlinx.serialization.Serializable

/** Immutable Hub preview. Never reconstruct membership from filtered sidebar rows. */
@Serializable
data class ProjectRemoval(
    val machineId: String,
    val directory: String,
    val sessions: List<Entry>,
) {
    @Serializable
    data class Entry(
        val id: String,
        val metadataVersion: Long,
        val agentStateVersion: Long,
        val contentRevision: Long,
        val lastSeq: Long,
        val updatedAt: Long,
    )

    fun matches(machine: String, path: String): Boolean =
        machine.isNotBlank() && path.isNotBlank() && path != "Other" &&
            machineId == machine && directory == path && sessions.isNotEmpty() &&
            sessions.all { it.id.isNotBlank() } && sessions.distinctBy { it.id }.size == sessions.size
}
