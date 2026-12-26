package com.pingumusic.mediasession

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.view.KeyEvent
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.media.app.NotificationCompat.MediaStyle
import androidx.media.session.MediaButtonReceiver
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

    private lateinit var audioManager: AudioManager
    private lateinit var mediaSession: MediaSessionCompat
    private var mediaPlayer: MediaPlayer? = null
    private var audioFocusRequest: AudioFocusRequest? = null

    private var listener: Listener? = null
    private var currentStreamUrl: String? = null
    private var currentMetadata: TrackMetadata? = null
    private var currentArtwork: Bitmap? = null
    private var isPrepared = false
    private var isForeground = false
    private var pendingStartPositionSeconds: Double = 0.0
    private var pendingAutoPlay = false
    private var resumeOnFocusGain = false
    private var isDucked = false
    private var userVolume: Float = 1.0f
    private var durationSeconds: Double = 0.0

    private val progressRunnable = object : Runnable {
        override fun run() {
            val player = mediaPlayer
            if (player != null && isPrepared && player.isPlaying) {
                updateMediaSessionState(PlaybackStateCompat.STATE_PLAYING)
                emitCurrentState("playing")
                mainHandler.postDelayed(this, PROGRESS_INTERVAL_MS)
            }
        }
    }

    private val becomingNoisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                resumeOnFocusGain = false
                if (isCurrentlyPlaying()) {
                    pauseInternal()
                    emitCurrentState("paused")
                }
                listener?.onFocusChanged("becomingNoisy")
            }
        }
    }

    private val audioFocusListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        when (focusChange) {
            AudioManager.AUDIOFOCUS_GAIN -> {
                isDucked = false
                applyEffectiveVolume()
                val shouldResume = resumeOnFocusGain && currentStreamUrl != null
                resumeOnFocusGain = false
                if (shouldResume) {
                    playInternal(requestFocus = false)
                }
                listener?.onFocusChanged("gain", resume = shouldResume)
            }

            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                resumeOnFocusGain = isCurrentlyPlaying()
                if (isCurrentlyPlaying()) {
                    pauseInternal()
                    emitCurrentState("paused")
                }
                listener?.onFocusChanged("lossTransient")
            }

            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                isDucked = true
                applyEffectiveVolume()
                listener?.onFocusChanged("lossTransientCanDuck")
            }

            AudioManager.AUDIOFOCUS_LOSS -> {
                resumeOnFocusGain = false
                isDucked = false
                applyEffectiveVolume()
                if (isCurrentlyPlaying()) {
                    pauseInternal()
                    emitCurrentState("paused")
                }
                listener?.onFocusChanged("loss")
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        createNotificationChannel()
        initMediaSession()
        ContextCompat.registerReceiver(
            this,
            becomingNoisyReceiver,
            IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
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
        try {
            unregisterReceiver(becomingNoisyReceiver)
        } catch (_: IllegalArgumentException) {
            // Receiver was already unregistered.
        }
        abandonAudioFocus()
        releasePlayer()
        mediaSession.isActive = false
        mediaSession.release()
        artworkExecutor.shutdownNow()
        super.onDestroy()
    }

    fun setListener(next: Listener?) {
        listener = next
    }

    fun load(streamUrl: String, startPositionSeconds: Double, metadata: TrackMetadata?) {
        currentStreamUrl = streamUrl
        pendingStartPositionSeconds = max(0.0, startPositionSeconds)
        pendingAutoPlay = false
        resumeOnFocusGain = false
        durationSeconds = metadata?.durationSeconds?.takeIf { it > 0.0 } ?: 0.0
        currentMetadata = metadata
        isPrepared = false

        // Promote to foreground immediately on Android 12+ so slow network setup cannot crash the service.
        ensureForeground(isPlaying = false)

        if (metadata != null) {
            fetchArtwork(metadata.artworkUrl)
            updateMediaSessionMetadata()
        }

        releasePlayer()
        val player = MediaPlayer().apply {
            setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build(),
            )
            setWakeMode(applicationContext, PowerManager.PARTIAL_WAKE_LOCK)
            setOnPreparedListener { mp ->
                isPrepared = true
                if (mp.duration > 0) {
                    durationSeconds = mp.duration / 1000.0
                }
                if (pendingStartPositionSeconds > 0.0) {
                    val targetMs = (pendingStartPositionSeconds * 1000.0).toInt()
                    mp.seekTo(min(targetMs, max(0, mp.duration)))
                    pendingStartPositionSeconds = 0.0
                }
                applyEffectiveVolume()
                updateMediaSessionMetadata()
                if (pendingAutoPlay) {
                    pendingAutoPlay = false
                    playInternal(requestFocus = true)
                } else {
                    updateMediaSessionState(PlaybackStateCompat.STATE_PAUSED)
                    updateNotification(isPlaying = false)
                    emitCurrentState("paused")
                }
            }
            setOnCompletionListener {
                mainHandler.removeCallbacks(progressRunnable)
                updateMediaSessionState(PlaybackStateCompat.STATE_PAUSED)
                updateNotification(isPlaying = false)
                emitCurrentState("paused")
                listener?.onEnded()
            }
            setOnErrorListener { _, what, extra ->
                mainHandler.removeCallbacks(progressRunnable)
                isPrepared = false
                updateMediaSessionState(PlaybackStateCompat.STATE_ERROR)
                updateNotification(isPlaying = false)
                listener?.onError("Unable to play Stream from Server ($what/$extra)")
                true
            }
        }

        try {
            player.setDataSource(streamUrl)
            player.prepareAsync()
            mediaPlayer = player
            updateMediaSessionState(PlaybackStateCompat.STATE_BUFFERING)
            emitCurrentState("paused")
        } catch (err: Exception) {
            releasePlayer()
            listener?.onError(err.message ?: "Unable to load Stream from Server")
            if (!isForeground) {
                stopSelf()
            }
        }
    }

    fun play() {
        if (currentStreamUrl == null) return
        if (!isPrepared) {
            pendingAutoPlay = true
            return
        }
        playInternal(requestFocus = true)
    }

    fun pause() {
        pendingAutoPlay = false
        resumeOnFocusGain = false
        pauseInternal()
        emitCurrentState("paused")
    }

    fun seekTo(positionSeconds: Double) {
        val clamped = clampPosition(positionSeconds)
        val player = mediaPlayer
        if (player != null && isPrepared) {
            player.seekTo((clamped * 1000.0).toInt())
        } else {
            pendingStartPositionSeconds = clamped
        }
        val playing = isCurrentlyPlaying()
        updateMediaSessionState(
            if (playing) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED,
        )
        emitCurrentState(if (playing) "playing" else "paused", overridePosition = clamped)
    }

    fun setVolume(volume: Double) {
        userVolume = volume.toFloat().coerceIn(0f, 1f)
        applyEffectiveVolume()
        emitCurrentState(currentStateName())
    }

    fun updateMetadata(metadata: TrackMetadata) {
        currentMetadata = metadata
        if (metadata.durationSeconds != null && metadata.durationSeconds > 0.0) {
            durationSeconds = metadata.durationSeconds
        }
        fetchArtwork(metadata.artworkUrl)
        updateMediaSessionMetadata()
        updateNotification(isPlaying = isCurrentlyPlaying())
    }

    fun stopPlayback() {
        pendingAutoPlay = false
        resumeOnFocusGain = false
        isDucked = false
        mainHandler.removeCallbacks(progressRunnable)
        abandonAudioFocus()
        releasePlayer()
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
        if (isCurrentlyPlaying()) {
            pause()
            listener?.onRemoteCommand("pause")
        } else {
            play()
            listener?.onRemoteCommand("play")
        }
    }

    private fun playInternal(requestFocus: Boolean) {
        if (requestFocus && !requestAudioFocus()) {
            listener?.onFocusChanged("loss")
            return
        }
        val player = mediaPlayer ?: return
        if (!isPrepared) return
        applyEffectiveVolume()
        mediaSession.isActive = true
        player.start()
        mainHandler.removeCallbacks(progressRunnable)
        mainHandler.post(progressRunnable)
        updateMediaSessionState(PlaybackStateCompat.STATE_PLAYING)
        ensureForeground(isPlaying = true)
        emitCurrentState("playing")
    }

    private fun pauseInternal() {
        mainHandler.removeCallbacks(progressRunnable)
        val player = mediaPlayer
        if (player != null && isPrepared && player.isPlaying) {
            player.pause()
        }
        updateMediaSessionState(PlaybackStateCompat.STATE_PAUSED)
        updateNotification(isPlaying = false)
    }

    private fun applyEffectiveVolume() {
        val effective = if (isDucked) userVolume * DUCK_MULTIPLIER else userVolume
        mediaPlayer?.setVolume(effective, effective)
    }

    private fun requestAudioFocus(): Boolean {
        val result = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build(),
                )
                .setOnAudioFocusChangeListener(audioFocusListener, mainHandler)
                .build()
            audioFocusRequest = request
            audioManager.requestAudioFocus(request)
        } else {
            @Suppress("DEPRECATION")
            audioManager.requestAudioFocus(
                audioFocusListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN,
            )
        }
        return result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    }

    private fun abandonAudioFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
            audioFocusRequest = null
        } else {
            @Suppress("DEPRECATION")
            audioManager.abandonAudioFocus(audioFocusListener)
        }
    }

    private fun releasePlayer() {
        val player = mediaPlayer
        mediaPlayer = null
        isPrepared = false
        if (player != null) {
            try {
                player.stop()
            } catch (_: IllegalStateException) {
                // Player may not be started yet.
            }
            player.release()
        }
    }

    private fun isCurrentlyPlaying(): Boolean {
        val player = mediaPlayer
        return player != null && isPrepared && player.isPlaying
    }

    private fun currentPositionSeconds(): Double {
        val player = mediaPlayer
        return if (player != null && isPrepared) {
            max(0.0, player.currentPosition / 1000.0)
        } else {
            pendingStartPositionSeconds
        }
    }

    private fun currentStateName(): String = when {
        currentStreamUrl == null -> "idle"
        isCurrentlyPlaying() -> "playing"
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
                val connection = URL(artworkUrl).openConnection() as HttpURLConnection
                connection.connectTimeout = ARTWORK_TIMEOUT_MS
                connection.readTimeout = ARTWORK_TIMEOUT_MS
                connection.doInput = true
                connection.inputStream.use { stream -> BitmapFactory.decodeStream(stream) }
            } catch (_: Exception) {
                null
            }
            mainHandler.post {
                if (artworkToken.get() != token) return@post
                currentArtwork = bitmap
                updateMediaSessionMetadata()
                updateNotification(isPlaying = isCurrentlyPlaying())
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
        private const val DUCK_MULTIPLIER = 0.2f

        const val ACTION_PLAY_PAUSE = "com.pingumusic.mediasession.PLAY_PAUSE"
        const val ACTION_NEXT = "com.pingumusic.mediasession.NEXT"
        const val ACTION_PREVIOUS = "com.pingumusic.mediasession.PREVIOUS"
        const val ACTION_STOP = "com.pingumusic.mediasession.STOP"
    }
}
