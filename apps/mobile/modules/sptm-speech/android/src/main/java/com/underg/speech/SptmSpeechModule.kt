package com.underg.speech

import android.app.Activity
import android.content.Intent
import android.speech.RecognizerIntent
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Delegate recording and consent to the system recognizer. Only its text result
// crosses the bridge. SPTM never requests raw microphone access.
class SptmSpeechModule : Module() {
  private val requestId = 48321
  private var pending: Promise? = null
  private fun intent() = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
    putExtra(RecognizerIntent.EXTRA_LANGUAGE, "tr-TR")
    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
  }

  override fun definition() = ModuleDefinition {
    Name("SptmSpeech")
    Function("available") {
      appContext.currentActivity?.let { intent().resolveActivity(it.packageManager) != null } ?: false
    }
    AsyncFunction("listen") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("NO_SCREEN", "No activity", null)
      } else {
        activity.runOnUiThread {
          if (pending != null) {
            promise.reject("BUSY", "Already listening", null)
          } else {
            pending = promise
            try {
              activity.startActivityForResult(intent(), requestId)
            } catch (e: Exception) {
              pending = null
              promise.reject("UNAVAILABLE", "Speech unavailable", e)
            }
          }
        }
      }
    }
    OnActivityResult { _, event ->
      if (event.requestCode == requestId) {
        val result = if (event.resultCode == Activity.RESULT_OK)
          event.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull() else null
        pending?.resolve(result.orEmpty())
        pending = null
      }
    }
    OnDestroy {
      pending?.reject("CLOSED", "Closed", null)
      pending = null
    }
  }
}
