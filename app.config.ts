import type { ConfigContext, ExpoConfig } from 'expo/config'

export default ({ config }: ConfigContext): ExpoConfig => {
  const base = config as ExpoConfig
  if (process.env.APP_VARIANT !== 'development') return base

  return {
    ...base,
    name: 'Pocket Dev',
    android: {
      ...base.android,
      package: `${base.android?.package}.dev`,
    },
  }
}
