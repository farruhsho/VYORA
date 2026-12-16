# DASTOVIA — Known issues

| ID | Date | Issue | Severity | Status |
|---|---|---|---|---|
| K-001 | 2026-12-16 | Environment: `ANDROID_HOME` is set to `C:\Program Files\Java\jdk-17` (a JDK path, not the Android SDK). Flutter still finds the SDK at `%LOCALAPPDATA%\Android\Sdk`. `java` on PATH is 1.8 while `JAVA_HOME` is JDK 17. Flutter uses the Android Studio JBR 21. | Low (machine config) | Open: the founder can set `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk` |
| K-002 | 2026-12-16 | The `.idea/` IntelliJ project at the repo root still points at the old Flutter location (`app.iml` moved to `apps/mobile/`). Reopen `apps/mobile` in Android Studio. | Low | Open |
