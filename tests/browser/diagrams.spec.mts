import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Markdown' })
const preview = (page: Page) => page.getByRole('group', { name: /Preview, use/ }).locator('.slide')
const fence = (source: string, lang = 'mermaid') => '```' + lang + '\n' + source + '\n```'
const flow = 'flowchart LR\n A[Draft] --> B[Preview]\n B --> C[Export]'
async function ready(page: Page) {
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeEnabled({ timeout: 20_000 })
}
async function exported(page: Page) {
  await ready(page)
  const automatic = page.waitForEvent('download', { timeout: 2000 }).catch(() => null)
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  let download = await automatic
  if (!download) {
    // Browsers may block an automatic download after leaving native fullscreen.
    // Exercise the visible fallback link; real export failures still fail here.
    const link = page.getByRole('link', { name: 'Download .pptx', exact: true })
    await expect(link).toBeVisible()
    const manual = page.waitForEvent('download')
    await link.click()
    download = await manual
  }
  return JSZip.loadAsync(await readFile((await download.path())!))
}
async function svg(page: Page) {
  return preview(page).locator('.mermaid-diagram img').first().evaluate(el => atob((el as HTMLImageElement).src.split(',')[1]))
}

for (const [type, source] of [
  ['flowchart', flow],
  ['sequence', 'sequenceDiagram\n Alice->>Bob: Hello'],
  ['pie', 'pie title Share\n "One": 40\n "Two": 60'],
  ['xychart', 'xychart-beta\n x-axis [Jan, Feb, Mar]\n y-axis "Count" 0 --> 20\n bar [4, 12, 18]\n line [3, 10, 15]'],
]) {
  test(`${type} renders across slide surfaces and exports SVG with a real PNG fallback`, async ({ page }) => {
    await page.goto('/')
    await editor(page).fill('## Diagram\n\n' + fence(source))
    await ready(page)
    await expect(preview(page).getByRole('img', { name: new RegExp(`^Mermaid ${type} diagram:`) })).toBeVisible()
    await expect(preview(page).locator('pre')).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Slides' }).locator('.mermaid-diagram img')).toHaveCount(1)
    const generated = await svg(page)
    expect(generated).toContain('font-family="Georgia"')
    expect(generated).not.toContain('var(')
    const zip = await exported(page)
    const vectors = zip.file(/^ppt\/media\/.*\.svg$/), rasters = zip.file(/^ppt\/media\/.*\.png$/)
    expect(vectors).toHaveLength(1)
    expect(rasters).toHaveLength(1)
    expect(await vectors[0].async('string')).toContain('viewBox=')
    const png = await rasters[0].async('uint8array')
    expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    expect(png.length).toBeGreaterThan(1000)
    const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
    expect(xml).toContain('<asvg:svgBlip')
    expect(xml).toContain('<p:pic>')
    expect(xml).toContain('<a:t>Diagram</a:t>')
    expect(xml).not.toContain('name="Code"')
    await page.getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Fullscreen slide preview' }).getByRole('img', { name: new RegExp(`^Mermaid ${type} diagram:`) })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.reload()
    await ready(page)
    await expect(preview(page).locator('.mermaid-diagram img')).toHaveCount(1)
  })
}

test('theme/source changes replace old diagrams and two identical fences share one rendered image', async ({ page }) => {
  await page.goto('/')
  await editor(page).fill('## First\n\n' + fence(flow) + '\n\n---\n\n## Second\n\n' + fence(flow))
  await ready(page)
  const thumbs = page.getByRole('navigation', { name: 'Slides' }).locator('.mermaid-diagram img')
  expect(await thumbs.evaluateAll(nodes => (nodes[0] as HTMLImageElement).src === (nodes[1] as HTMLImageElement).src)).toBe(true)
  await page.getByRole('button', { name: 'Theme', exact: true }).click()
  await page.getByRole('button', { name: 'Midnight', exact: true }).click()
  await page.getByRole('button', { name: 'Theme', exact: true }).click()
  await ready(page)
  expect(await svg(page)).toContain('#65dfc4')
  expect(await svg(page)).toContain('Verdana')
  await editor(page).fill(fence('flowchart LR\n Old --> Stale'))
  await editor(page).fill(fence('flowchart LR\n New --> Current'))
  await ready(page)
  expect(await svg(page)).toContain('Current')
  expect(await svg(page)).not.toContain('Stale')
})

test('invalid syntax and directives retain source, show an error and export as code', async ({ page }) => {
  await page.goto('/')
  for (const source of ['flowchart LR\n A[unclosed', '%%{init: {"securityLevel":"loose"}}%%\nflowchart LR\n A-->B']) {
    await editor(page).fill('## Error\n\n' + fence(source))
    await ready(page)
    await expect(preview(page).locator('.diagram-message')).toContainText('Mermaid:')
    await expect(preview(page).locator('pre code')).toHaveText(source)
    await expect(preview(page).locator('.mermaid-diagram img')).toHaveCount(0)
    const zip = await exported(page)
    expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).toContain('name="Code"')
  }
  await editor(page).fill(fence(flow))
  await ready(page)
  await expect(preview(page).locator('.mermaid-diagram img')).toHaveCount(1)
})

