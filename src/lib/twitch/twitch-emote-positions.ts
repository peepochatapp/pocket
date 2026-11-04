const SURROGATE = /[\uD800-\uDFFF]/

/** Length in UTF-16 units of the code point at `index`, the way `for...of` steps through a string. */
function codePointLength(text: string, index: number) {
  const code = text.charCodeAt(index)
  if (code < 0xd800 || code > 0xdbff || index + 1 >= text.length) return 1
  const next = text.charCodeAt(index + 1)
  return next >= 0xdc00 && next <= 0xdfff ? 2 : 1
}

export function codePointRangeToUtf16Indices(
  text: string,
  codePointStart: number,
  codePointEnd: number
): { start: number; end: number } | null {
  if (codePointStart < 0 || codePointEnd < codePointStart) {
    return null
  }

  let start = -1
  let codePoint = 0
  let utf16Index = 0
  while (utf16Index < text.length) {
    const length = codePointLength(text, utf16Index)
    if (codePoint === codePointStart) start = utf16Index
    if (codePoint === codePointEnd) {
      return { start, end: utf16Index + length - 1 }
    }
    codePoint += 1
    utf16Index += length
  }

  if (start < 0) {
    return null
  }
  return { start, end: text.length - 1 }
}

/**
 * `codePointRangeToUtf16Indices` bound to one text, for looking up many
 * ranges in the same message. Text without surrogate pairs (most chat) maps
 * code points to UTF-16 indices one to one, so it skips the walk.
 */
export function codePointRangeResolver(
  text: string
): (codePointStart: number, codePointEnd: number) => { start: number; end: number } | null {
  if (SURROGATE.test(text)) {
    return (codePointStart, codePointEnd) => codePointRangeToUtf16Indices(text, codePointStart, codePointEnd)
  }
  const length = text.length
  return (codePointStart, codePointEnd) => {
    if (codePointStart < 0 || codePointEnd < codePointStart || codePointStart >= length) {
      return null
    }
    return { start: codePointStart, end: Math.min(codePointEnd, length - 1) }
  }
}
