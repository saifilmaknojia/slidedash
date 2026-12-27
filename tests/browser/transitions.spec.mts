import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'

const deck = '## First\n\n[Read more](https://example.com)\n\n---\n\n## Second\n\n---\n\n## Third'
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Fullscreen slide preview' })
const setting = (page: Page) => page.getByLabel('Deck transition', { exact: true })
const animations = (page: Page) => dialog(page).locator('.playback-paper').evaluate(el => el.getAnimations({ subtree: true }).length)

for (const effect of ['none', 'fade', 'push', 'wipe']) {
  test(`${effect} applies only in playback, exports natively and cleans up after rapid navigation`, async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }))
    await page.goto('/')
    await expect(setting(page)).toHaveValue('none')
    await page.getByRole('textbox', { name: 'Markdown' }).fill(deck)
    await setting(page).focus()
    await setting(page).selectOption(effect)
    await expect(setting(page)).toBeFocused()
    await page.getByRole('button', { name: 'Slide 1', exact: true }).click()
    expect(await page.locator('.stage').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
    await page.getByRole('button', { name: 'Preview', exact: true }).click()
    expect(await animations(page)).toBe(0) // Opening playback does not animate.
    await dialog(page).getByRole('button', { name: 'Next slide' }).click()
    await expect(dialog(page).getByRole('heading', { name: 'Second' })).toBeVisible()
    if (effect === 'none') expect(await animations(page)).toBe(0)
    else {
      // Pause actual animations to inspect their fixed timing and accessible layers.
      const frames = await dialog(page).locator('.playback-paper').evaluate(el => el.getAnimations({ subtree: true }).map(animation => {
        animation.pause()
        const effect = animation.effect as KeyframeEffect
        return { duration: effect.getTiming().duration, frames: effect.getKeyframes() }
      }))
      expect(frames.length).toBe(effect === 'push' ? 2 : 1)
      expect(frames.every(animation => animation.duration === 500)).toBe(true)
      const first = frames[0].frames[0]
      if (effect === 'fade') expect(first.opacity).toBe('0')
      if (effect === 'push') expect(first.transform).toBe('translateX(100%)')
      if (effect === 'wipe') expect(first.clipPath).toBe('inset(0px 0px 0px 100%)')
      await expect(dialog(page).getByRole('heading', { name: 'First' })).toHaveCount(0)
      await expect(dialog(page).locator('.playback-outgoing')).toHaveAttribute('inert', '')
    }
    await dialog(page).getByRole('button', { name: 'Next slide' }).click()
    await page.keyboard.press('ArrowLeft')
    if (effect === 'push' || effect === 'wipe') {
      const backward = await dialog(page).locator('.playback-frame:not(.playback-outgoing)').evaluate(el => {
        const animation = el.getAnimations()[0]
        animation.pause()
        return (animation.effect as KeyframeEffect).getKeyframes()[0]
      })
      if (effect === 'push') expect(backward.transform).toBe('translateX(-100%)')
      else expect(backward.clipPath).toBe('inset(0px 100% 0px 0px)')
    }
    await page.keyboard.press('ArrowLeft')
    await expect(dialog(page).getByRole('heading', { name: 'First' })).toBeVisible()
    await expect.poll(() => animations(page)).toBe(0)
    await expect(dialog(page).locator('.playback-outgoing')).toHaveCount(0)
    await expect(dialog(page).getByRole('link', { name: 'Read more' })).toHaveAttribute('href', 'https://example.com/')
    await dialog(page).getByRole('button', { name: 'Next slide' }).click()
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toBeHidden()
    await expect(dialog(page).locator('.playback-paper')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Preview', exact: true })).toBeFocused()
    await page.getByRole('button', { name: 'Preview', exact: true }).click()
    expect(await animations(page)).toBe(0)
    await page.keyboard.press('Escape')
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    const path = await (await download).path()
    if (!path) throw new Error('No PowerPoint download')
    const zip = await JSZip.loadAsync(await readFile(path))
    const files = zip.file(/^ppt\/slides\/slide\d+\.xml$/)
    expect(files).toHaveLength(3)
    for (const file of files) {
      const xml = await file.async('string')
      if (effect === 'none') expect(xml).not.toContain('<p:transition')
      else expect(xml).toContain(`<p:${effect}${effect === 'fade' ? '' : ' dir="l"'}/>`)
      expect(xml).not.toContain('advTm=')
      const errors = await page.evaluate(xml => new DOMParser().parseFromString(xml, 'application/xml').querySelectorAll('parsererror').length, xml)
      expect(errors).toBe(0)
    }
  })
}

