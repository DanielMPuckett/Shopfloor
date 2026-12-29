/** Whether to hold the interface still, whatever the system setting says. */
export type Motion = 'system' | 'reduced'

const KEY = 'shopfloor.motion'

export function savedMotion(): Motion {
  return localStorage.getItem(KEY) === 'reduced' ? 'reduced' : 'system'
}

/** Marks the page, where index.css reads it. Call once at start, and again on a change. */
export function applyMotion(motion: Motion = savedMotion()): void {
  document.documentElement.dataset.motion = motion
}

export function setMotion(motion: Motion): void {
  localStorage.setItem(KEY, motion)
  applyMotion(motion)
}
