// Carries photos of someone's writing to the next screen. They are only used once, so they are not saved.
export const bag = { photos: [] }

// Kept until the tab is closed, so a refresh does not lose what was typed.
export function remember(key, value) {
  try { value === null ? sessionStorage.removeItem(key) : sessionStorage.setItem(key, JSON.stringify(value)) } catch { /* private mode or full */ }
}
export function recall(key) {
  try { return JSON.parse(sessionStorage.getItem(key)) } catch { return null }
}
