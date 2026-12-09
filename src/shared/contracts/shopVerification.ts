/** Older paused jobs persisted the reason as display text. */
export function requiresStoreVerification(reason: string | undefined): boolean {
  return /人工验证|安全验证|滑动验证|滑块|验证码|platform_verification_required/.test(reason ?? '')
}
