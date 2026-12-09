export const TWITCH_PLAYER_ORIGIN = 'https://player.twitch.tv'
export const EMBED_PARENT_URL = 'https://chat.rcw.lol/'
const EMBED_PARENT_HOST = 'chat.rcw.lol'

const EMBEDDABLE_LOGIN = /^[a-z0-9_]{1,25}$/

export const PlayerCommand = {
  Pause: 2,
  Play: 3,
  SetQuality: 8,
  SetMuted: 10,
} as const

export type PlayerCommandId = (typeof PlayerCommand)[keyof typeof PlayerCommand]

export type PlaybackState = 'Idle' | 'Ready' | 'Buffering' | 'Playing' | 'Ended'

export type PlayerQuality = { group: string; name: string }

export type PlayerState = {
  playback: PlaybackState
  muted: boolean
  quality: string
  qualities: PlayerQuality[]
}

export type PlayerMessage = { type: 'state'; state: PlayerState } | { type: 'event'; name: string }

export const AUTO_QUALITY = 'auto'
export const AUDIO_ONLY_QUALITY = 'audio_only'
export const SOURCE_QUALITY = 'chunked'

const PLAYBACK_STATES = new Set<string>(['Idle', 'Ready', 'Buffering', 'Playing', 'Ended'])

export function isEmbeddableLogin(login: string) {
  return EMBEDDABLE_LOGIN.test(login)
}

function playerUrl(login: string) {
  const params: [string, string][] = [
    ['channel', login],
    ['parent', EMBED_PARENT_HOST],
    ['referrer', EMBED_PARENT_URL],
    ['autoplay', 'true'],
    ['muted', 'false'],
    ['controls', 'false'],
  ]
  const query = params
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&')
  return `${TWITCH_PLAYER_ORIGIN}/?${query}`
}

// Twitch asks for embeds of at least 400x300 CSS pixels, so small players are
// laid out at that size and scaled down to fit.
export function buildPlayerHtml(login: string, token: string) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>
html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #000; }
iframe { position: absolute; top: 0; left: 0; border: 0; transform-origin: 0 0; background: #000; }
</style>
</head>
<body>
<iframe id="player" title="Twitch" allow="autoplay; fullscreen; encrypted-media" allowfullscreen scrolling="no" sandbox="allow-modals allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>
<script>
(function () {
  var ORIGIN = ${JSON.stringify(TWITCH_PLAYER_ORIGIN)};
  var TOKEN = ${JSON.stringify(token)};
  var MIN_WIDTH = 400;
  var MIN_HEIGHT = 300;
  var frame = document.getElementById('player');
  var last = '';

  function fit() {
    var width = window.innerWidth;
    var height = window.innerHeight;
    if (!width || !height) return;
    var scale = Math.min(1, width / MIN_WIDTH, height / MIN_HEIGHT);
    frame.style.width = width / scale + 'px';
    frame.style.height = height / scale + 'px';
    frame.style.transform = scale < 1 ? 'scale(' + scale + ')' : 'none';
  }

  function send(message) {
    message.token = TOKEN;
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
  }

  function qualities(list) {
    if (!Array.isArray(list)) return [];
    var result = [];
    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      if (!entry || typeof entry !== 'object' || typeof entry.group !== 'string' || !entry.group) continue;
      result.push({ group: entry.group, name: typeof entry.name === 'string' && entry.name ? entry.name : entry.group });
    }
    return result;
  }

  window.addEventListener('resize', fit);
  window.addEventListener('message', function (event) {
    if (event.origin !== ORIGIN || event.source !== frame.contentWindow) return;
    var data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.namespace === 'twitch-embed-player-proxy' && data.eventName === 'UPDATE_STATE') {
      var params = data.params && typeof data.params === 'object' ? data.params : {};
      var quality = params.quality;
      var state = {
        playback: typeof params.playback === 'string' ? params.playback : 'Idle',
        muted: params.muted === true,
        quality: typeof quality === 'string' ? quality : quality && typeof quality.group === 'string' ? quality.group : '',
        qualities: qualities(params.qualitiesAvailable)
      };
      var key = JSON.stringify(state);
      if (key === last) return;
      last = key;
      send({ type: 'state', state: state });
    } else if (data.namespace === 'twitch-embed' && typeof data.eventName === 'string') {
      send({ type: 'event', name: data.eventName });
    }
  });

  window.__pocketPlayer = function (command, params) {
    if (!frame.contentWindow) return;
    frame.contentWindow.postMessage({ eventName: command, params: params, namespace: 'twitch-embed-player-proxy' }, ORIGIN);
  };

  fit();
  frame.src = ${JSON.stringify(playerUrl(login))};
})();
</script>
</body>
</html>`
}

export function playerCommandScript(command: PlayerCommandId, params: unknown) {
  return `window.__pocketPlayer && window.__pocketPlayer(${JSON.stringify(command)}, ${JSON.stringify(params ?? null)}); true;`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parsePlayerMessage(raw: string, token: string): PlayerMessage | null {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(data) || data.token !== token) return null
  if (data.type === 'event' && typeof data.name === 'string') {
    return { type: 'event', name: data.name }
  }
  if (data.type !== 'state' || !isRecord(data.state)) return null
  const { playback, muted, quality, qualities } = data.state
  return {
    type: 'state',
    state: {
      playback:
        typeof playback === 'string' && PLAYBACK_STATES.has(playback)
          ? (playback as PlaybackState)
          : 'Idle',
      muted: muted === true,
      quality: typeof quality === 'string' ? quality : '',
      qualities: Array.isArray(qualities)
        ? qualities.flatMap((entry) =>
            isRecord(entry) && typeof entry.group === 'string' && entry.group
              ? [
                  {
                    group: entry.group,
                    name: typeof entry.name === 'string' && entry.name ? entry.name : entry.group,
                  },
                ]
              : [],
          )
        : [],
    },
  }
}

export function qualityLabel(quality: PlayerQuality) {
  if (quality.group === AUTO_QUALITY) return 'Auto'
  if (quality.group === AUDIO_ONLY_QUALITY) return 'Audio only'
  return quality.name.replace(/\s*\(source\)\s*$/i, '')
}

export function isSourceQuality(quality: PlayerQuality) {
  return quality.group === SOURCE_QUALITY
}
