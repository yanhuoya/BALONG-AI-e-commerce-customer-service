/** Only the verified Pinduoduo chat CDN can promote a plain buyer URL to a photo. */
export function pddChatPictureLink(content: string) {
  const value = content.trim()
  if (value.length > 2048 || !value.startsWith('https://') || /\s/.test(value)) return undefined
  try {
    const url = new URL(value)
    if (
      url.hostname === 'chat-img.pddugc.com' &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash &&
      /\.(?:jpe?g|png|webp|gif)$/i.test(url.pathname)
    )
      return value
  } catch {
    return undefined
  }
}
