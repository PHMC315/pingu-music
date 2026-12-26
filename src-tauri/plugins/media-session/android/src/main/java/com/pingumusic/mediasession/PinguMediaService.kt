package com.pingumusic.mediasession

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.util.Base64
import android.view.KeyEvent
import androidx.core.app.NotificationCompat
import androidx.media.app.NotificationCompat.MediaStyle
import androidx.media.session.MediaButtonReceiver
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max
import kotlin.math.min

data class TrackMetadata(
    val id: String,
    val title: String,
    val artist: String,
    val album: String,
    val durationSeconds: Double?,
    val artworkUrl: String?,
)

class PinguMediaService : Service() {

    interface Listener {
        fun onStateChanged(
            state: String,
            streamUrl: String?,
            positionSeconds: Double,
            durationSeconds: Double,
            volume: Double,
        )

        fun onRemoteCommand(type: String, positionSeconds: Double? = null)
        fun onEnded()
        fun onError(message: String)
        fun onFocusChanged(type: String, resume: Boolean? = null)
    }

    inner class LocalBinder : Binder() {
        fun getService(): PinguMediaService = this@PinguMediaService
    }

    private val binder = LocalBinder()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val artworkExecutor = Executors.newSingleThreadExecutor()
    private val artworkToken = AtomicInteger(0)

    private lateinit var exoPlayer: ExoPlayer
    private lateinit var mediaSession: MediaSessionCompat

    private var listener: Listener? = null
    private var currentStreamUrl: String? = null
    private var currentMetadata: TrackMetadata? = null
    private var currentArtwork: Bitmap? = null
    private var isForeground = false
    private var userVolume: Float = 1.0f
    private var durationSeconds: Double = 0.0

    private val progressRunnable = object : Runnable {
        override fun run() {
            if (exoPlayer.isPlaying) {
                updateMediaSessionState(PlaybackStateCompat.STATE_PLAYING)
                emitCurrentState("playing")
                mainHandler.postDelayed(this, PROGRESS_INTERVAL_MS)
            }
        }
    }

    private val playerListener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            mainHandler.removeCallbacks(progressRunnable)
            if (isPlaying) {
                mainHandler.post(progressRunnable)
                updateMediaSessionState(PlaybackStateCompat.STATE_PLAYING)
                ensureForeground(isPlaying = true)
                emitCurrentState("playing")
            } else {
                updateMediaSessionState(PlaybackStateCompat.STATE_PAUSED)
                updateNotification(isPlaying = false)
                emitCurrentState(if (currentStreamUrl == null) "idle" else "paused")
            }
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            when (playbackState) {
                Player.STATE_READY -> {
                    val dur = exoPlayer.duration
                    if (dur > 0 && dur != C.TIME_UNSET) {
                        durationSeconds = dur / 1000.0
                        updateMediaSessionMetadata()
                    }
                    emitCurrentState(currentStateName())
                }

                Player.STATE_BUFFERING -> {
                    updateMediaSessionState(PlaybackStateCompat.STATE_BUFFERING)
                }

                Player.STATE_ENDED -> {
                    mainHandler.removeCallbacks(progressRunnable)
                    updateMediaSessionState(PlaybackStateCompat.STATE_PAUSED)
                    updateNotification(isPlaying = false)
                    emitCurrentState("paused")
                    listener?.onEnded()
                }

                Player.STATE_IDLE -> {
                    // Handled explicitly by load/stop/onPlayerError.
                }
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            mainHandler.removeCallbacks(progressRunnable)
            exoPlayer.pause()
            updateMediaSessionState(PlaybackStateCompat.STATE_ERROR)
            updateNotification(isPlaying = false)
            emitCurrentState("paused")
            listener?.onError(error.message ?: "Unable to play Stream from Server")
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        initMediaSession()
        val attrs = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()
        exoPlayer = ExoPlayer.Builder(this)
            .setAudioAttributes(attrs, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
            .apply {
                addListener(playerListener)
            }
    }

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_PLAY_PAUSE -> togglePlaybackFromRemote()
            ACTION_NEXT -> listener?.onRemoteCommand("next")
            ACTION_PREVIOUS -> listener?.onRemoteCommand("previous")
            ACTION_STOP -> stopPlayback()
            else -> MediaButtonReceiver.handleIntent(mediaSession, intent)
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(progressRunnable)
        exoPlayer.removeListener(playerListener)
        exoPlayer.release()
        mediaSession.isActive = false
        mediaSession.release()
        artworkExecutor.shutdownNow()
        super.onDestroy()
    }

    fun setListener(next: Listener?) {
        listener = next
    }

    fun load(streamUrl: String, startPositionSeconds: Double, metadata: TrackMetadata?) {
        ensureForeground(isPlaying = false)
        currentStreamUrl = streamUrl
        currentMetadata = metadata
        durationSeconds = metadata?.durationSeconds?.takeIf { it > 0.0 } ?: 0.0

        if (metadata != null) {
            fetchArtwork(metadata.artworkUrl)
            updateMediaSessionMetadata()
        }

        val startMs = (max(0.0, startPositionSeconds) * 1000.0).toLong()
        exoPlayer.setMediaItem(MediaItem.fromUri(streamUrl), startMs)
        exoPlayer.volume = userVolume
        exoPlayer.playWhenReady = false
        exoPlayer.prepare()
        updateMediaSessionState(PlaybackStateCompat.STATE_BUFFERING)
        emitCurrentState("paused", overridePosition = max(0.0, startPositionSeconds))
    }

