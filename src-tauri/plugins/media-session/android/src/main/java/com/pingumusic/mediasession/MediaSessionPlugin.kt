package com.pingumusic.mediasession

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.IBinder
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

@InvokeArg
class MetadataArgs {
    lateinit var id: String
    lateinit var title: String
    lateinit var artist: String
    lateinit var album: String
    var durationSeconds: Double? = null
    var artworkUrl: String? = null

    fun toTrackMetadata(): TrackMetadata = TrackMetadata(
        id = id,
        title = title,
        artist = artist,
        album = album,
        durationSeconds = durationSeconds,
        artworkUrl = artworkUrl,
    )
}

@InvokeArg
class LoadArgs {
    lateinit var streamUrl: String
    var startPositionSeconds: Double? = null
    var metadata: MetadataArgs? = null
}

@InvokeArg
class SeekArgs {
    var positionSeconds: Double = 0.0
}

@InvokeArg
class VolumeArgs {
    var volume: Double = 1.0
}

@InvokeArg
class UpdateMetadataArgs {
    lateinit var metadata: MetadataArgs
}

@InvokeArg
class CredentialsArgs {
    lateinit var url: String
    var fallbackUrls: Array<String>? = null
    lateinit var username: String
    lateinit var password: String
}

@InvokeArg
class InstallApkArgs {
    lateinit var url: String
}

@TauriPlugin
class MediaSessionPlugin(private val activity: Activity) : Plugin(activity) {

    private var service: PinguMediaService? = null
    private var isBound = false
    private val pendingActions = mutableListOf<(PinguMediaService) -> Unit>()

    private val serviceListener = object : PinguMediaService.Listener {
        override fun onStateChanged(
            state: String,
            streamUrl: String?,
            positionSeconds: Double,
            durationSeconds: Double,
            volume: Double,
        ) {
            val payload = JSObject().apply {
                put("state", state)
                put("streamUrl", streamUrl)
                put("positionSeconds", positionSeconds)
                put("durationSeconds", durationSeconds)
                put("volume", volume)
            }
            trigger(EVENT_STATE, payload)
        }

        override fun onRemoteCommand(type: String, positionSeconds: Double?) {
            val payload = JSObject().apply {
                put("type", type)
                if (positionSeconds != null) {
                    put("positionSeconds", positionSeconds)
                }
            }
            trigger(EVENT_REMOTE, payload)
        }

        override fun onEnded() {
            trigger(EVENT_ENDED, JSObject())
        }

        override fun onError(message: String) {
            val payload = JSObject().apply {
                put("message", message)
            }
            trigger(EVENT_ERROR, payload)
        }

        override fun onFocusChanged(type: String, resume: Boolean?) {
            val payload = JSObject().apply {
                put("type", type)
                if (resume != null) {
                    put("resume", resume)
                }
            }
            trigger(EVENT_FOCUS, payload)
        }
    }

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            val localBinder = binder as? PinguMediaService.LocalBinder ?: return
            val boundService = localBinder.getService()
            boundService.setListener(serviceListener)
            service = boundService
            isBound = true

