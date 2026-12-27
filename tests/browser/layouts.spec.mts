import { test, expect, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { readFile } from 'node:fs/promises'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Markdown' })
const preview = (page: Page) => page.getByRole('group', { name: /Preview, use/ }).locator('.slide')
async function exported(page: Page) {
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  return JSZip.loadAsync(await readFile((await (await download).path())!))
}
function geometry(xml: string) {
  const off = xml.match(/<a:off x="(-?\d+)" y="(-?\d+)"/)
  const ext = xml.match(/<a:ext cx="(\d+)" cy="(\d+)"/)
  if (!off || !ext) throw new Error('Missing geometry')
  return { x: Number(off[1]), y: Number(off[2]), w: Number(ext[1]), h: Number(ext[2]) }
}

test('layout controls persist per slide and ordered columns continue their numbering', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('## Compare\n\n4. Four\n5. Five\n6. Six\n7. Seven\n8. Eight\n\n---\n\n## Later\n\nUnchanged')
  await page.getByRole('button', { name: 'Slide 1', exact: true }).click()
  await page.getByLabel('Layout', { exact: true }).selectOption('columns')
  await page.getByLabel('Spacing', { exact: true }).selectOption('compact')
  await expect(preview(page).locator('.slide-column')).toHaveCount(2)
  await expect(preview(page).locator('.slide-column').nth(0).locator('li')).toHaveCount(3)
  await expect(preview(page).locator('.slide-column').nth(1).locator('ol')).toHaveAttribute('start', '7')
  await expect(preview(page).locator(':scope > h2')).toHaveText('Compare')
  await expect(preview(page)).not.toContainText('<!--')
  await page.getByLabel('Layout', { exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('button', { name: 'Slide 1', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Layout', { exact: true }).selectOption('columns')
  await page.reload()
  await expect(page.getByLabel('Layout', { exact: true })).toHaveValue('columns')
  await expect(page.getByLabel('Spacing', { exact: true })).toHaveValue('compact')
  await page.getByRole('button', { name: 'Slide 2', exact: true }).click()
  await expect(page.getByLabel('Layout', { exact: true })).toHaveValue('auto')
  await expect(page.getByLabel('Spacing', { exact: true })).toHaveValue('comfortable')
  const zip = await exported(page)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  for (const value of ['Four', 'Five', 'Six', 'Seven', 'Eight']) expect(xml).toContain(value)
  expect(xml).toContain('startAt="7"')
  expect(xml).not.toContain('slidedash layout')
})

test('explicit columns keep tables and code editable with compact export padding', async ({ page }) => {
  await page.goto('/')
  const source = '<!-- slidedash layout=columns spacing=compact -->\n\n## Results\n\n```js\nconst total = 42;\n```\n\n<!-- column -->\n\n| Metric | Value |\n| --- | ---: |\n| **Total** | [42](https://example.com) |'
  await editor(page).fill(source)
  await expect(preview(page).locator('.slide-column').nth(0).locator('pre')).toContainText('const total')
  await expect(preview(page).locator('.slide-column').nth(1).locator('table')).toBeVisible()
  await expect(page.locator('.overflow-warning')).toBeEmpty()
  const zip = await exported(page)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const code = [...xml.matchAll(/<p:sp>[^]*?<\/p:sp>/g)].find(match => match[0].includes('name="Code"'))![0]
  const table = xml.match(/<p:graphicFrame>[^]*?<\/p:graphicFrame>/)![0]
  expect(geometry(table).x).toBeGreaterThan(geometry(code).x + geometry(code).w)
  expect(code).toContain('lIns="170688"')
  expect(code).toContain('tIns="121920"')
  expect(table).toContain('<a:tbl>')
  expect([...xml.matchAll(/<a:t>(.*?)<\/a:t>/g)].map(match => match[1]).join('')).toContain('const total')
  expect(await zip.file('ppt/slides/_rels/slide1.xml.rels')!.async('string')).toContain('https://example.com/')
})

for (const side of ['left', 'right']) {
  test(`image ${side} preserves aspect ratios, all content and editable export geometry`, async ({ page }) => {
    await page.goto('/')
    await editor(page).fill('# Photo\n\nCaption stays editable\n\n![Portrait](portrait.png)\n\n![Extra](extra.png)')
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 80; canvas.height = 160
      return canvas.toDataURL().split(',')[1]
    })
    await page.locator('input[type=file][multiple]').setInputFiles([
      { name: 'portrait.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') },
      { name: 'extra.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') },
    ])
    await page.getByLabel('Layout', { exact: true }).selectOption('image-' + side)
    await expect(preview(page).locator('.media').getByRole('img', { name: 'Portrait' })).toBeVisible()
    await expect(preview(page).getByRole('img', { name: 'Extra' })).toBeVisible()
    await expect(preview(page).locator(':scope > h1')).toHaveText('Photo')
    await expect(page.locator('.overflow-warning')).toBeEmpty()
    const zip = await exported(page)
    const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
    const pics = [...xml.matchAll(/<p:pic>[^]*?<\/p:pic>/g)].map(match => match[0])
    expect(pics).toHaveLength(2)
    const picture = geometry(pics.find(pic => pic.includes('descr="Portrait"'))!)
    expect(picture.w / picture.h).toBeCloseTo(.5, 4)
    const caption = geometry([...xml.matchAll(/<p:sp>[^]*?<\/p:sp>/g)].find(match => match[0].includes('Caption stays editable'))![0])
    if (side === 'left') expect(picture.x + picture.w).toBeLessThan(caption.x)
    else expect(picture.x).toBeGreaterThan(caption.x)
    expect(xml).toContain('Caption stays editable')
  })
}

