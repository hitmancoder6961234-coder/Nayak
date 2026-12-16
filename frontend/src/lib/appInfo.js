import { Capacitor } from '@capacitor/core'

// Latest signed Nayak Android app (published by .github/workflows/android-apk.yml)
export const APP_DOWNLOAD_URL =
  'https://github.com/hitmancoder6961234-coder/Nayak/releases/download/android-latest/Nayak.apk'

// True inside the installed Android app: no need to offer the download there.
export const IS_NATIVE_APP = Capacitor.isNativePlatform()
