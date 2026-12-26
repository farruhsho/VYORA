package com.dastovia.app

import android.content.Context
import android.content.pm.PackageManager
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // What the ad SDK cannot tell Dart: whether this build has an AdMob app id, and the IAB TCF answer that the consent
        // form of the network stored (lib/core/ads/admob_rewarded_ads.dart).
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "app/ad_config").setMethodCallHandler { call, result ->
            when (call.method) {
                "appIdConfigured" -> result.success(admobAppId().isNotBlank())
                "tcf" -> result.success(tcf())
                else -> result.notImplemented()
            }
        }
    }

    /** Empty in a release build made without ADMOB_APP_ID (android/app/build.gradle.kts). */
    private fun admobAppId(): String = try {
        val info = packageManager.getApplicationInfo(packageName, PackageManager.GET_META_DATA)
        info.metaData?.getString("com.google.android.gms.ads.APPLICATION_ID").orEmpty()
    } catch (_: Exception) {
        ""
    }

    /** The IAB TCF v2 keys that the UMP form writes to the default preferences. Null values are not in the map. */
    private fun tcf(): Map<String, Any> {
        val prefs = getSharedPreferences("${packageName}_preferences", Context.MODE_PRIVATE)
        val answer = mutableMapOf<String, Any>()
        val all = prefs.all
        (all["IABTCF_gdprApplies"] as? Number)?.let { answer["gdprApplies"] = it.toInt() }
        (all["IABTCF_PurposeConsents"] as? String)?.let { answer["purposeConsents"] = it }
        return answer
    }
}