test('compact fits more content while genuine overflow still warns and exports every row', async ({ page }) => {
  await page.goto('/')
  const rows = Array.from({ length: 8 }, (_, i) => '- Item ' + i + ': A short sentence about our route and the items we need to pack.').join('\n')
  await editor(page).fill('## Lots of detail\n\n' + rows)
  await expect(page.getByRole('button', { name: 'Slide 1, content overflow', exact: true })).toBeVisible()
  await page.getByLabel('Spacing', { exact: true }).selectOption('compact')
  await expect(page.getByRole('button', { name: 'Slide 1', exact: true })).toBeVisible()
  await expect(page.locator('.overflow-warning')).toBeEmpty()
  await editor(page).fill('<!-- slidedash layout=columns spacing=compact -->\n\n## Too much\n\n' + Array.from({ length: 30 }, (_, i) => '- Long row ' + i + ': ' + 'Preserve all authored text. '.repeat(3)).join('\n'))
  await expect(page.getByRole('button', { name: 'Slide 1, content overflow', exact: true })).toBeVisible()
  let warning = ''
  page.once('dialog', async dialog => { warning = dialog.message(); await dialog.accept() })
  const zip = await exported(page)
  expect(warning).toContain('slides 1')
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  for (let i = 0; i < 30; i++) expect(xml).toContain('Long row ' + i + ':')
  expect(zip.file(/^ppt\/slides\/slide\d+\.xml$/)).toHaveLength(1)
})

test('layout controls work on mobile and image layouts retain text until an image is added', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await editor(page).fill('## No photo yet\n\nKeep this text')
  await page.getByLabel('Layout', { exact: true }).selectOption('image-right')
  await expect(page.getByText('Add an image to place beside the text.')).toBeVisible()
  await expect(preview(page)).toContainText('Keep this text')
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Fullscreen slide preview' })).toContainText('Keep this text')
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('Layout', { exact: true })).toBeVisible()
})

test('an oversized heading warns without collapsing an image to zero in export', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('<!-- slidedash layout=image-right spacing=comfortable -->\n\n## ' + 'An oversized heading '.repeat(45) + '\n\nCaption\n\n![Photo](sample-landscape.png)')
  await expect(page.locator('.overflow-warning')).not.toBeEmpty()
  page.once('dialog', dialog => dialog.accept())
  const zip = await exported(page)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const picture = geometry(xml.match(/<p:pic>[^]*?<\/p:pic>/)![0])
  expect(picture.w).toBeGreaterThan(0)
  expect(picture.h).toBeGreaterThan(0)
  expect(picture.w / picture.h).toBeCloseTo(960 / 540, 3)
  expect(xml).toContain('Caption')
})

