import test from 'node:test'
import assert from 'node:assert/strict'
import { parseSlides, setSlideOptions as changeSlideOptions, contentStart, selectionAfterEdit } from '../src/slides.ts'
import { layoutFor, slideRegions } from '../src/layout.ts'
import { slideFitKey } from '../src/slideFit.ts'
import { textBlocks } from '../src/powerpoint.ts'

const directive = '<!-- slidedash layout=columns spacing=compact -->'
const setSlideOptions = (...args) => changeSlideOptions(...args).source

test('layout settings affect only leading top-level directives and retain cursor offsets', () => {
  const source = '\uFEFF' + directive + '\r\n\r\n## First\r\n\r\nLeft\r\n\r\n<!-- column -->\r\n\r\nRight\r\n\r\n---\r\n\r\n## Next'
  const [first, second] = parseSlides(source)
  assert.equal(first.layout, 'columns')
  assert.equal(first.spacing, 'compact')
  assert.equal(contentStart(first), source.indexOf('## First'))
  assert.equal(source.slice(first.settingsRange.start, first.settingsRange.end), directive)
  assert.deepEqual(slideRegions(first).columns.map(nodes => nodes[0].children[0].value), ['Left', 'Right'])
  assert.equal(second.layout, undefined)
  const inert = parseSlides('```html\n' + directive + '\n```\n\n---\n\n> ' + directive + '\n\n---\n\n<!-- slidedash layout=evil spacing=compact -->')
  assert.ok(inert.every(slide => !slide.layout))
  assert.equal(inert[2].blocks[0].type, 'html')
})

test('controls replace a single directive without changing slide text or neighboring slides', () => {
  let source = '# First\n\n---\n\n## Second\n\nText'
  const originalFirst = source.slice(0, parseSlides(source)[1].start)
  source = setSlideOptions(source, parseSlides(source)[1], 'columns', 'compact')
  assert.ok(source.startsWith(originalFirst))
  assert.equal(parseSlides(source).length, 2)
  source = setSlideOptions(source, parseSlides(source)[1], 'image-right', 'comfortable')
  assert.equal(source.match(/<!-- slidedash/g).length, 1)
  assert.equal(parseSlides(source)[1].layout, 'image-right')
  source = setSlideOptions(source, parseSlides(source)[1], 'auto', 'comfortable')
  assert.ok(!source.includes('<!-- slidedash'))
  assert.equal(parseSlides(source)[1].blocks[1].children[0].value, 'Text')
  const [section] = parseSlides('# Section\n\n<!-- column -->')
  assert.equal(layoutFor(section, 1, false).kind, 'section')
})

test('columns keep the heading full width and preserve ordered list continuation and all text', () => {
  const [slide] = parseSlides(directive + '\n\n## Routes\n\n4. Four\n5. Five\n6. Six\n7. Seven\n8. Eight')
  const { heading, columns } = slideRegions(slide)
  assert.equal(heading[0].type, 'heading')
  assert.deepEqual(columns.map(column => [column[0].start, column[0].children.length]), [[4, 3], [7, 2]])
  const blocks = textBlocks(slide)
  assert.deepEqual(blocks.slice(1).map(block => block.bullet.numberStartAt), [4, 5, 6, 7, 8])
  assert.equal(blocks.length, 6)
})

test('image layout moves only the first image and shares its export reading order', () => {
  const [slide] = parseSlides('<!-- slidedash layout=image-left spacing=comfortable -->\n\n## Photo\n\nCaption\n\n![First](first.png)\n\n![Second](second.png)')
  const { columns, media } = slideRegions(slide)
  assert.equal(media, 0)
  assert.equal(columns[0][0].children[0].url, 'first.png')
  assert.equal(columns[1].length, 2)
  assert.deepEqual(textBlocks(slide).map(block => block.text.map(run => run.text).join('')), ['Photo', 'First', 'Caption', 'Second'])
  const [missing] = parseSlides('<!-- slidedash layout=image-right spacing=comfortable -->\n\n## No photo\n\nAll text remains')
  assert.equal(slideRegions(missing).columns.length, 1)
  assert.equal(slideRegions(missing).media, -1)
})

