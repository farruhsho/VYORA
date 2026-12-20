import java.util.Properties

plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

fun properties(file: String) = Properties().apply {
    val source = rootProject.file(file)
    if (source.exists()) source.inputStream().use { load(it) }
}

/** Generated from packages/contracts by tool/generate.mjs. */
val brandName: String = properties("brand.properties").getProperty("name")

/** The upload key: storeFile, storePassword, keyAlias, keyPassword. Never in git. */
val uploadKey = properties("key.properties")

/**
 * Host whose https links open the app. Without one it is a name that can never exist, so no link is claimed.
 * Set with APP_LINK_HOST in the environment or -PAPP_LINK_HOST=...; the site must serve /.well-known/assetlinks.json.
 */
val appLinkHost: String = providers.gradleProperty("APP_LINK_HOST")
    .orElse(providers.environmentVariable("APP_LINK_HOST"))
    .getOrElse("links.invalid")

/**
 * The AdMob app id of release builds (ca-app-pub-...~...), from the founder's AdMob account. Set with ADMOB_APP_ID in the
 * environment or -PADMOB_APP_ID=... Debug and profile builds always take Google's sample id from their own manifests.
 * Without one a release build leaves the ad SDK out of its start and the app answers "awaiting configuration" (R-CONF).
 */
val admobAppId: String = providers.gradleProperty("ADMOB_APP_ID")
    .orElse(providers.environmentVariable("ADMOB_APP_ID"))
    .getOrElse("")
    .trim()

/** Google's public sample app id: it serves only test ads, so a release build refuses it. */
val sampleAdmobAppId = "ca-app-pub-3940256099942544~3347511713"

if (admobAppId.isNotEmpty() && (admobAppId == sampleAdmobAppId || !Regex("""ca-app-pub-\d+~\d+""").matches(admobAppId))) {
    throw GradleException("ADMOB_APP_ID must be the app id of our AdMob account (ca-app-pub-<digits>~<digits>), not Google's sample id")
}

android {
    namespace = "com.dastovia.app"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = JavaVersion.VERSION_17.toString()
    }

    defaultConfig {
        applicationId = "com.dastovia.app"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        manifestPlaceholders["appLinkHost"] = appLinkHost
        manifestPlaceholders["admobAppId"] = admobAppId
    }

    if (admobAppId.isEmpty()) {
        sourceSets.getByName("release").manifest.srcFile("src/noAdmob/AndroidManifest.xml")
    }

    signingConfigs {
        if (!uploadKey.isEmpty) {
            create("upload") {
                storeFile = rootProject.file(uploadKey.getProperty("storeFile"))
                storePassword = uploadKey.getProperty("storePassword")
                keyAlias = uploadKey.getProperty("keyAlias")
                keyPassword = uploadKey.getProperty("keyPassword")
            }
        }
    }

    flavorDimensions += "environment"
    productFlavors {
        create("dev") {
            dimension = "environment"
            applicationIdSuffix = ".dev"
            manifestPlaceholders["appLabel"] = "$brandName Dev"
            signingConfig = signingConfigs.getByName("debug")
        }
        create("prod") {
            dimension = "environment"
            manifestPlaceholders["appLabel"] = brandName
            // Without the upload key a production release stays unsigned: it cannot be installed or published by mistake.
            signingConfig = signingConfigs.findByName("upload")
        }
    }
}

flutter {
    source = "../.."
}