test('image layout selects the standalone photo instead of an earlier inline icon', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('<!-- slidedash layout=image-left spacing=comfortable -->\n\n## Photos\n\nSee ![Icon](icon.png) here\n\n![Photo](photo.png)')
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await page.locator('input[type=file][multiple]').setInputFiles([
    { name: 'icon.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') },
    { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') },
  ])
  await expect(preview(page).locator('.media').getByRole('img', { name: 'Photo', exact: true })).toBeVisible()
  await expect(preview(page).locator('.slide-column:not(.media)').getByRole('img', { name: 'Icon', exact: true })).toBeVisible()
  const zip = await exported(page)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const pics = [...xml.matchAll(/<p:pic>[^]*?<\/p:pic>/g)].map(match => match[0])
  expect(pics[0]).toContain('descr="Photo"')
  expect(pics[1]).toContain('descr="Icon"')
})

test('quote paragraphs retain proportional column widths across thumbnails and preview', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('<!-- slidedash layout=columns spacing=comfortable -->\n\n## Quotes\n\n> First quote\n\n<!-- column -->\n\n> Second quote')
  await expect(preview(page)).toContainText('First quote')
  await expect(preview(page).locator('blockquote')).toHaveCount(0)
  const ratio = (slide: import('@playwright/test').Locator) => slide.evaluate(el => {
    const quote = el.querySelector('.slide-column p')!
    return quote.getBoundingClientRect().width / el.getBoundingClientRect().width
  })
  expect(await ratio(preview(page))).toBeCloseTo(.41, 3)
  expect(await ratio(page.getByRole('button', { name: 'Slide 1', exact: true }).locator('.slide'))).toBeCloseTo(.41, 3)
  const zip = await exported(page)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  expect(xml).toContain('First quote')
  expect(xml).toContain('Second quote')
})

test('missing side-image text uses its natural paragraph box in preview and export', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('<!-- slidedash layout=image-left spacing=comfortable -->\n\n## Missing photo\n\nCaption\n\n![Attach this image](missing.png)')
  const fallback = preview(page).locator('.media p')
  const box = await fallback.evaluate(el => ({ height: el.getBoundingClientRect().height, line: parseFloat(getComputedStyle(el).lineHeight), display: getComputedStyle(el).display }))
  expect(box.display).toBe('block')
  expect(box.height).toBeLessThan(box.line * 2)
  const zip = await exported(page)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const shape = [...xml.matchAll(/<p:sp>[^]*?<\/p:sp>/g)].find(match => match[0].includes('Attach this image'))![0]
  expect(geometry(shape).h).toBeLessThan(1_000_000)
})

test('consecutive image-only lines can supply the side image', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('<!-- slidedash layout=image-right spacing=compact -->\n\n## Images\n\n![First](first.png)\n![Second](second.png)')
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await page.locator('input[type=file][multiple]').setInputFiles(['first.png', 'second.png'].map(name => ({ name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })))
  await expect(preview(page).locator('.media').getByRole('img', { name: 'First', exact: true })).toBeVisible()
  await expect(preview(page).locator('.slide-column:not(.media)').getByRole('img', { name: 'Second', exact: true })).toBeVisible()
  await expect(page.getByText('Add an image to place beside the text.')).toHaveCount(0)
  const zip = await exported(page)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  expect(xml).toContain('descr="First"')
  expect(xml).toContain('descr="Second"')
})

test('a leading column marker keeps the heading across the top', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('<!-- column -->\n\n## Full width\n\nBody')
  await page.getByLabel('Layout', { exact: true }).selectOption('columns')
  await expect(preview(page).locator(':scope > h2')).toHaveText('Full width')
  await expect(preview(page).locator('.slide-column h2')).toHaveCount(0)
  const zip = await exported(page)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const heading = [...xml.matchAll(/<p:sp>[^]*?<\/p:sp>/g)].find(match => match[0].includes('Full width'))![0]
  expect(geometry(heading).w / 12_192_000).toBeCloseTo(.86, 3)
})

