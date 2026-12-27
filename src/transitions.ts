export const transitions = ['none', 'fade', 'push', 'wipe'] as const
export type SlideTransition = typeof transitions[number]
export const transitionDuration = 500

export function slideTransition(value: unknown): SlideTransition {
  return transitions.find(option => option === value) ?? 'none'
}

// Standard PresentationML transitions; no timings, sounds or automatic advance.
// PptxGenJS has no transition API, so pptxFile inserts this after clrMapOvr.
export function transitionXml(value: SlideTransition) {
  const effect = { none: '', fade: '<p:fade/>', push: '<p:push dir="l"/>', wipe: '<p:wipe dir="l"/>' }[slideTransition(value)]
  return effect ? `<p:transition spd="fast" advClick="1">${effect}</p:transition>` : ''
}