test('reduced motion suppresses playback effects without changing the export selection', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Markdown' }).fill(deck)
  await setting(page).selectOption('push')
  await page.getByRole('button', { name: 'Slide 1', exact: true }).click()
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await dialog(page).getByRole('button', { name: 'Next slide' }).click()
  expect(await animations(page)).toBe(0)
  await expect(dialog(page).locator('.playback-outgoing')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await dialog(page).getByRole('button', { name: 'Next slide' }).click()
  await dialog(page).locator('.playback-paper').evaluate(el => el.getAnimations({ subtree: true }).forEach(animation => animation.pause()))
  expect(await animations(page)).toBe(2)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(() => animations(page)).toBe(0)
  await expect(dialog(page).locator('.playback-outgoing')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(setting(page)).toHaveValue('push')
})

test('transition recovers per tab, tolerates old records and resets on import and Start fresh', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 720 })
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Markdown' }).fill(deck)
  await setting(page).selectOption('wipe')
  await page.reload()
  await expect(setting(page)).toHaveValue('wipe')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const other = await context.newPage()
  await other.goto('/')
  await expect(setting(other)).toHaveValue('none')
  await other.close()
  // Records written before this setting existed and invalid values keep the text.
  for (const value of [undefined, '<script>']) {
    await page.evaluate(value => {
      const key = 'slidedash:tab-draft', saved = JSON.parse(sessionStorage.getItem(key)!)
      if (value === undefined) delete saved.transition
      else saved.transition = value
      sessionStorage.setItem(key, JSON.stringify(saved))
    }, value)
    await page.reload()
    await expect(setting(page)).toHaveValue('none')
    await expect(page.getByRole('textbox', { name: 'Markdown' })).toHaveValue(deck)
  }
  await setting(page).selectOption('fade')
  page.once('dialog', modal => modal.accept())
  await page.locator('input[type=file][accept=".md"]').setInputFiles({ name: 'new.md', mimeType: 'text/markdown', buffer: Buffer.from('## Imported') })
  await expect(setting(page)).toHaveValue('none')
  await setting(page).selectOption('push')
  page.once('dialog', modal => modal.accept())
  await page.getByRole('button', { name: 'Start fresh', exact: true }).click()
  await expect(setting(page)).toHaveValue('none')
})

for (const effect of ['none', 'fade', 'push', 'wipe']) {
  test(`${effect} preserves outgoing scroll and starts each incoming slide at the top`, async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }))
    await page.goto('/')
    const rows = Array.from({ length: 30 }, (_, i) => `Paragraph ${i}: Keep all this overflowing content.`).join('\n\n')
    await page.getByRole('textbox', { name: 'Markdown' }).fill(`## First\n\n${rows}\n\n---\n\n## Second\n\n${rows}`)
    await setting(page).selectOption(effect)
    await page.getByRole('button', { name: 'Slide 1, content overflow', exact: true }).click()
    await page.getByRole('button', { name: 'Preview', exact: true }).click()
    const incoming = dialog(page).locator('.playback-frame:not(.playback-outgoing) .slide')
    const position = await incoming.evaluate(el => {
      el.scrollTop = 350
      el.dispatchEvent(new Event('scroll', { bubbles: false }))
      return el.scrollTop
    })
    expect(position).toBe(350)
    await dialog(page).getByRole('button', { name: 'Next slide' }).click()
    if (effect !== 'none') {
      await dialog(page).locator('.playback-paper').evaluate(el => el.getAnimations({ subtree: true }).forEach(animation => animation.pause()))
      expect(await dialog(page).locator('.playback-outgoing .slide').evaluate(el => el.scrollTop)).toBe(position)
    }
    expect(await incoming.evaluate(el => el.scrollTop)).toBe(0)
    await dialog(page).locator('.playback-paper').evaluate(el => el.getAnimations({ subtree: true }).forEach(animation => animation.finish()))
    await expect(dialog(page).getByRole('heading', { name: 'Second' })).toBeInViewport()
    await page.keyboard.press('ArrowLeft')
    expect(await incoming.evaluate(el => el.scrollTop)).toBe(0)
    await page.keyboard.press('Escape')
  })
}