    fun play() {
        if (currentStreamUrl == null) return
        mediaSession.isActive = true
        exoPlayer.play()
        ensureForeground(isPlaying = true)
        emitCurrentState("playing")
    }

    fun pause() {
        exoPlayer.pause()
        mainHandler.removeCallbacks(progressRunnable)
        updateMediaSessionState(PlaybackStateCompat.STATE_PAUSED)
        updateNotification(isPlaying = false)
        emitCurrentState("paused")
    }

    fun seekTo(positionSeconds: Double) {
        val clamped = clampPosition(positionSeconds)
        exoPlayer.seekTo((clamped * 1000.0).toLong())
        val playing = exoPlayer.isPlaying
        updateMediaSessionState(
            if (playing) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED,
        )
        emitCurrentState(if (playing) "playing" else "paused", overridePosition = clamped)
    }

    fun setVolume(volume: Double) {
        userVolume = volume.toFloat().coerceIn(0f, 1f)
        exoPlayer.volume = userVolume
        emitCurrentState(currentStateName())
    }

    fun updateMetadata(metadata: TrackMetadata) {
        currentMetadata = metadata
        if (metadata.durationSeconds != null && metadata.durationSeconds > 0.0) {
            durationSeconds = metadata.durationSeconds
        }
        fetchArtwork(metadata.artworkUrl)
        updateMediaSessionMetadata()
        updateNotification(isPlaying = exoPlayer.isPlaying)
    }

    fun stopPlayback() {
        mainHandler.removeCallbacks(progressRunnable)
        exoPlayer.stop()
        exoPlayer.clearMediaItems()
        currentStreamUrl = null
        currentMetadata = null
        currentArtwork = null
        durationSeconds = 0.0
        mediaSession.isActive = false
        updateMediaSessionState(PlaybackStateCompat.STATE_STOPPED)
        stopForegroundCompat()
        stopSelf()
        emitCurrentState("idle")
    }

