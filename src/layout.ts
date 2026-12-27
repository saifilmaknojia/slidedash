import type { SlideData } from './slides'
import type { Nodes, RootContent } from 'mdast'

// Coordinates are fractions of a 100-unit-wide slide, independent of the renderer.
export const page = { width: 100, height: 56.25 }
export const rowGap = 1.4

export function layoutFor(slide: SlideData, index: number, sample: boolean) {
  const first = slide.blocks[0]
  const h1 = (!slide.layout || slide.layout === 'auto')
    && (slide.leadingHeading?.depth ?? (first.type === 'heading' ? first.depth : undefined)) === 1
  const kind = h1 && index === 0 ? 'title'
    : h1 && (slide.leadingHeading?.standalone ?? slide.blocks.length === 1) ? 'section' : 'content'
  const illustrated = kind === 'title' && sample
  const compact = slide.spacing === 'compact'
  const inset = compact ? 5 : 7
  const top = compact ? 5 : illustrated ? 9 : 8
  const featured = slide.layout === 'quote' || slide.layout === 'number'
  const centered = featured || kind === 'section' || (kind === 'title' && !illustrated)

  return {
    kind, illustrated,
    x: inset, y: top,
    width: page.width - 2 * inset,
    height: page.height - top - (illustrated ? 0 : compact ? 5 : 8),
    vertical: centered ? 'center' : 'start',
    align: featured || kind === 'section' ? 'center' : 'left',
    featureSize: slide.layout === 'quote' ? compact ? 4.6 : 5 : compact ? 16 : 18,
    headingSize: kind === 'content' ? compact ? 5.7 : 6.5 : 8.8,
    bodySize: 3.1,
    headingGap: kind === 'title' ? 2 : kind === 'section' ? 0 : compact ? 1.5 : 4,
    rowGap: compact ? .7 : rowGap,
    lineHeight: compact ? 1.3 : 1.55,
  } as const
}

/** Quote paragraphs may sit inside a blockquote; lists/tables/images stay ordinary. */
export function featuredBlocks(slide: SlideData): Nodes[] {
  if (slide.layout !== 'quote' && slide.layout !== 'number') return []
  const hasText = (node: Nodes): boolean => node.type === 'text' || node.type === 'inlineCode'
    ? !!node.value.trim() : 'children' in node && node.children.some(hasText)
  const candidates = (nodes: RootContent[]): RootContent[] => nodes.flatMap(node => node.type === 'blockquote'
    ? candidates(node.children) : (node.type === 'paragraph' || node.type === 'heading') && hasText(node) ? [node] : [])
  const text = candidates(slide.blocks)
  const first = slide.layout === 'quote' ? text.find(node => node.type === 'paragraph') ?? text[0] : text[0]
  if (!first) return []
  // Image normalization retains the authored block's source span on each row,
  // including blocks after images and inside quotes. Keep that text together.
  const start = first.position?.start.offset, end = first.position?.end.offset
  return start === undefined || end === undefined ? [first] : text.filter(node => node.type === first.type
    && node.position?.start.offset === start && node.position?.end.offset === end)
}

/** Shared reading order for browser regions and editable PowerPoint blocks. */
export function slideRegions(slide: SlideData): { heading: RootContent[], columns: RootContent[][], media: number } {
  if (!slide.layout || slide.layout === 'auto' || slide.layout === 'quote' || slide.layout === 'number') return { heading: [], columns: [slide.blocks], media: -1 }
  const headingIndices = new Set(slide.leadingHeading?.rowIndices ?? slide.leadingHeading?.blockIndices ?? [])
  const heading = slide.blocks.filter((_, i) => headingIndices.has(i))
  const body = slide.blocks.filter((_, i) => !headingIndices.has(i))
  if (slide.layout === 'columns') {
    if (slide.columnBreak !== undefined) {
      const split = slide.blocks.slice(0, slide.columnBreak).filter((_, i) => !headingIndices.has(i)).length
      return { heading, columns: [body.slice(0, split), body.slice(split)], media: -1 }
    }
    if (body.length === 1 && body[0].type === 'list' && body[0].children.length > 1) {
      const list = body[0]
      const split = Math.ceil(list.children.length / 2)
      return { heading, columns: [
        [{ ...list, children: list.children.slice(0, split) }],
        [{ ...list, start: list.ordered ? (list.start ?? 1) + split : list.start, children: list.children.slice(split) }],
      ], media: -1 }
    }
    const split = Math.ceil(body.length / 2)
    return { heading, columns: [body.slice(0, split), body.slice(split)], media: -1 }
  }
  const image = body.findIndex(block => block.type === 'paragraph' && block.data?.standaloneImage === true)
  if (image < 0) return { heading, columns: [body], media: -1 }
  const picture = [body[image]]
  const text = body.filter((_, i) => i !== image)
  return slide.layout === 'image-left' ? { heading, columns: [picture, text], media: 0 }
    : { heading, columns: [text, picture], media: 1 }
}
