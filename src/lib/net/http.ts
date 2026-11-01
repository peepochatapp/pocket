/**
 * GET requests that still finish while the app is in the background.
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
