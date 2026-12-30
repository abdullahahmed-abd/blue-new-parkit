package com.parkitrn

import android.content.Intent
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class AuthBrowserModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "AuthBrowser"

  @ReactMethod
  fun openUrl(url: String, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "Current activity is unavailable")
      return
    }
    activity.runOnUiThread {
      try {
        val uri = Uri.parse(url)
        val customTabsIntent = CustomTabsIntent.Builder()
          .setShowTitle(true)
          .build()
        customTabsIntent.launchUrl(activity, uri)
        promise.resolve(true)
      } catch (e: Exception) {
        try {
          val fallback = Intent(Intent.ACTION_VIEW, Uri.parse(url))
          fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          reactContext.startActivity(fallback)
          promise.resolve(true)
        } catch (err: Exception) {
          promise.reject("OPEN_URL_FAILED", err.message, err)
        }
      }
    }
  }
}