            val queued = pendingActions.toList()
            pendingActions.clear()
            for (action in queued) {
                action(boundService)
            }
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            service?.setListener(null)
            service = null
            isBound = false
        }
    }

    @Command
    fun load(invoke: Invoke) {
        val args = invoke.parseArgs(LoadArgs::class.java)
        withService(startForeground = true) { svc ->
            svc.load(
                streamUrl = args.streamUrl,
                startPositionSeconds = args.startPositionSeconds ?: 0.0,
                metadata = args.metadata?.toTrackMetadata(),
            )
            invoke.resolve()
        }
    }

    @Command
    fun play(invoke: Invoke) {
        withService(startForeground = false) { svc ->
            svc.play()
            invoke.resolve()
        }
    }

    @Command
    fun pause(invoke: Invoke) {
        withService(startForeground = false) { svc ->
            svc.pause()
            invoke.resolve()
        }
    }

    @Command
    fun seek(invoke: Invoke) {
        val args = invoke.parseArgs(SeekArgs::class.java)
        withService(startForeground = false) { svc ->
            svc.seekTo(args.positionSeconds)
            invoke.resolve()
        }
    }

    @Command
    fun setVolume(invoke: Invoke) {
        val args = invoke.parseArgs(VolumeArgs::class.java)
        withService(startForeground = false) { svc ->
            svc.setVolume(args.volume)
            invoke.resolve()
        }
    }

    @Command
    fun updateMetadata(invoke: Invoke) {
        val args = invoke.parseArgs(UpdateMetadataArgs::class.java)
        withService(startForeground = false) { svc ->
            svc.updateMetadata(args.metadata.toTrackMetadata())
            invoke.resolve()
        }
    }

    @Command
    fun stop(invoke: Invoke) {
        val current = service
        if (current != null) {
            current.stopPlayback()
        }
        invoke.resolve()
    }

    @Command
    fun saveCredentials(invoke: Invoke) {
        val args = invoke.parseArgs(CredentialsArgs::class.java)
        val fallbackArray = org.json.JSONArray()
        args.fallbackUrls?.forEach { fallbackArray.put(it) }
        val json = org.json.JSONObject().apply {
            put("url", args.url)
            put("fallbackUrls", fallbackArray)
            put("username", args.username)
            put("password", args.password)
        }.toString()
        AndroidKeystoreHelper.save(activity.applicationContext, json)
        invoke.resolve()
    }

    @Command
    fun loadCredentials(invoke: Invoke) {
        val raw = AndroidKeystoreHelper.load(activity.applicationContext)
        val result = JSObject()
        if (raw == null) {
            result.put("configured", false)
            invoke.resolve(result)
            return
        }
        val parsed = org.json.JSONObject(raw)
        val fallbackArray = JSArray()
        parsed.optJSONArray("fallbackUrls")?.let { arr ->
            for (i in 0 until arr.length()) {
                val entry = arr.optString(i, "")
                if (entry.isNotEmpty()) {
                    fallbackArray.put(entry)
                }
            }
        }
        result.put("configured", true)
        result.put("url", parsed.optString("url", ""))
        result.put("fallbackUrls", fallbackArray)
        result.put("username", parsed.optString("username", ""))
        result.put("password", parsed.optString("password", ""))
        invoke.resolve(result)
    }

    @Command
    fun clearCredentials(invoke: Invoke) {
        AndroidKeystoreHelper.clear(activity.applicationContext)
        invoke.resolve()
    }

    @Command
    fun installApk(invoke: Invoke) {
        val args = invoke.parseArgs(InstallApkArgs::class.java)
        val url = args.url.trim()
        if (!url.startsWith("https://github.com/PHMC315/pingu-music/releases/download/")) {
            invoke.reject("Update URL must point to official Pingu Music GitHub Releases")
            return
        }
        updateExecutor.execute {
            try {
                val updatesDir = File(activity.cacheDir, "updates")
                updatesDir.mkdirs()
                val apkFile = File(updatesDir, "pingu-music-update.apk")
                val conn = URL(url).openConnection() as HttpURLConnection
                conn.instanceFollowRedirects = true
                conn.connectTimeout = 15_000
                conn.readTimeout = 120_000
                conn.connect()
                if (conn.responseCode !in 200..299) {
                    invoke.reject("Failed to download update (HTTP ${conn.responseCode})")
                    return@execute
                }
                conn.inputStream.use { input ->
                    apkFile.outputStream().use { output ->
                        input.copyTo(output)
                    }
                }
                val uri = FileProvider.getUriForFile(
                    activity,
                    "${activity.packageName}.fileprovider",
                    apkFile,
                )
                val intent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, "application/vnd.android.package-archive")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.runOnUiThread {
                    activity.startActivity(intent)
                }
                invoke.resolve()
            } catch (err: Exception) {
                invoke.reject(err.message ?: "Failed to install Android update")
            }
        }
    }

    private val updateExecutor = Executors.newSingleThreadExecutor()

    override fun onDestroy() {
        updateExecutor.shutdownNow()
        if (isBound) {
            service?.setListener(null)
            activity.unbindService(connection)
            isBound = false
            service = null
        }
        pendingActions.clear()
        super.onDestroy()
    }

    private fun withService(startForeground: Boolean, action: (PinguMediaService) -> Unit) {
        val current = service
        if (current != null) {
            action(current)
            return
        }
        pendingActions.add(action)
        val intent = Intent(activity, PinguMediaService::class.java)
        if (startForeground) {
            ContextCompat.startForegroundService(activity, intent)
        }
        if (!isBound) {
            activity.bindService(intent, connection, Context.BIND_AUTO_CREATE)
        }
    }

    companion object {
        const val EVENT_STATE = "media-session://state"
        const val EVENT_REMOTE = "media-session://remote"
        const val EVENT_ENDED = "media-session://ended"
        const val EVENT_ERROR = "media-session://error"
        const val EVENT_FOCUS = "media-session://focus"
    }
}
