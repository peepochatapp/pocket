// Lets the stream player shrink Pocket's activity into a picture-in-picture window.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins')

module.exports = function withPictureInPicture(config) {
  return withAndroidManifest(config, (config) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(config.modResults)
    activity.$['android:supportsPictureInPicture'] = 'true'
    return config
  })
}
