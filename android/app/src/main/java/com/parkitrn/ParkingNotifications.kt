package com.parkitrn

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import com.facebook.react.bridge.*
import org.json.JSONObject
import java.util.UUID

private const val TOKEN = "com.parkitrn.parkingAction"
private const val PREFS = "parkingActions"

class SkipParkingAlert : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val token = intent.getStringExtra(TOKEN) ?: return
    context.getSharedPreferences(PREFS, 0).edit().remove(token).apply()
    context.getSystemService(NotificationManager::class.java).cancel(intent.getIntExtra("id", 0))
  }
}

class ParkingNotifications(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
  override fun getName() = "ParkingNotifications"
  private val prefs = context.getSharedPreferences(PREFS, 0)

  init {
    context.addActivityEventListener(object : BaseActivityEventListener() {
      override fun onNewIntent(intent: Intent) {
        if (intent.hasExtra(TOKEN)) {
          context.currentActivity?.intent = intent
          context.emitDeviceEvent("parkingAction", null)
        }
      }
    })
  }

  @ReactMethod
  fun consume(promise: Promise) {
    val token = context.currentActivity?.intent?.getStringExtra(TOKEN)
    val json = token?.let { prefs.getString(it, null) }
    if (json != null) {
      prefs.edit().remove(token).apply()
      context.getSystemService(NotificationManager::class.java).cancel(JSONObject(json).getInt("id"))
    }
    promise.resolve(json)
  }

  @ReactMethod
  fun show(data: ReadableMap, title: String, body: String, promise: Promise) {
    try {
      val id = (data.getString("sessionId") + ":" + data.getString("slotId")).hashCode()
      val token = UUID.randomUUID().toString()
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      val go = PendingIntent.getActivity(context, id,
        Intent(context, MainActivity::class.java).putExtra(TOKEN, token), flags)
      val skip = PendingIntent.getBroadcast(context, id,
        Intent(context, SkipParkingAlert::class.java).putExtra(TOKEN, token).putExtra("id", id), flags)
      val card = RemoteViews(context.packageName, R.layout.parking_alert).apply {
        setTextViewText(R.id.parking_title, title)
        setTextViewText(R.id.parking_body, body)
        setOnClickPendingIntent(R.id.parking_go, go)
        setOnClickPendingIntent(R.id.parking_skip, skip)
      }
      val notification = NotificationCompat.Builder(context, "parking_alerts")
        .setSmallIcon(R.drawable.ic_parking_notification)
        .setColor(Color.rgb(8, 74, 153))
        .setContentTitle(title).setContentText(body)
        .setStyle(NotificationCompat.DecoratedCustomViewStyle())
        .setCustomBigContentView(card)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setContentIntent(go).setDeleteIntent(skip).setAutoCancel(true)
        .build()
      val edit = prefs.edit()
      for ((key, value) in prefs.all) {
        val old = JSONObject(value as String)
        if (old.getInt("id") == id || System.currentTimeMillis() - old.getLong("time") > 86400000)
          edit.remove(key)
      }
      edit.putString(token, JSONObject().put("data", JSONObject(data.toHashMap()))
        .put("id", id).put("time", System.currentTimeMillis()).toString()).apply()
      context.getSystemService(NotificationManager::class.java).notify(id, notification)
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("parking_notification", error)
    }
  }
}
