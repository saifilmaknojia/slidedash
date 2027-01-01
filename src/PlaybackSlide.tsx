import { useLayoutEffect, useRef, type ComponentProps } from 'react'
import { Slide } from './Slide'
import { transitionDuration, type SlideTransition } from './transitions'

type Props = ComponentProps<typeof Slide> & { transition: SlideTransition }
const scrollers = (node: HTMLElement) => Array.from(node.querySelectorAll<HTMLElement>('.slide, pre'))
const scrollPositions = (node: HTMLElement) => scrollers(node).map(el => ({ top: el.scrollTop, left: el.scrollLeft }))

/** Only fullscreen playback mounts this component; editor previews stay static. */
export function PlaybackSlide({ transition, ...props }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const previous = useRef<{ index: number, node: HTMLElement, scroll: ReturnType<typeof scrollPositions> } | null>(null)
  const { index, slide, cover, theme, scale, images, diagrams } = props

  useLayoutEffect(() => {
    const incoming = frame.current!, paper = host.current!
    const old = previous.current
    previous.current = { index, node: incoming.cloneNode(true) as HTMLElement, scroll: scrollPositions(incoming) }
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (!old || old.index === index || transition === 'none' || motion.matches) return
    const outgoing = old.node
    outgoing.classList.add('playback-outgoing')
    outgoing.setAttribute('aria-hidden', 'true')
    outgoing.inert = true
    paper.prepend(outgoing)
    // Detached clones have no scrollable layout. Restore after attaching them.
    scrollers(outgoing).forEach((el, i) => {
      el.scrollTop = old.scroll[i].top
      el.scrollLeft = old.scroll[i].left
    })
    const direction = index > old.index ? 1 : -1
    const options = { duration: transitionDuration, easing: 'ease-in-out' }
    const animations: Animation[] = []
    if (transition === 'fade') {
      animations.push(incoming.animate([{ opacity: 0 }, { opacity: 1 }], options))
    } else if (transition === 'push') {
      animations.push(incoming.animate([{ transform: `translateX(${direction * 100}%)` }, { transform: 'translateX(0)' }], options))
      animations.push(outgoing.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-direction * 100}%)` }], options))
    } else {
      const hidden = direction > 0 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)'
      animations.push(incoming.animate([{ clipPath: hidden }, { clipPath: 'inset(0 0 0 0)' }], options))
    }
    const stop = () => { animations.forEach(animation => animation.cancel()); outgoing.remove() }
    // Cancelled promises are expected when navigating rapidly or exiting.
    void Promise.all(animations.map(animation => animation.finished)).then(stop, stop)
    const reduce = () => { if (motion.matches) stop() }
    motion.addEventListener('change', reduce)
    return () => { motion.removeEventListener('change', reduce); stop() }
  }, [index, slide, cover, theme, scale, images, diagrams, transition])

  return <div ref={host} className="paper playback-paper">
    <div ref={frame} className="playback-frame" onScrollCapture={() => {
      if (previous.current) previous.current.scroll = scrollPositions(frame.current!)
    }}><Slide key={index} {...props}/></div>
  </div>
}
