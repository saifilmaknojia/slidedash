import test from 'node:test'
import assert from 'node:assert/strict'
import { parseSlides, setSlideOptions } from '../src/slides.ts'
import { featuredBlocks, layoutFor, slideRegions } from '../src/layout.ts'
import { textBlocks } from '../src/powerpoint.ts'
import { slideFitKey } from '../src/slideFit.ts'

test('Quote emphasizes a text paragraph inside nested blockquotes without moving content', () => {
  const [slide] = parseSlides('<!-- slidedash layout=quote spacing=comfortable -->\n\n## A reminder\n\n> > Take **only** memories.\n>\n> Keep this second paragraph.\n\n— Trail team')
  const featured = featuredBlocks(slide)
  assert.equal(featured.length, 1)
  assert.equal(featured[0].type, 'paragraph')
  assert.equal(featured[0].children[0].value, 'Take ')
  assert.equal(slideRegions(slide).columns[0], slide.blocks)
  assert.deepEqual(textBlocks(slide).map(block => block.text.map(run => run.text).join('')), ['A reminder', 'Take only memories.', 'Keep this second paragraph.', '— Trail team'])
})

test('Big number preserves the authored heading group and skips non-text image rows', () => {
  const [slide] = parseSlides('<!-- slidedash layout=number spacing=comfortable -->\n\n# 42 ![Photo](photo.png) percent\n\nA caption')
  assert.equal(featuredBlocks(slide).length, 2)
  assert.ok(featuredBlocks(slide).every(node => node.type === 'heading'))
  assert.equal(textBlocks(slide).length, 4)
  for (const layout of ['quote', 'number']) {
    const [empty] = parseSlides(`<!-- slidedash layout=${layout} spacing=comfortable -->\n\n![Photo](photo.png)\n\n| A |\n| --- |\n| Value |`)
    assert.deepEqual(featuredBlocks(empty), [])
    assert.equal(slideRegions(empty).columns[0], empty.blocks)
    const [imageFirst] = parseSlides(`<!-- slidedash layout=${layout} spacing=comfortable -->\n\n![Photo](photo.png)\n\n42%\n\nCaption`)
    assert.equal(featuredBlocks(imageFirst)[0], imageFirst.blocks[1])
  }
})

test('new layout directives round trip through controls, line endings and reset', () => {
  for (const eol of ['\n', '\r\n', '\r']) {
    const original = ['# First', '', '---', '', '42%', '', 'Caption'].join(eol)
    let source = original
    for (const layout of ['quote', 'number']) {
      source = setSlideOptions(source, parseSlides(source)[1], layout, 'compact').source
      assert.equal(parseSlides(source)[1].layout, layout)
      assert.equal(parseSlides(source)[1].spacing, 'compact')
      assert.equal(source.match(/<!-- slidedash/g).length, 1)
    }
    source = setSlideOptions(source, parseSlides(source)[1], 'auto', 'comfortable').source
    assert.equal(source, original)
  }
  for (const prefix of ['```md\n', '> ']) {
    const source = prefix + '<!-- slidedash layout=quote spacing=compact -->' + (prefix.startsWith('```') ? '\n```' : '')
    assert.equal(parseSlides(source)[0].layout, undefined)
  }
})

test('featured layouts center without title artwork, shrink with fit, and invalidate the fit cache', () => {
  const [original] = parseSlides('# 42%\n\nCaption')
  for (const layout of ['quote', 'number']) {
    const slide = { ...original, layout }
    const normal = layoutFor(slide, 0, true), compact = layoutFor({ ...slide, spacing: 'compact' }, 0, true)
    assert.equal(normal.kind, 'content')
    assert.equal(normal.illustrated, false)
    assert.equal(normal.vertical, 'center')
    assert.equal(normal.align, 'center')
    assert.ok(compact.featureSize < normal.featureSize)
    assert.notEqual(slideFitKey(slide, 0, 'Arial', false), slideFitKey(original, 0, 'Arial', false))
  }
})

test('all fragments of a selected heading or paragraph share emphasis at any source position', () => {
  for (const layout of ['quote', 'number']) for (const prefix of ['', '> ']) for (const marker of ['# ', '']) {
    const [slide] = parseSlides(`<!-- slidedash layout=${layout} spacing=comfortable -->\n\n![Intro](intro.png)\n\n${prefix}${marker}42 ![Icon](icon.png) percent\n\n${prefix}## Separate heading`)
    const featured = featuredBlocks(slide)
    assert.equal(featured.length, 2, `${layout}, prefix=${prefix}, marker=${marker}`)
    assert.deepEqual(featured.map(node => node.children[0].value), ['42', 'percent'])
    assert.notEqual(featured[0].position.start.offset, slide.blocks[0].position.start.offset)
    assert.equal(textBlocks(slide).length, 5)
  }
})

test('fit keys track featured grouping but ignore unrelated source offset changes', () => {
  for (const layout of ['quote', 'number']) for (const prefix of ['', '> ']) {
    const separate = `<!-- slidedash layout=${layout} spacing=comfortable -->\n\n${prefix}42\n\n${prefix}![Icon](icon.png)\n\n${prefix}percent`
    const joined = separate.replaceAll(`\n\n${prefix}`, `\n${prefix}`)
    const [before] = parseSlides(separate), [after] = parseSlides(joined)
    assert.equal(featuredBlocks(before).length, 1)
    assert.equal(featuredBlocks(after).length, 2)
    assert.notEqual(slideFitKey(before, 0, 'Arial', false), slideFitKey(after, 0, 'Arial', false))
    const earlier = parseSlides('Earlier\n\n---\n\n' + joined)[1]
    const shifted = parseSlides('Earlier slide has more text\n\n---\n\n' + joined)[1]
    assert.equal(slideFitKey(earlier, 1, 'Arial', false), slideFitKey(shifted, 1, 'Arial', false))
  }
})