test('compact increases usable space without reducing base body font and invalidates fit cache', () => {
  const [comfortable] = parseSlides('## Title\n\nText')
  const compact = { ...comfortable, spacing: 'compact' }
  const normal = layoutFor(comfortable, 0, false), dense = layoutFor(compact, 0, false)
  assert.ok(dense.height > normal.height && dense.width > normal.width)
  assert.equal(dense.bodySize, normal.bodySize)
  assert.ok(dense.rowGap < normal.rowGap && dense.lineHeight < normal.lineHeight)
  assert.notEqual(slideFitKey(comfortable, 0, 'Arial', false), slideFitKey(compact, 0, 'Arial', false))
})

test('side image selection distinguishes authored inline images from standalone images', () => {
  const [slide] = parseSlides('<!-- slidedash layout=image-left spacing=comfortable -->\n\n## Photos\n\nSee ![Icon](icon.png) here\n\n![Photo](photo.png)')
  const regions = slideRegions(slide)
  assert.equal(regions.columns[0][0].children[0].url, 'photo.png')
  assert.ok(regions.columns[1].some(block => block.type === 'paragraph' && block.children[0]?.url === 'icon.png'))
})

test('settings round trip at slide boundaries with leading markers and every line ending', () => {
  for (const eol of ['\n', '\r\n', '\r']) {
    const source = '\uFEFF# First' + eol + eol + '---' + eol + eol + '<!-- column -->' + eol + eol + '## Second' + eol + eol + 'Body'
    let changed = setSlideOptions(source, parseSlides(source)[1], 'columns', 'compact')
    assert.equal(parseSlides(changed)[1].layout, 'columns')
    assert.equal(parseSlides(changed)[0].layout, undefined)
    changed = setSlideOptions(changed, parseSlides(changed)[1], 'image-right', 'comfortable')
    changed = setSlideOptions(changed, parseSlides(changed)[1], 'auto', 'comfortable')
    assert.equal(changed, source)
  }
})

test('reset does not activate a second settings comment that was literal content', () => {
  const second = '<!-- slidedash layout=image-right spacing=compact -->'
  const source = directive + '\n\n' + second + '\n\n## Text'
  const reset = setSlideOptions(source, parseSlides(source)[0], 'auto', 'comfortable')
  const [slide] = parseSlides(reset)
  assert.equal(slide.layout, 'auto')
  assert.equal(slide.spacing, 'comfortable')
  assert.ok(slide.blocks.some(block => block.type === 'html' && block.value === second))
})

test('standalone images use their authored lines, including consecutive references and soft breaks', () => {
  for (const eol of ['\n', '\r\n', '\r']) {
    const source = ['<!-- slidedash layout=image-right spacing=comfortable -->', '', '## Images', '', '![One][one]', '![Two][two]', '', '[one]: one.png', '[two]: two.png'].join(eol)
    const [slide] = parseSlides(source)
    const regions = slideRegions(slide)
    assert.equal(regions.columns[1][0].children[0].url, 'one.png')
    assert.ok(regions.columns[0].some(block => block.children[0]?.url === 'two.png'))
  }
  const [inline] = parseSlides('<!-- slidedash layout=image-left spacing=comfortable -->\n\n![One](one.png) ![Two](two.png)')
  assert.equal(slideRegions(inline).media, -1)
  const [ownLine] = parseSlides('<!-- slidedash layout=image-left spacing=comfortable -->\n\nText before\n![Photo](photo.png)\nText after')
  assert.equal(slideRegions(ownLine).columns[0][0].children[0].url, 'photo.png')
})

test('a column marker before the leading heading does not move that heading into a column', () => {
  const [slide] = parseSlides(directive + '\n\n<!-- column -->\n\n## Heading\n\nBody')
  const regions = slideRegions(slide)
  assert.equal(regions.heading[0].children[0].value, 'Heading')
  assert.equal(regions.columns[0].length, 0)
  assert.equal(regions.columns[1][0].children[0].value, 'Body')
})