test('an image within the leading heading stays between its heading fragments', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('<!-- slidedash layout=image-right spacing=compact -->\n\n## Before ![Icon](icon.png) after\n\nBody\n\n![Photo](photo.png)')
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 80; c.height = 160; return c.toDataURL().split(',')[1] })
  await page.locator('input[type=file][multiple]').setInputFiles(['icon.png', 'photo.png'].map(name => ({ name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })))
  await expect(preview(page).locator(':scope > p').getByRole('img', { name: 'Icon', exact: true })).toBeVisible()
  await expect(preview(page).locator('.media').getByRole('img', { name: 'Photo', exact: true })).toBeVisible()
  await expect(preview(page).locator(':scope > h2')).toHaveText(['Before', 'after'])
  await expect(page.locator('.overflow-warning')).toBeEmpty()
  const zip = await exported(page)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  expect(xml.indexOf('<a:t>Before</a:t>')).toBeLessThan(xml.indexOf('descr="Icon"'))
  expect(xml.indexOf('descr="Icon"')).toBeLessThan(xml.indexOf('<a:t>after</a:t>'))
})

test('an encoded newline next to an inline icon does not select it as the side photo', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('<!-- slidedash layout=image-left spacing=compact -->\n\n## Photos\n\n![Icon](icon.png)&#10;caption\n\n![Photo](photo.png)')
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await page.locator('input[type=file][multiple]').setInputFiles(['icon.png', 'photo.png'].map(name => ({ name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })))
  await expect(preview(page).locator('.media').getByRole('img', { name: 'Photo', exact: true })).toBeVisible()
  await expect(preview(page).locator('.slide-column:not(.media)').getByRole('img', { name: 'Icon', exact: true })).toBeVisible()
  const zip = await exported(page)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const pics = [...xml.matchAll(/<p:pic>[^]*?<\/p:pic>/g)].map(match => match[0])
  expect(pics[0]).toContain('descr="Photo"')
  expect(pics[1]).toContain('descr="Icon"')
  expect(xml).toContain('caption')
})

test('resetting layout settings preserves quoted content after a reference definition', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('[photo]: https://example.com/photo\n<!-- slidedash layout=columns spacing=compact -->\n"Camera notes"')
  await expect(preview(page)).toContainText('Camera notes')
  await page.getByLabel('Layout', { exact: true }).selectOption('auto')
  await page.getByLabel('Spacing', { exact: true }).selectOption('comfortable')
  await expect(page.getByRole('button', { name: 'Slide 1', exact: true })).toBeVisible()
  await expect(preview(page)).toContainText('Camera notes')
  await page.reload()
  await expect(preview(page)).toContainText('Camera notes')
  const zip = await exported(page)
  expect(zip.file(/^ppt\/slides\/slide\d+\.xml$/)).toHaveLength(1)
  expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).toContain('Camera notes')
})

for (const selectedRange of [false, true]) {
  test(`layout controls preserve the editor selection without stealing focus, range: ${selectedRange}`, async ({ page }) => {
    await page.goto('/')
    const source = '## First\n\nAlpha target\n\n---\n\n## Last\n\nOmega untouched'
    await editor(page).fill(source)
    await editor(page).focus()
    await editor(page).press('Control+Home')
    await editor(page).press('ArrowDown')
    await editor(page).press('ArrowDown')
    for (let i = 0; i < (selectedRange ? 5 : 2); i++) await editor(page).press('ArrowRight')
    if (selectedRange) for (let i = 0; i < 5; i++) await editor(page).press('Shift+ArrowLeft')
    await expect(page.getByRole('button', { name: 'Slide 1', exact: true })).toHaveAttribute('aria-pressed', 'true')
    for (const [label, option] of [['Layout', 'columns'], ['Spacing', 'compact'], ['Layout', 'auto'], ['Spacing', 'comfortable'], ['Spacing', 'comfortable']]) {
      const control = page.getByLabel(label, { exact: true })
      await control.focus()
      await control.selectOption(option)
      await expect(control).toBeFocused()
      const selection = await editor(page).evaluate(el => {
        const field = el as HTMLTextAreaElement
        return { start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection, text: field.value }
      })
      const start = selection.text.indexOf('Alpha')
      expect(selection.start).toBe(selectedRange ? start : start + 2)
      expect(selection.end).toBe(selectedRange ? start + 5 : start + 2)
      if (selectedRange) expect(selection.direction).toBe('backward')
    }
    await expect(editor(page)).toHaveValue(source)
    await editor(page).focus()
    await editor(page).pressSequentially('Z')
    await expect(editor(page)).toHaveValue(source.replace('Alpha', selectedRange ? 'Z' : 'AlZpha'))
  })
}
