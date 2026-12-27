import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { parseSlides } from '../src/slides.ts'
import { presentation, pptxFile, textBlocks } from '../src/powerpoint.ts'
import { slideTransition, transitions } from '../src/transitions.ts'

test('old and unrecognized transition settings safely default to None', () => {
  for (const value of [undefined, null, '', 'unknown', 'FADE', '__proto__', {}, 1]) {
    assert.equal(slideTransition(value), 'none')
  }
  for (const value of transitions) assert.equal(slideTransition(value), value)
})

test('deck transitions export as standard click-advanced native effects without changing content', async () => {
  const slides = parseSlides('## First\n\n[Read](https://example.com)\n\n---\n\n## Last\n\n- **Editable** item')
  const pages = slides.map(slide => ({ kind: 'content', boxes: textBlocks(slide).map((_, i) => ({
    x: 1, y: i + 1, w: 10, h: 1, fontSize: 20, lineSpacing: 24,
    fontFace: 'Arial', heading: false, code: false,
  })) }))
  const original = presentation(slides, pages, '')
  const baseline = await JSZip.loadAsync(await (await pptxFile(original)).arrayBuffer())
  for (const effect of transitions) {
    const zip = await JSZip.loadAsync(await (await pptxFile(original, effect)).arrayBuffer())
    const files = zip.file(/^ppt\/slides\/slide\d+\.xml$/)
    assert.equal(files.length, 2)
    for (const file of files) {
      const xml = await file.async('string')
      const expected = await baseline.file(file.name).async('string')
      if (effect === 'none') {
        assert.equal(xml, expected)
        assert.doesNotMatch(xml, /<p:transition/)
      } else {
        assert.equal(xml.match(/<p:transition\b/g)?.length, 1)
        assert.match(xml, new RegExp(`<p:transition spd="fast" advClick="1"><p:${effect}${effect === 'fade' ? '' : ' dir="l"'}/></p:transition>`))
        assert.match(xml, /<\/p:clrMapOvr><p:transition[^]*<\/p:transition><\/p:sld>$/)
        assert.doesNotMatch(xml, /advTm=|<p:timing|<p:sndAc/)
        assert.equal(xml.replace(/<p:transition\b[^]*?<\/p:transition>/, ''), expected)
      }
    }
    const rels = 'ppt/slides/_rels/slide1.xml.rels'
    assert.equal(await zip.file(rels).async('string'), await baseline.file(rels).async('string'))
  }
})
