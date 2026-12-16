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
