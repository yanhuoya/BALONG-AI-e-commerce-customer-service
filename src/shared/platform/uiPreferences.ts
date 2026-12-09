/** 本机界面偏好。预览或隐私模式禁用存储时仍允许操作。 */
export function skimUiPreference(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
export function inscribeUiPreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* Use in-memory state for this session. */
  }
}

const previousPreferencePrefixes = {
  shopOnboardingProgress: 'shop-onboarding-progress',
  shopOnboardingTask: 'shop-onboarding-task',
  onboardingCatalogCount: 'onboarding-catalog-count',
} as const

type PreferencePrefix = keyof typeof previousPreferencePrefixes

export function compatibleUiPreference(prefix: PreferencePrefix, suffix: string) {
  const key = prefix + ':' + suffix
  const previousTokenKey = previousPreferencePrefixes[prefix] + ':' + suffix
  return {
    read: () => skimUiPreference(previousTokenKey) ?? skimUiPreference(key),
    write: (value: string) => {
      inscribeUiPreference(previousTokenKey, value)
      inscribeUiPreference(key, value)
    },
    remove: () => {
      try {
        localStorage.removeItem(previousTokenKey)
        localStorage.removeItem(key)
      } catch {
        /* Storage can be unavailable in a restricted profile. */
      }
    },
  }
}