    private fun initMediaSession() {
        mediaSession = MediaSessionCompat(this, "PinguMediaService").apply {
            setCallback(
                object : MediaSessionCompat.Callback() {
                    override fun onPlay() {
                        play()
                        listener?.onRemoteCommand("play")
                    }

                    override fun onPause() {
                        pause()
                        listener?.onRemoteCommand("pause")
                    }

                    override fun onSkipToNext() {
                        listener?.onRemoteCommand("next")
                    }

                    override fun onSkipToPrevious() {
                        listener?.onRemoteCommand("previous")
                    }

                    override fun onSeekTo(pos: Long) {
                        val seconds = max(0.0, pos / 1000.0)
                        seekTo(seconds)
                        listener?.onRemoteCommand("seek", seconds)
                    }

                    override fun onStop() {
                        stopPlayback()
                    }

                    override fun onMediaButtonEvent(mediaButtonIntent: Intent?): Boolean {
                        val keyEvent: KeyEvent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            mediaButtonIntent?.getParcelableExtra(Intent.EXTRA_KEY_EVENT, KeyEvent::class.java)
                        } else {
                            @Suppress("DEPRECATION")
                            mediaButtonIntent?.getParcelableExtra(Intent.EXTRA_KEY_EVENT)
                        }
                        if (keyEvent?.action == KeyEvent.ACTION_DOWN) {
                            when (keyEvent.keyCode) {
                                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
                                KeyEvent.KEYCODE_HEADSETHOOK,
                                -> {
                                    togglePlaybackFromRemote()
                                    return true
                                }
                            }
                        }
                        return super.onMediaButtonEvent(mediaButtonIntent)
                    }
                },
            )
            isActive = true
        }
    }

    private fun togglePlaybackFromRemote() {
        if (exoPlayer.isPlaying) {
            pause()
            listener?.onRemoteCommand("pause")
        } else {
            play()
            listener?.onRemoteCommand("play")
        }
    }

    private fun currentPositionSeconds(): Double = max(0.0, exoPlayer.currentPosition / 1000.0)

    private fun currentStateName(): String = when {
        currentStreamUrl == null -> "idle"
        exoPlayer.isPlaying -> "playing"
        else -> "paused"
    }

    private fun clampPosition(seconds: Double): Double {
        val nonNegative = max(0.0, seconds)
        return if (durationSeconds > 0.0) min(nonNegative, durationSeconds) else nonNegative
    }

    private fun emitCurrentState(state: String, overridePosition: Double? = null) {
        listener?.onStateChanged(
            state = state,
            streamUrl = currentStreamUrl,
            positionSeconds = overridePosition ?: currentPositionSeconds(),
            durationSeconds = durationSeconds,
            volume = userVolume.toDouble(),
        )
    }

    private fun updateMediaSessionMetadata() {
        val metadata = currentMetadata ?: return
        val builder = MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_MEDIA_ID, metadata.id)
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, metadata.title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, metadata.artist)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, metadata.album)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, (durationSeconds * 1000.0).toLong())
        currentArtwork?.let { bitmap ->
            builder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, bitmap)
            builder.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, bitmap)
        }
        mediaSession.setMetadata(builder.build())
    }

    private fun updateMediaSessionState(playbackState: Int) {
        val actions =
            PlaybackStateCompat.ACTION_PLAY or
                PlaybackStateCompat.ACTION_PAUSE or
                PlaybackStateCompat.ACTION_PLAY_PAUSE or
                PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
                PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
                PlaybackStateCompat.ACTION_SEEK_TO or
                PlaybackStateCompat.ACTION_STOP

        val speed = if (playbackState == PlaybackStateCompat.STATE_PLAYING) 1.0f else 0.0f
        val state = PlaybackStateCompat.Builder()
            .setActions(actions)
            .setState(playbackState, (currentPositionSeconds() * 1000.0).toLong(), speed)
            .build()
        mediaSession.setPlaybackState(state)
    }

    private fun fetchArtwork(artworkUrl: String?) {
        val token = artworkToken.incrementAndGet()
        if (artworkUrl.isNullOrBlank()) {
            currentArtwork = null
            return
        }
        artworkExecutor.execute {
            val bitmap = try {
                if (artworkUrl.startsWith("data:")) {
                    val comma = artworkUrl.indexOf(',')
                    if (comma > 0) {
                        val bytes = Base64.decode(artworkUrl.substring(comma + 1), Base64.DEFAULT)
                        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                    } else {
                        null
                    }
                } else {
                    val connection = URL(artworkUrl).openConnection() as HttpURLConnection
                    connection.connectTimeout = ARTWORK_TIMEOUT_MS
                    connection.readTimeout = ARTWORK_TIMEOUT_MS
                    connection.doInput = true
                    connection.inputStream.use { stream -> BitmapFactory.decodeStream(stream) }
                }
            } catch (_: Exception) {
                null
            }
            mainHandler.post {
                if (artworkToken.get() != token) return@post
                currentArtwork = bitmap
                updateMediaSessionMetadata()
                updateNotification(isPlaying = exoPlayer.isPlaying)
            }
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Playback",
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = "Active audio Stream controls"
                setShowBadge(false)
            }
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(isPlaying: Boolean): Notification {
        val title = currentMetadata?.title ?: "Pingu Music"
        val artist = currentMetadata?.artist ?: ""
        val album = currentMetadata?.album ?: ""
        val playPauseIcon = if (isPlaying) {
            android.R.drawable.ic_media_pause
        } else {
            android.R.drawable.ic_media_play
        }
        val playPauseLabel = if (isPlaying) "Pause" else "Play"

        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
        val contentIntent = launchIntent?.let {
            PendingIntent.getActivity(
                this,
                0,
                it,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(artist)
            .setSubText(album)
            .setLargeIcon(currentArtwork)
            .setContentIntent(contentIntent)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(isPlaying)
            .setOnlyAlertOnce(true)
            .addAction(
                android.R.drawable.ic_media_previous,
                "Previous",
                servicePendingIntent(ACTION_PREVIOUS, 1),
            )
            .addAction(
                playPauseIcon,
                playPauseLabel,
                servicePendingIntent(ACTION_PLAY_PAUSE, 2),
            )
            .addAction(
                android.R.drawable.ic_media_next,
                "Next",
                servicePendingIntent(ACTION_NEXT, 3),
            )
            .setStyle(
                MediaStyle()
                    .setMediaSession(mediaSession.sessionToken)
                    .setShowActionsInCompactView(0, 1, 2),
            )
            .build()
    }

    private fun servicePendingIntent(action: String, requestCode: Int): PendingIntent {
        val intent = Intent(this, PinguMediaService::class.java).apply { this.action = action }
        return PendingIntent.getService(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun ensureForeground(isPlaying: Boolean) {
        val notification = buildNotification(isPlaying)
        if (!isForeground) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            isForeground = true
        } else {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.notify(NOTIFICATION_ID, notification)
        }
    }

    private fun updateNotification(isPlaying: Boolean) {
        if (!isForeground) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(NOTIFICATION_ID, buildNotification(isPlaying))
    }

    private fun stopForegroundCompat() {
        if (!isForeground) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        isForeground = false
    }

    companion object {
        private const val CHANNEL_ID = "pingu_music_playback"
        private const val NOTIFICATION_ID = 1001
        private const val PROGRESS_INTERVAL_MS = 500L
        private const val ARTWORK_TIMEOUT_MS = 5000

        const val ACTION_PLAY_PAUSE = "com.pingumusic.mediasession.PLAY_PAUSE"
        const val ACTION_NEXT = "com.pingumusic.mediasession.NEXT"
        const val ACTION_PREVIOUS = "com.pingumusic.mediasession.PREVIOUS"
        const val ACTION_STOP = "com.pingumusic.mediasession.STOP"
    }
}
