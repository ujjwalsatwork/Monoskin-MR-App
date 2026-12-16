package com.monoskinmrapp

import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.swmansion.rnscreens.fragment.restoration.RNScreensFragmentFactory

class MainActivity : ReactActivity() {

  /**
   * Required by react-native-screens (see its README, "Android" setup).
   *
   * When Android kills the backgrounded app to free memory (very common on OnePlus /
   * Oppo / Xiaomi while the MR is in Google Maps or Instagram copying a link) and the
   * MR then returns from Recents, Android tries to restore the screen fragments from
   * the saved state. Without this factory that throws
   * "IllegalStateException: Screen fragments should never be restored" and the app
   * crashes on return. The factory hands back placeholder fragments instead, so the
   * app starts cleanly and React Native re-renders the screens itself.
   *
   * Reproduced on a OnePlus 7 Pro with v1.0.2 (versionCode 7): background the app,
   * `adb shell am kill com.monoskin.mrapp`, reopen from Recents → crash.
   */
  override fun onCreate(savedInstanceState: Bundle?) {
    supportFragmentManager.fragmentFactory = RNScreensFragmentFactory()
    super.onCreate(savedInstanceState)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "MonoskinMRApp"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
