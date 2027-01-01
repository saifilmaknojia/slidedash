import test from 'node:test'
import assert from 'node:assert/strict'
import { parseSlides } from '../src/slides.ts'
import { diagramSources, diagramSourceError, isMermaid } from '../src/diagrams.ts'
import { slideRegions } from '../src/layout.ts'
import { textBlocks } from '../src/powerpoint.ts'

test('Mermaid detection and collection preserve nested source and ignore other fences', () => {
  const source = 'flowchart LR\n  A --> B'
  const slides = parseSlides('## First\n\n```MERMAID\n' + source + '\n```\n\n> ```mermaid\n> sequenceDiagram\n>   A->>B: Hello\n> ```\n\n---\n\n```text\nmermaid\n```')
  assert.equal(isMermaid(slides[0].blocks[1]), true)
  assert.deepEqual(diagramSources(slides[0]), [source, 'sequenceDiagram\n  A->>B: Hello'])
  assert.deepEqual(diagramSources(slides[1]), [])
  assert.equal(textBlocks(slides[0]).length, 3)
})

test('diagram validation bounds work and rejects per-diagram configuration', () => {
  assert.match(diagramSourceError(''), /Add Mermaid/)
  assert.match(diagramSourceError('x'.repeat(25_001)), /25,000/)
  for (const source of ['%%{init: {"securityLevel":"loose"}}%%\nflowchart LR\n A-->B', '---\nconfig:\n theme: dark\n---\nflowchart LR\n A-->B']) {
    assert.match(diagramSourceError(source), /configuration directives/)
  }
  assert.equal(diagramSourceError('flowchart LR\n A---B'), undefined)
})

test('a Mermaid block can be placed beside text without changing export reading order', () => {
  const [slide] = parseSlides('<!-- slidedash layout=image-right spacing=comfortable -->\n\n## Process\n\nCaption\n\n```mermaid\nflowchart LR\n A-->B\n```')
  const regions = slideRegions(slide)
  assert.equal(regions.media, 1)
  assert.equal(regions.columns[1][0].type, 'code')
  assert.deepEqual(textBlocks(slide).map(block => block.text.map(run => run.text).join('')), ['Process', 'Caption', 'flowchart LR\n A-->B'])
})