test('all rows of an authored heading remain together and in order in custom layouts', () => {
  const [slide] = parseSlides('<!-- slidedash layout=image-left spacing=comfortable -->\n\n## Before ![Icon](icon.png) after\n\nBody\n\n![Photo](photo.png)')
  const regions = slideRegions(slide)
  assert.deepEqual(regions.heading.map(block => block.type), ['heading', 'paragraph', 'heading'])
  assert.deepEqual(textBlocks(slide).map(block => block.text.map(run => run.text).join('')), ['Before', 'Icon', 'after', 'Photo', 'Body'])
})

test('decoded newlines do not change the authored line used to select a side image', () => {
  for (const eol of ['\n', '\r\n', '\r']) {
    for (const entity of ['&#10;', '&#13;', '&NewLine;']) {
      for (const inline of ['![Icon](icon.png)' + entity + 'caption', entity + 'caption![Icon](icon.png)']) {
        const source = '\uFEFF' + ['<!-- slidedash layout=image-left spacing=compact -->', '', '## Photos', '', inline, '', '![Photo](photo.png)'].join(eol)
        const [slide] = parseSlides(source)
        assert.equal(slideRegions(slide).columns[0][0].children[0].url, 'photo.png')
      }
    }
  }
})

test('reset keeps quoted slide content separate from a preceding link definition', () => {
  for (const eol of ['\n', '\r\n', '\r']) {
    for (const title of ['"Camera notes"', "'Camera notes'", '(Camera notes)']) {
      const source = ['[photo]: https://example.com/photo', directive, title].join(eol)
      const [slide] = parseSlides(source)
      assert.equal(slide.blocks[0].children[0].value, title)
      const reset = setSlideOptions(source, slide, 'auto', 'comfortable')
      const [recovered] = parseSlides(reset)
      assert.ok(recovered, 'reset must not remove the only visible slide')
      assert.equal(recovered.blocks[0].children[0].value, title)
      assert.equal(parseSlides(reset).length, 1)
      const updated = setSlideOptions(reset, recovered, 'columns', 'compact')
      assert.equal(setSlideOptions(updated, parseSlides(updated)[0], 'auto', 'comfortable'), reset)
    }
  }
})

test('editor selections follow inserted, replaced and removed settings lines', () => {
  const source = '## First\n\nAlpha\n\n---\n\n## Second\n\nOmega'
  const changed = changeSlideOptions(source, parseSlides(source)[0], 'columns', 'compact')
  const start = source.indexOf('Alpha'), next = changed.source.indexOf('Alpha')
  assert.deepEqual(selectionAfterEdit(changed.edit, start + 2, start + 2), { selectionStart: next + 2, selectionEnd: next + 2 })
  assert.deepEqual(selectionAfterEdit(changed.edit, start, start + 5), { selectionStart: next, selectionEnd: next + 5 })
  assert.deepEqual(selectionAfterEdit(changed.edit, 0, 0), { selectionStart: changed.source.indexOf('## First'), selectionEnd: changed.source.indexOf('## First') })
  const reset = changeSlideOptions(changed.source, parseSlides(changed.source)[0], 'auto', 'comfortable')
  assert.equal(reset.source, source)
  assert.deepEqual(selectionAfterEdit(reset.edit, next, next + 5), { selectionStart: start, selectionEnd: start + 5 })
  assert.equal(changeSlideOptions(source, parseSlides(source)[0], 'auto', 'comfortable').edit, null)
  const marker = '<!-- column -->\n\n## First\n\nBody'
  const inserted = changeSlideOptions(marker, parseSlides(marker)[0], 'columns', 'compact')
  assert.deepEqual(selectionAfterEdit(inserted.edit, 0, 0), {
    selectionStart: inserted.source.indexOf('<!-- column -->'), selectionEnd: inserted.source.indexOf('<!-- column -->'),
  })
})
