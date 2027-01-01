import type { Code, Nodes } from 'mdast'
import type { SlideData } from './slides'
import type { SlideImage } from './images'
import type { Theme } from './themes'

export interface DiagramResult { image?: SlideImage, label?: string, error?: string }
export type Diagrams = ReadonlyMap<string, DiagramResult>

export function isMermaid(node: Nodes): node is Code & { lang: string } {
  return node.type === 'code' && node.lang?.toLowerCase() === 'mermaid'
}

export function diagramSources(slide: SlideData) {
  const sources: string[] = []
  function visit(node: Nodes) {
    if (isMermaid(node)) sources.push(node.value)
    if ('children' in node) node.children.forEach(visit)
  }
  slide.blocks.forEach(visit)
  return sources
}

export function diagramSourceError(source: string) {
  if (!source.trim()) return 'Add Mermaid diagram syntax to this block.'
  if (source.length > 25_000) return 'Mermaid diagrams are limited to 25,000 characters.'
  if (/^\s*---(?:\r?\n|$)|%%\s*\{/m.test(source)) return 'Mermaid configuration directives are not supported. Use the deck theme.'
}

function pieColors(theme: Theme) {
  const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  const light = (hex: string) => rgb(hex).map(n => n / 255).map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
    .reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0)
  const contrast = (a: string, b: string) => (Math.max(light(a), light(b)) + .05) / (Math.min(light(a), light(b)) + .05)
  const label = contrast(theme.text, theme.accent) >= contrast(theme.background, theme.accent) ? theme.text : theme.background
  const target = rgb(label === theme.text ? theme.background : theme.text), accent = rgb(theme.accent)
  return { pieSectionTextColor: label, ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [
    'pie' + (i + 1), '#' + accent.map((n, j) => Math.round(n + (target[j] - n) * i / 16).toString(16).padStart(2, '0')).join(''),
  ])) }
}

/** Inspect before displaying the SVG as an inert image; never insert it as HTML. */
function svgImage(svg: string, width: number, height: number): { image: SlideImage, description: string } {
  if (!Number.isFinite(width + height) || width <= 0 || height <= 0 || width > 10_000 || height > 10_000
    || width * height > 16_000_000) throw new Error('This diagram is too large. Split it into smaller diagrams.')
  if (/<!DOCTYPE|<!ENTITY/i.test(svg)) throw new Error('Unsupported SVG content in this diagram.')
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const root = doc.documentElement
  if (doc.querySelector('parsererror') || root.localName !== 'svg' || root.namespaceURI !== 'http://www.w3.org/2000/svg') {
    throw new Error('Mermaid produced an invalid diagram.')
  }
  if (doc.querySelector('script,foreignObject,image,iframe,object,embed,animate,animateMotion,animateTransform,set')) {
    throw new Error('Embedded images, HTML and animation are not supported in Mermaid diagrams.')
  }
  const paint = (value: string) => {
    if (/\\|\/\*|@(?:import|font-face)/i.test(value)) throw new Error('External styles are not supported in Mermaid diagrams.')
    for (const match of value.matchAll(/url\s*\(([^)]*)\)/gi)) {
      if (!/^#[\w:.-]+$/.test(match[1].trim().replace(/^['"]|['"]$/g, ''))) {
        throw new Error('External resources are not supported in Mermaid diagrams.')
      }
    }
  }
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el.namespaceURI !== root.namespaceURI) throw new Error('Embedded HTML is not supported in Mermaid diagrams.')
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name)) el.removeAttributeNode(attr)
      if (attr.localName === 'href' && !attr.value.startsWith('#')) {
        if (el.localName !== 'a') throw new Error('External resources are not supported in Mermaid diagrams.')
        el.removeAttributeNode(attr)
      }
      if (['style', 'fill', 'stroke', 'filter', 'clip-path', 'mask', 'cursor', 'marker-start', 'marker-mid', 'marker-end'].includes(attr.name)) paint(attr.value)
    }
    if (el.localName === 'style') paint(el.textContent ?? '')
  }
  // No interactive links in preview or in the embedded vector picture.
  for (const link of root.querySelectorAll('a')) link.replaceWith(...link.childNodes)
  const description = Array.from(root.children).filter(el => el.localName === 'title' || el.localName === 'desc')
    .map(el => el.textContent?.trim()).filter(Boolean).join('. ')
  const scale = Math.min(3, 2560 / Math.max(width, height), Math.sqrt(4_000_000 / (width * height)))
  const svgRoot = root as unknown as SVGSVGElement
  svgRoot.style.removeProperty('max-width')
  root.setAttribute('width', String(Math.max(1, Math.round(width * scale))))
  root.setAttribute('height', String(Math.max(1, Math.round(height * scale))))
  const bytes = new TextEncoder().encode(new XMLSerializer().serializeToString(root))
  let encoded = ''
  for (let i = 0; i < bytes.length; i += 8192) encoded += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return { image: { data: 'data:image/svg+xml;base64,' + btoa(encoded), width, height }, description }
}

