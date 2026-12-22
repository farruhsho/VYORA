# Keep rules on top of the ones the libraries ship (Flutter, Play Billing, Google Mobile Ads, Credential Manager and
# Play Services bring their own consumer rules). Release builds run R8 (app/build.gradle.kts).

# Flutter's deferred components refer to Play Core, which this app does not include.
-dontwarn com.google.android.play.core.**

# Google sign-in (google_sign_in 7 through Credential Manager): the Play Services provider is found by reflection.
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** {
  <init>(...);
}
