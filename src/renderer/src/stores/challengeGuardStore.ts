import { create } from 'zustand'

interface ChallengeGuardState {
  active: boolean
  pendingAction: (() => void) | null
  setActive: (active: boolean) => void
  guardNavigate: (action: () => void) => void
  confirmLeave: () => void
  cancelLeave: () => void
}

export const useChallengeGuardStore = create<ChallengeGuardState>((set, get) => ({
  active: false,
  pendingAction: null,

  setActive: (active) => set({ active, pendingAction: active ? get().pendingAction : null }),

  guardNavigate: (action) => {
    if (get().active) {
      set({ pendingAction: action })
    } else {
      action()
    }
  },

  confirmLeave: () => {
    const action = get().pendingAction
    set({ active: false, pendingAction: null })
    action?.()
  },

  cancelLeave: () => set({ pendingAction: null })
}))