let nextId = 0
export async function renderDiagram(source: string, theme: Theme): Promise<DiagramResult> {
  const invalid = diagramSourceError(source)
  if (invalid) return { error: invalid }
  try {
    const { default: mermaid } = await import('mermaid')
    const result = await mermaid.render('slidedash-diagram-' + ++nextId, source, { config: {
      startOnLoad: false, securityLevel: 'stricter', imageLabels: false, linkSchemes: [],
      output: { cssVariables: false, dataAst: false },
      limits: { maxSourceLength: 25_000, maxNodes: 500, maxEdges: 500, maxDepth: 20, maxOutputLength: 1_000_000 },
      theme: 'base', fontFamily: theme.font,
      sequence: { actorFontSize: 24, messageFontSize: 24, noteFontSize: 24 },
      xyChart: { width: 900, height: 500, titleFontSize: 36, legendFontSize: 30,
        xAxis: { labelFontSize: 30, titleFontSize: 30 }, yAxis: { labelFontSize: 30, titleFontSize: 30 } },
      themeVariables: { fontFamily: theme.font, fontSize: '24px', background: theme.background,
        primaryColor: theme.background, primaryTextColor: theme.text, primaryBorderColor: theme.accent,
        secondaryColor: theme.background, secondaryTextColor: theme.text, secondaryBorderColor: theme.accent,
        tertiaryColor: theme.background, tertiaryTextColor: theme.text, tertiaryBorderColor: theme.accent,
        lineColor: theme.text, textColor: theme.text, mainBkg: theme.background,
        actorBkg: theme.background, actorTextColor: theme.text, actorBorder: theme.accent,
        signalColor: theme.text, signalTextColor: theme.text, labelBoxBkgColor: theme.background,
        labelTextColor: theme.text, noteBkgColor: theme.background, noteTextColor: theme.text, noteBorderColor: theme.accent,
        ...pieColors(theme), pieStrokeColor: theme.text,
        pieTitleTextColor: theme.text, pieLegendTextColor: theme.text,
        pieSectionTextSize: 30, pieTitleTextSize: 36, pieLegendTextSize: 28,
        xyChart: { backgroundColor: theme.background, titleColor: theme.text, xAxisLabelColor: theme.text,
          xAxisTitleColor: theme.text, xAxisTickColor: theme.text, xAxisLineColor: theme.text,
          yAxisLabelColor: theme.text, yAxisTitleColor: theme.text, yAxisTickColor: theme.text,
          yAxisLineColor: theme.text, plotColorPalette: theme.accent + ',' + theme.text },
      },
    } })
    const { image, description } = svgImage(result.svg, result.width, result.height)
    const decoded = new Image()
    decoded.src = image.data
    await decoded.decode()
    return { image, label: 'Mermaid ' + result.diagramType.replace(/-v\d+$/, '') + ' diagram: ' + (description || source) }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to render this diagram.'
    return { error: /fetch|import|chunk|network/i.test(message) ? 'Mermaid could not load. Refresh and try again.' : message.slice(0, 350) }
  }
}
