// Sets the app version in app.json from a release tag, e.g.
//   node .github/scripts/set-version.mjs v1.2.3
//
// Android needs versionCode to go up with every release, so it is derived from
// the version: 1.2.3 -> 1002003.
import { readFileSync, writeFileSync } from 'node:fs'

const input = process.argv[2] ?? ''
const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(input)
if (!match) {
  console.error(`Expected a version like v1.2.3, got "${input}".`)
  process.exit(1)
}

const [major, minor, patch] = match.slice(1).map(Number)
if (minor > 999 || patch > 999) {
  console.error('Minor and patch versions must be 999 or lower.')
  process.exit(1)
}

const version = `${major}.${minor}.${patch}`
const versionCode = major * 1_000_000 + minor * 1_000 + patch

const appJson = JSON.parse(readFileSync('app.json', 'utf8'))
appJson.expo.version = version
appJson.expo.android = { ...appJson.expo.android, versionCode }
writeFileSync('app.json', `${JSON.stringify(appJson, null, 2)}\n`)

console.log(`version ${version}, versionCode ${versionCode}`)
