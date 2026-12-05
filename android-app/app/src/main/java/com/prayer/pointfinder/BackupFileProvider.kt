package com.prayer.pointfinder

import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import androidx.core.content.FileProvider
import com.prayer.pointfinder.core.data.repo.GameBackup
import java.io.FileNotFoundException

class BackupFileProvider : FileProvider() {
    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor? {
        val segments = uri.pathSegments
        if (segments.firstOrNull() != "game_exports") return super.openFile(uri, mode)
        if (mode != "r" || segments.size != 2) throw FileNotFoundException()
        return GameBackup.openSharedFile(requireNotNull(context).cacheDir, segments[1]) { file, closed ->
            ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY, Handler(Looper.getMainLooper())) { closed() }
        }
    }
}
