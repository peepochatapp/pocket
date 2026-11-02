/**
 * HTTP requests that still finish while the app is in the background.
 *
 * React Native's `fetch` resolves its promise through `setTimeout(0)`, and on
 * Android JS timers only run while the app is on screen. So a `fetch` started
 * in the background hangs until the user comes back. XMLHttpRequest reports
 * through native events instead, which keep arriving in the background.
 */

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

const DEFAULT_TIMEOUT_MS = 10_000

export function getJson<T>(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('GET', url)
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
    // Enforced natively, so it works without JS timers.
    xhr.timeout = timeoutMs
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new HttpError(`Request failed (${xhr.status}): ${url}`, xhr.status))
        return
      }
      try {
        resolve(JSON.parse(xhr.responseText) as T)
      } catch {
        reject(new HttpError(`Invalid JSON: ${url}`, xhr.status))
      }
    }
    xhr.onerror = () => reject(new HttpError(`Network error: ${url}`, 0))
    xhr.ontimeout = () => reject(new HttpError(`Timed out: ${url}`, 0))
    xhr.onabort = () => reject(new HttpError(`Aborted: ${url}`, 0))
    xhr.send()
  })
}

export type HttpResponse = {
  status: number
  text: string
  header: (name: string) => string | null
}

/**
 * Any-method request over XHR. Resolves for every HTTP status so the caller can
 * read error bodies; rejects with an HttpError (status 0) only on network
 * failure, timeout or abort.
 */
export function sendRequest(
  method: string,
  url: string,
  headers: Record<string, string> = {},
  body?: string,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<HttpResponse> {
  return new Promise<HttpResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(method, url)
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
    xhr.timeout = timeoutMs
    xhr.onload = () =>
      resolve({
        status: xhr.status,
        text: xhr.responseText ?? '',
        header: (name) => xhr.getResponseHeader(name),
      })
    xhr.onerror = () => reject(new HttpError(`Network error: ${url}`, 0))
    xhr.ontimeout = () => reject(new HttpError(`Timed out: ${url}`, 0))
    xhr.onabort = () => reject(new HttpError(`Aborted: ${url}`, 0))
    xhr.send(body ?? null)
  })
}

/**
 * Closes a WebSocket. Android RN ignores `close()` while the socket is still
 * CONNECTING, so the socket would open later and leak; close it once it opens.
 */
export function closeSocket(socket: WebSocket | null | undefined, code = 1000, reason?: string) {
  if (!socket) return
  if (socket.readyState === WebSocket.CONNECTING) {
    socket.addEventListener('open', () => socket.close(code, reason))
    return
  }
  if (socket.readyState === WebSocket.OPEN) socket.close(code, reason)
}
