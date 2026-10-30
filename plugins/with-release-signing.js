// Signs Android release builds with an upload keystore when one is provided,
// and falls back to the debug keystore otherwise.
//
// The keystore comes from these Gradle properties. Set them in
// ~/.gradle/gradle.properties, or as ORG_GRADLE_PROJECT_<name> env vars:
//   releaseStoreFile      absolute path to the .jks file
//   releaseStorePassword
//   releaseKeyAlias
//   releaseKeyPassword
//
// EAS builds don't use these; they sign with the credentials stored on EAS.
const { withAppBuildGradle } = require('expo/config-plugins')

const RELEASE_SIGNING_CONFIG = `
        release {
            if (findProperty('releaseStoreFile')) {
                storeFile file(findProperty('releaseStoreFile'))
                storePassword findProperty('releaseStorePassword')
                keyAlias findProperty('releaseKeyAlias')
                keyPassword findProperty('releaseKeyPassword')
            }
        }`

const RELEASE_SIGNING_REF =
  "signingConfig findProperty('releaseStoreFile') ? signingConfigs.release : signingConfigs.debug"

function replaceOnce(source, pattern, replacement, description) {
  if (!pattern.test(source)) {
    throw new Error(
      `with-release-signing: could not find ${description} in android/app/build.gradle. ` +
        'The Expo template may have changed; update plugins/with-release-signing.js.',
    )
  }
  return source.replace(pattern, replacement)
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (config) => {
    let gradle = config.modResults.contents
    if (gradle.includes("findProperty('releaseStoreFile')")) return config

    // Add a release signing config after the debug one.
    gradle = replaceOnce(
      gradle,
      /(signingConfigs\s*\{\s*debug\s*\{[^}]*\})/,
      `$1${RELEASE_SIGNING_CONFIG}`,
      'the debug signing config',
    )

    // Point the release build type at it.
    gradle = replaceOnce(
      gradle,
      /(release\s*\{[^{}]*?)signingConfig signingConfigs\.debug/,
      `$1${RELEASE_SIGNING_REF}`,
      'the release build type signing config',
    )

    config.modResults.contents = gradle
    return config
  })
}
