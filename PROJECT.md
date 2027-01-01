# SlideDash

**Write in Markdown. Present beautifully.**

Help anyone who knows basic Markdown turn an outline into a polished,
editable PowerPoint deck in the browser. Keep the workflow local and simple.
No account, backend, database or AI service is required.

## MVP

1. Start with an editable sample, paste text or open a local .md file.
2. Separate slides with a standalone top-level `---` line. Headings alone
   never split slides. Ignore empty slides and preserve separators inside
   fenced code blocks.
3. Support headings, paragraphs, bulleted and numbered lists, bold, italic
   and fenced code. Preserve code indentation and use a monospace font.
   Recognized fence languages get matching syntax colors in preview and export;
   unknown and untagged code stays plain.
4. Open directly into the Filmstrip editor with light and dark modes.
   Show a live 16:9 preview, cursor tracking, thumbnails and navigation.
   Preview also supports fullscreen playback with arrow keys and Escape.
5. A first slide starting with `#` gets a clean title layout. Only the unchanged
   sample uses preset artwork (Executive mountains by default, Minimal dunes
   or Midnight stars). A later slide containing just a level-one heading
   gets a centered section layout. All other slides use the content layout.
6. Offer Executive, Minimal and Midnight themes. Let users change the deck's
   font, text, background and accent colors and reset to the preset.
7. Download a .pptx with editable PowerPoint text and lists. Preserve slide
   order, content, styling and layout as closely as font availability allows.

## Markdown images

The eleven-slide starter deck includes a bundled PNG of the existing desert
illustration, initialized as a local attachment. It demonstrates images without
external requests alongside tables, hyperlinks, section layouts, nested lists,
inline and fenced code, emphasis, hard line breaks, and a horizontal rule.
Opening a Markdown file clears attachments, including the bundled sample image.

## Draft recovery

Recovery protects the current tab across refresh, including a force refresh.
Markdown, theme/preset, filename, selected slide and editor mode are written
synchronously to sessionStorage. Loaded raster images use immutable IndexedDB
snapshots referenced by the tab's record, so typing does not rewrite image bytes.
Duplicated tabs copy sessionStorage and can reuse an image snapshot; changing
attachments creates a new snapshot without overwriting another tab's images.
There are no shared writable draft records, locks, leases or cross-tab deletion.

**Start fresh** confirms before clearing only this tab's record and returning to
the sample. The untouched sample is not saved. Import replaces this tab's content
and clears its attachments. Save status stays pending while images load or save;
storage failures remain visible without blocking editing. Text can recover even
when its image cache is unavailable, with a warning to attach images again.

There is no older-drafts library or promise of recovery after closing a tab or
browser. Download Markdown for longer-term saving. Drafts do not sync between
browsers or devices. Image snapshots remain in the site's browser storage since
another tab may reference them; clearing site data removes them and tab drafts.

