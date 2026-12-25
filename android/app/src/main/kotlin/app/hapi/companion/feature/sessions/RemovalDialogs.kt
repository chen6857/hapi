package app.hapi.companion.feature.sessions

import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import app.hapi.companion.R
import app.hapi.protocol.wire.ProjectRemoval
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

internal data class RemovalScope(val machine: String, val directory: String)

@Composable
internal fun RemoveProjectDialog(project: RemovalScope, viewModel: SessionListViewModel, onClose: () -> Unit) {
    var target by remember(viewModel, project) { mutableStateOf<ProjectRemoval?>(null) }
    var failure by remember(viewModel, project) { mutableStateOf<Int?>(null) }
    LaunchedEffect(viewModel, project) {
        try {
            target = viewModel.previewProjectRemoval(project.machine, project.directory)
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (error: Exception) {
            failure = removalHint(error, project = true)
        }
    }
    val snapshot = target
    val body = when {
        snapshot != null -> stringResource(
            R.string.remove_project_body, snapshot.machineId, snapshot.directory, snapshot.sessions.size,
        )
        else -> failure?.let { stringResource(it) } ?: stringResource(R.string.remove_loading)
    }
    RemovalDialog(R.string.remove_project, body, snapshot != null, true, onClose) {
        viewModel.removeProject(checkNotNull(snapshot))
    }
}

@Composable
internal fun ConfirmExitDialog(row: SessionRowUi, viewModel: SessionListViewModel, onClose: () -> Unit) {
    RemovalDialog(R.string.confirm_exit, stringResource(R.string.confirm_exit_body, row.title), true, false, onClose) {
        viewModel.confirmExit(row)
    }
}

@Composable
private fun RemovalDialog(
    label: Int,
    body: String,
    enabled: Boolean,
    destructive: Boolean,
    onClose: () -> Unit,
    submit: suspend () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var pending by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<Int?>(null) }
    AlertDialog(
        onDismissRequest = { if (!pending) onClose() },
        title = { Text(stringResource(label)) },
        text = {
            Text(failure?.let { stringResource(it) } ?: body, Modifier.verticalScroll(rememberScrollState()))
        },
        confirmButton = {
            TextButton(
                enabled = enabled && !pending && failure == null,
                onClick = {
                    if (!pending) {
                        pending = true
                        scope.launch {
                            try {
                                submit()
                                onClose()
                            } catch (cancel: CancellationException) {
                                throw cancel
                            } catch (error: Exception) {
                                failure = removalHint(error, project = true)
                            } finally {
                                pending = false
                            }
                        }
                    }
                },
            ) {
                Text(
                    stringResource(if (pending) R.string.remove_loading else label),
                    color = if (destructive && enabled && failure == null && !pending) MaterialTheme.colorScheme.error
                        else androidx.compose.ui.graphics.Color.Unspecified,
                )
            }
        },
        dismissButton = {
            TextButton(onClick = onClose, enabled = !pending) { Text(stringResource(android.R.string.cancel)) }
        },
    )
}
