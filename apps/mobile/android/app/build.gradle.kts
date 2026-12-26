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

/**
 * The upload key: storeFile, storePassword, keyAlias, keyPassword. Never in git (android/.gitignore). The founder makes it
 * once with tools/create-upload-key.ps1; key.properties.example lists the fields.
 */
val uploadKey = properties("key.properties")
val hasUploadKey = listOf("storeFile", "storePassword", "keyAlias", "keyPassword").all {
    !uploadKey.getProperty(it).isNullOrBlank()
}

/**
 * Google Play: since 31 Aug 2026 new apps and updates must target Android 16 (API 36). Never below that, whatever the
 * Flutter default is. Raise it when Google announces the next level (about every August).
 */
val playTargetSdk = 36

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
    compileSdk = maxOf(flutter.compileSdkVersion, playTargetSdk)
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
        targetSdk = maxOf(flutter.targetSdkVersion, playTargetSdk)
        // From pubspec.yaml "version: <name>+<code>". The code must grow with every upload and can never go back.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        manifestPlaceholders["appLinkHost"] = appLinkHost
        manifestPlaceholders["admobAppId"] = admobAppId
    }

    if (admobAppId.isEmpty()) {
        sourceSets.getByName("release").manifest.srcFile("src/noAdmob/AndroidManifest.xml")
    }

    signingConfigs {
        if (hasUploadKey) {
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
            // Without the upload key the build is signed with this computer's debug key, only to check that it builds. It is
            // then marked debuggable, which Google Play always refuses, and its version says so; the build warns (below).
            signingConfig = signingConfigs.findByName("upload") ?: signingConfigs.getByName("debug")
            if (!hasUploadKey) versionNameSuffix = "-not-for-upload"
        }
    }

    buildTypes {
        getByName("release") {
            // R8: shrink, optimise and obfuscate the Kotlin and Java side. The plugins bring their own keep rules; the few
            // the app needs on top are in proguard-rules.pro.
            // A bundle without the upload key must never reach Play by mistake: Play refuses debuggable bundles.
            isDebuggable = !hasUploadKey
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
}

if (!hasUploadKey) {
    gradle.taskGraph.whenReady {
        if (allTasks.any { it.name.contains("ProdRelease") }) {
            val line = "=".repeat(78)
            logger.warn(
                "\n$line\nNOT SIGNED FOR UPLOAD: android/key.properties is missing, so this production release is signed\n" +
                    "with this computer's DEBUG key, marked debuggable and versioned '-not-for-upload'. Google Play\n" +
                    "refuses it. Make the upload key with tools/create-upload-key.ps1, then build again.\n$line",
            )
        }
    }
}

flutter {
    source = "../.."
}