Standard Markdown image links and references render as image rows. The
**Add image** button inserts a Markdown link from a selected file or HTTPS URL.
Users can also type links directly and attach or load their images. SlideDash
loads supported raster formats in the browser and uses the same aspect ratio
and slide layout for previews and embedded PowerPoint pictures. Unavailable
images render their alt text. See [Add images](README.md#add-images) for
format, filename, and remote-host requirements.

## Tables and hyperlinks

Pipe tables use a header row, equal-width columns, wrapped cell text and Markdown
column alignment. Preview, thumbnails and fullscreen share their styling. Export
uses native editable PowerPoint tables with browser-measured row heights and
column widths, without automatic pagination. Uneven rows are padded to preserve
all authored cells. Inline formatting and links work in cells; images use alt text.

Inline, reference and web autolinks preserve formatted labels and safe clickable
destinations in preview and PowerPoint. HTTP, HTTPS and mailto URLs are allowed;
other destinations render as plain text. Preview links open a new tab with no
opener or referrer. Thumbnails show link styling without nested interactive links.
Only the GFM table and autolink extensions are enabled. Task markers and footnote
syntax retain their previous literal Markdown behavior.

## Per-slide layouts

The preview controls choose Automatic, Two columns, Image left/right and
Comfortable/Compact spacing for the selected slide. Settings live in an exact
leading Markdown comment, so they survive imports and refresh without another
persistence model. A standalone top-level `<!-- column -->` optionally selects
the column boundary. Automatic retains existing title/section/content behavior.

Custom layouts reserve a leading heading across the slide. Columns split body
blocks, or split a single list with numbering continuation. Image layouts move
the first standalone image beside the remaining content; without one, text
retains full width. Shared region ordering drives preview and editable export.
Images use contain geometry, with actual painted bounds measured for PowerPoint.
Compact reduces padding, heading size, gaps and line height, retaining base body
font size. Browser measurement checks each column and code box for overflow.

## Deck transitions

One deck-wide selector offers None (default), Fade, Push and Wipe. Fullscreen
playback animates slide changes at a fixed 500ms; editor previews and thumbnails
stay static. Backward navigation reverses Push/Wipe. Rapid navigation replaces
the current effect, and exiting cancels it. Outgoing content is inert and hidden
from assistive technology. Browser reduced-motion preferences suppress effects.

Export adds native PresentationML transitions at standard Fast speed with manual
advance, preserving editable content. Viewers determine the exact duration and
appearance. The choice recovers in this tab; Markdown import and Start fresh reset
it to None. It is a deck setting, like the theme, rather than Markdown syntax.
No per-object animation, automatic advance, or individual slide timing controls.

## Mermaid diagrams

Mermaid fences render locally as inert SVG images shared by preview, thumbnails
and fullscreen. The library loads only for decks with Mermaid source; results are
reused for identical source/theme and discarded when no longer needed. Typing is
debounced, stale results are ignored, and export/playback wait for current renders.
Generated image dimensions and errors participate in fit-cache invalidation.

Use the deck font and colors. The source remains Markdown and recovers on refresh;
generated diagrams are not stored in the raster attachment cache. Mermaid blocks
can occupy the media region of Image left/right or normal column content. Export
uses SVG pictures with PNG compatibility fallbacks, leaving other text editable.
Diagram internals and native editable data charts are outside this feature's scope.

Reject per-diagram config directives, bound diagram size/complexity, disable image
labels and interactive actions, and inspect SVG for active/external content before
display. Never mount generated SVG as page HTML. Invalid blocks show an error and
retain/export their source as code. The final two sample slides show a flowchart
and an XY bar/line chart. Font availability and viewer SVG support can affect output.

## Overflow and limitations

Slides shrink in 5% steps to a minimum of 80%. If content still overflows,
the editor warns and export asks for confirmation; content may extend beyond
the slide edge. Never silently drop text or add slides. PowerPoint font
substitution may change wrapping; browser and XML tests cannot prove how a
deck will look or remain editable in PowerPoint.

## Technical approach

Use React, TypeScript, Vite and plain CSS. Parse Markdown with Remark into
a shared slide model. Calculate layout once for the browser preview and
PptxGenJS export. Keep slide text editable throughout the process. Browser
measurement uses a fixed 1280×720 canvas so resizing the editor does not
change export. JSZip works around duplicate paragraph settings in PptxGenJS
and adds standard native transitions, since the library has no public API for them.

The static Vite build in `dist/` deploys to Cloudflare Workers static assets
using `wrangler.jsonc`; Cloudflare Web Analytics loads on the live site.
Markdown, images, draft storage, and deck generation stay local.
CI runs unit tests and Chromium browser tests; the latter also builds and
type-checks. Browser export tests inspect selected PPTX XML, not PowerPoint
rendering. See the README for the code map and local commands.

## MVP acceptance example

````markdown
# Release notes
December

---

## Changes
- **Faster** preview
- *Editable* slides

```text
---
```
````

Expect two slides. The second retains a literal three-dash code line.
Changing the theme should update both previews and the downloaded deck.
Open the file in PowerPoint and edit a heading to verify editability.

## Later

Native editable data charts and drag-and-drop editing are deferred. Track priorities
in the [future backlog](https://github.com/saifilmaknojia/slidedash/issues?q=is%3Aissue+label%3Afuture).