test('untrusted diagrams cannot load external media, add active DOM or bind clicks', async ({ page }) => {
  const unexpected: string[] = []
  await page.route('https://evil.example/**', route => { unexpected.push(route.request().url()); return route.abort() })
  await page.goto('/')
  const sources = [
    'flowchart LR\n A[Safe] --> B[Next]\n click A "https://evil.example/click"',
    'flowchart LR\n A["<img src=https://evil.example/pixel onerror=alert(1)>"]',
    'flowchart LR\n A@{ img: "https://evil.example/picture", label: "Photo" }',
    'flowchart LR\n A[Safe]\n style A fill:url(https://evil.example/fill)',
  ]
  const dialogs: string[] = []
  page.on('dialog', async modal => { dialogs.push(modal.message()); await modal.dismiss() })
  for (const source of sources) {
    await editor(page).fill(fence(source))
    await ready(page)
    await expect(page.locator('.slide svg,.slide iframe,.slide a[href*="evil.example"]')).toHaveCount(0)
    if (await preview(page).locator('.mermaid-diagram img').count()) {
      const generated = await svg(page)
      expect(generated).not.toMatch(/<script|<foreignObject|<image|\sonerror="|href="https?:/i)
    }
  }
  expect(unexpected).toEqual([])
  expect(dialogs).toEqual([])
})

test('diagrams support side-image layouts, columns, mobile and preserve overflow content', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 })
  await page.goto('/')
  await editor(page).fill('## Process\n\nA caption beside the diagram.\n\n' + fence(flow))
  await ready(page)
  await page.getByLabel('Layout', { exact: true }).selectOption('image-right')
  await expect(preview(page).locator('.slide-column.media img')).toHaveCount(1)
  await expect(preview(page)).toContainText('A caption beside the diagram.')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await exported(page)
  await page.getByLabel('Layout', { exact: true }).selectOption('columns')
  await expect(preview(page).locator('.slide-column img')).toHaveCount(1)
  const rows = Array.from({ length: 30 }, (_, i) => 'Row ' + i + ': ' + 'Retain every word. '.repeat(3)).join('\n\n')
  await editor(page).fill('## Overflow\n\n' + fence(flow) + '\n\n' + rows)
  await ready(page)
  await expect(page.getByRole('button', { name: 'Slide 1, content overflow', exact: true })).toBeVisible()
  page.once('dialog', modal => modal.accept())
  const zip = await exported(page)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  expect(xml).toContain('<asvg:svgBlip')
  for (let i = 0; i < 30; i++) expect(xml).toContain('Row ' + i + ':')
})

test('the sample diagrams fit all themes and source-free decks do not load Mermaid', async ({ page, context }) => {
  await page.goto('/')
  await ready(page)
  for (const theme of ['Executive', 'Minimal', 'Midnight']) {
    await page.getByRole('button', { name: 'Theme', exact: true }).click()
    await page.getByRole('button', { name: theme, exact: true }).click()
    await page.getByRole('button', { name: 'Theme', exact: true }).click()
    await ready(page)
    await expect(page.getByRole('navigation', { name: 'Slides' }).getByRole('button')).toHaveCount(11)
    await expect(page.getByRole('button', { name: /content overflow/ })).toHaveCount(0)
  }
  // A recovered ordinary deck should never request diagram-specific chunks.
  await editor(page).fill('## Plain\n\nOnly text')
  const plain = await context.newPage()
  await plain.addInitScript(saved => sessionStorage.setItem('slidedash:tab-draft', saved), await page.evaluate(() => sessionStorage.getItem('slidedash:tab-draft')!))
  const requested: string[] = []
  plain.on('request', request => requested.push(request.url()))
  await plain.goto('/')
  await expect(editor(plain)).toHaveValue('## Plain\n\nOnly text')
  expect(requested.some(url => /flowchart|xychart|sequence|mermaid/i.test(url))).toBe(false)
  await plain.close()
})

test('diagram descriptions reach fullscreen and PowerPoint alt text, with source as fallback', async ({ page }) => {
  await page.goto('/')
  for (const described of [true, false]) {
    const source = described ? 'flowchart LR\n accTitle: Release & review\n accDescr: Draft is followed by Preview — café.\n A[Draft] --> B[Preview]' : flow
    await editor(page).fill('## Accessible diagram\n\n' + fence(source))
    await ready(page)
    const description = described ? 'Release & review. Draft is followed by Preview — café.' : source
    const label = 'Mermaid flowchart diagram: ' + description
    await expect(preview(page).locator('.mermaid-diagram img')).toHaveAttribute('alt', label)
    await page.getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Fullscreen slide preview' }).getByRole('img', { name: label.replace(/\s+/g, ' '), exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Fullscreen slide preview' })).toBeHidden()
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
    const zip = await exported(page)
    const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
    const alt = await page.evaluate(xml => new DOMParser().parseFromString(xml, 'application/xml').querySelector('[descr]')?.getAttribute('descr'), xml)
    expect(alt?.replace(/\s+/g, ' ')).toBe(label.replace(/\s+/g, ' '))
  }
})

test('the download link exports the diagram when an automatic download is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    const click = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function () {
      if (this.download.endsWith('.pptx')) {
        document.documentElement.dataset.automaticDownloadBlocked = 'true'
        return
      }
      click.call(this)
    }
  })
  await page.goto('/')
  await editor(page).fill('## Download\n\n' + fence(flow))
  const zip = await exported(page)
  await expect(page.locator('html')).toHaveAttribute('data-automatic-download-blocked', 'true')
  expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).toContain('<asvg:svgBlip')
})
