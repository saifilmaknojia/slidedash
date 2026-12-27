import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Markdown' })
const preview = (page: Page) => page.getByRole('group', { name: /Preview, use/ }).locator('.slide')
async function exported(page: Page) {
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  return JSZip.loadAsync(await readFile((await (await download).path())!))
}

for (const layout of ['quote', 'number']) {
  test(`${layout} preserves formatted content and measured editable export styling`, async ({ page }) => {
    await page.goto('/')
    const source = layout === 'quote' ? '## A reminder\n\n> Take **only** [memories](https://example.com).\n\n— Trail team'
      : '# 42%\n\n**Reduction** in [travel](https://example.com).\n\nKeep this caption too.'
    await editor(page).fill(source)
    await page.getByLabel('Layout', { exact: true }).selectOption(layout)
    await expect(preview(page).locator('.featured')).toHaveCount(1)
    await expect(preview(page).locator('.slide-columns')).toHaveCount(0)
    await expect(preview(page)).toHaveCSS('text-align', 'center')
    const label = layout === 'quote' ? 'Take only memories.' : '42%'
    await expect(preview(page).locator('.featured')).toHaveText(label)
    await expect(preview(page).getByRole('link')).toHaveAttribute('href', 'https://example.com/')
    if (layout === 'quote') {
      await expect(preview(page).locator('.featured')).toHaveCSS('font-style', 'italic')
      await expect(preview(page).getByRole('heading')).not.toHaveClass(/featured/)
    }
    await page.getByRole('button', { name: 'Theme', exact: true }).click()
    await page.getByRole('button', { name: 'Midnight', exact: true }).click()
    await page.getByRole('button', { name: 'Theme', exact: true }).click()
    const style = await preview(page).evaluate(el => {
      const hero = el.querySelector('.featured')!, style = getComputedStyle(hero)
      return { size: parseFloat(style.fontSize) / el.getBoundingClientRect().width * 1280 * .75 * 100,
        color: style.color.match(/\d+/g)!.map(n => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase() }
    })
    const zip = await exported(page)
    const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
    const shape = xml.match(/<p:sp>[^]*?<\/p:sp>/g)!.find(shape => layout === 'quote' ? shape.includes('memories') : shape.includes('42%'))!
    expect(shape).toContain('algn="ctr"')
    expect(shape).toContain(`sz="${Math.round(style.size)}"`)
    expect(shape).toContain(`<a:srgbClr val="${style.color}"`)
    expect(shape).toContain(layout === 'quote' ? ' i="1"' : ' b="1"')
    expect(xml).toContain(layout === 'quote' ? 'Trail team' : 'Keep this caption too.')
    expect(await zip.file('ppt/slides/_rels/slide1.xml.rels')!.async('string')).toContain('https://example.com/')
    await page.reload()
    await expect(page.getByLabel('Layout', { exact: true })).toHaveValue(layout)
    await expect(preview(page).locator('.featured')).toHaveText(label)
    await page.getByLabel('Layout', { exact: true }).selectOption('auto')
    await expect(editor(page)).toHaveValue(source)
  })

  test(`${layout} warns on overlong featured text and retains every block in export`, async ({ page }) => {
    await page.goto('/')
    const text = 'Keep every authored word. '.repeat(160)
    await editor(page).fill((layout === 'number' ? '# ' : '> ') + text + '\n\nLast caption\n\n| Count |\n| --- |\n| 42 |')
    await page.getByLabel('Layout', { exact: true }).selectOption(layout)
    await expect(page.getByRole('button', { name: 'Slide 1, content overflow', exact: true })).toBeVisible()
    await page.getByLabel('Spacing', { exact: true }).selectOption('compact')
    await expect(preview(page).locator('.featured')).toContainText('Keep every authored word.')
    let warning = ''
    page.once('dialog', async modal => { warning = modal.message(); await modal.accept() })
    const zip = await exported(page)
    expect(warning).toContain('slides 1')
    expect(zip.file(/^ppt\/slides\/slide\d+\.xml$/)).toHaveLength(1)
    const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
    expect(xml.match(/Keep every authored word\./g)).toHaveLength(160)
    expect(xml).toContain('Last caption')
    expect(xml).toContain('<a:tbl>')
  })
}

test('the eleven-slide sample fits all themes and demonstrates both featured layouts', async ({ page }) => {
  await page.goto('/')
  for (const theme of ['Executive', 'Minimal', 'Midnight']) {
    await page.getByRole('button', { name: 'Theme', exact: true }).click()
    await page.getByRole('button', { name: theme, exact: true }).click()
    await page.getByRole('button', { name: 'Theme', exact: true }).click()
    await expect(page.getByRole('navigation', { name: 'Slides' }).getByRole('button')).toHaveCount(11)
    await expect(page.getByRole('button', { name: /content overflow/ })).toHaveCount(0)
    await page.getByRole('button', { name: 'Slide 10', exact: true }).click()
    await expect(page.getByLabel('Layout', { exact: true })).toHaveValue('quote')
    await page.getByRole('button', { name: 'Slide 11', exact: true }).click()
    await expect(preview(page).locator('.featured')).toHaveText('3')
  }
  await page.setViewportSize({ width: 390, height: 720 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Fullscreen slide preview' }).locator('.featured')).toHaveText('3')
  await page.keyboard.press('Escape')
})

for (const layout of ['quote', 'number']) for (const nested of [false, true]) {
  test(`${layout} groups image-split text after another block, nested: ${nested}`, async ({ page }) => {
    await page.goto('/')
    for (const marker of ['# ', '']) {
      const prefix = nested ? '> ' : ''
      await editor(page).fill(`![Intro](intro.png)\n\n${prefix}${marker}42 ![Icon](icon.png) percent`)
      await page.getByLabel('Layout', { exact: true }).selectOption(layout)
      const featured = preview(page).locator('.featured')
      await expect(featured).toHaveText(['42', 'percent'])
      const styles = await featured.evaluateAll(nodes => nodes.map(node => {
        const style = getComputedStyle(node)
        return { size: style.fontSize, color: style.color, italic: style.fontStyle, bold: style.fontWeight }
      }))
      expect(styles[0]).toEqual(styles[1])
      expect(styles[0].italic).toBe(layout === 'quote' ? 'italic' : 'normal')
      const accept = async (modal: import('@playwright/test').Dialog) => modal.accept()
      page.on('dialog', accept)
      const zip = await exported(page)
      page.off('dialog', accept)
      const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
      const shapes = xml.match(/<p:sp>[^]*?<\/p:sp>/g)!
      const fragments = ['42', 'percent'].map(value => shapes.find(shape => shape.includes(`<a:t>${value}</a:t>`))!)
      for (const shape of fragments) {
        expect(shape).toContain('algn="ctr"')
        expect(shape).toContain(layout === 'quote' ? ' i="1"' : ' b="1"')
      }
      expect(fragments[0].match(/ sz="(\d+)"/)?.[1]).toBe(fragments[1].match(/ sz="(\d+)"/)?.[1])
      expect(xml).toContain('Intro')
      expect(xml).toContain('Icon')
    }
  })

  test(`${layout} remeasures when blank-line edits change featured grouping, nested: ${nested}`, async ({ page }) => {
    await page.addInitScript(() => {
      const clone = Element.prototype.cloneNode
      Element.prototype.cloneNode = function (deep) {
        if (this.matches('nav .slide')) document.documentElement.dataset.slideClones =
          String(Number(document.documentElement.dataset.slideClones ?? 0) + 1)
        return clone.call(this, deep)
      }
    })
    await page.goto('/')
    const prefix = nested ? '> ' : ''
    await editor(page).fill(`${prefix}42\n\n${prefix}![Icon](icon.png)\n\n${prefix}percent`)
    await page.getByLabel('Layout', { exact: true }).selectOption(layout)
    await expect(preview(page).locator('.featured')).toHaveCount(1)
    const source = await editor(page).inputValue()
    const clones = () => page.locator('html').getAttribute('data-slide-clones').then(Number)
    const before = await clones()
    await editor(page).fill(source.replaceAll(`\n\n${prefix}`, `\n${prefix}`))
    await expect(preview(page).locator('.featured')).toHaveText(['42', 'percent'])
    expect(await clones()).toBe(before + 1)
  })
}
