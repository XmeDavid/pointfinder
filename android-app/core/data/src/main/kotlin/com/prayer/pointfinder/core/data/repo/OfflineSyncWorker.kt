package com.prayer.pointfinder.core.data.repo

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.prayer.pointfinder.core.data.local.PendingActionEntity
import com.prayer.pointfinder.core.model.AuthType
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import java.time.Duration

@HiltWorker
class OfflineSyncWorker @AssistedInject constructor(
    @Assisted appContext: Context,
    @Assisted params: WorkerParameters,
    private val sessionStore: SessionStore,
    private val playerRepository: PlayerRepository,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        sessionStore.resumeDeparture { playerRepository.clearAll(discardQueueFor = it) }
        playerRepository.finishCleanup()
        val auth = sessionStore.currentAuthType()
        if (auth !is AuthType.Player) return Result.success()

        return when (playerRepository.trySyncPendingActions(auth)) {
            QueueSyncResult.Retry -> Result.retry()
            QueueSyncResult.Finished, QueueSyncResult.AwaitingSession, QueueSyncResult.CredentialsRejected -> Result.success()
        }
    }

    companion object {
        private const val UNIQUE_WORK = "player-offline-sync"

        fun enqueue(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val request = OneTimeWorkRequestBuilder<OfflineSyncWorker>()
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, Duration.ofSeconds(2))
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context)
                .enqueueUniqueWork(UNIQUE_WORK, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
        }
    }
}

internal fun prioritizedPendingActions(actions: List<PendingActionEntity>): List<PendingActionEntity> {
    return actions.sortedWith(
        compareBy(
            { if (it.type == "check_in") 0 else 1 },
            { it.createdAtEpochMs },
        ),
    )
}
