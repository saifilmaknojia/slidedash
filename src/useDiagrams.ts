import { useEffect, useMemo, useState } from 'react'
import { diagramSources, renderDiagram, type Diagrams, type DiagramResult } from './diagrams'
import type { SlideData } from './slides'
import type { Theme } from './themes'

const empty: Diagrams = new Map()

/** One result per unique source/theme, shared by every slide surface. */
export function useDiagrams(slides: SlideData[], theme: Theme) {
  const sources = useMemo(() => [...new Set(slides.flatMap(diagramSources))], [slides])
  const key = JSON.stringify(sources), colors = JSON.stringify(theme)
  const [state, setState] = useState<{ colors: string, entries: Diagrams }>({ colors: '', entries: empty })
  const diagrams = state.colors === colors ? state.entries : empty
  const loading = sources.some(source => !diagrams.has(source))
  useEffect(() => {
    let cancelled = false
    const entries = new Map<string, DiagramResult>()
    for (const source of sources) {
      const result = diagrams.get(source)
      if (result) entries.set(source, result)
    }
    setState({ colors, entries })
    // Let typing settle. Cancelled requests never publish stale source/themes.
    const timer = setTimeout(() => {
      void (async () => {
        for (const source of sources) {
          if (cancelled) return
          if (entries.has(source)) continue
          const result = await renderDiagram(source, theme)
          if (cancelled) return
          entries.set(source, result)
          setState({ colors, entries: new Map(entries) })
        }
      })()
    }, 150)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [key, colors])
  return { diagrams, loading }
}
