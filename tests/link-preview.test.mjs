import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'
import { createLinkPreviewPlugin } from '@shelamkoff/rector-plugin-link-preview'

const { window } = new JSDOM()
const { document: ownerDocument } = window
after(() => window.close())

test('pasting a single URL creates a preview, while a sentence stays text', () => {
  const { paste } = createLinkPreviewPlugin().capabilities
  const url = 'https://docs.example.org/guide?lang=en'
  assert.equal(paste.accepts({ kind: 'text', text: 'Read ' + url }), false)
  const input = { kind: 'text', text: url }
  assert.equal(paste.accepts(input), true)
  const preview = paste.resolve(input)
  assert.equal(preview.kind, 'block')
  assert.equal(preview.data.url, url)
  assert.equal(preview.data.domain, 'docs.example.org')
})

test('converting a URL decodes rich text exactly once and preserves literal plain text', () => {
  const { conversion } = createLinkPreviewPlugin().capabilities
  const url = 'https://docs.example.org/search?tag=vue&page=2'
  const encoded = 'https://docs.example.org/search?tag=vue&amp;page=2'
  for (const [kind, text, expected] of [
    ['rich-text', encoded, url],
    ['rich-text', `<b>${encoded}</b>`, url],
    ['rich-text', 'https://docs.example.org/search?tag=vue&amp;amp;page=2', encoded],
    ['plain-text', encoded, encoded],
  ]) {
    const preview = conversion.import({ kind, data: { text } }, { ownerDocument })
    assert.equal(preview.url, expected)
    assert.equal(preview.domain, 'docs.example.org')
  }
})

test('changing the card layout preserves the link and its edited title', () => {
  const { settings, conversion } = createLinkPreviewPlugin().capabilities
  const original = Object.freeze({ url: 'https://example.org/', title: 'Guide', template: 'minimal' })
  const updated = settings.apply(original, 'compact')
  assert.deepEqual(updated, { ...original, template: 'compact' })
  assert.deepEqual(conversion.export(updated), { kind: 'plain-text', data: { text: 'Guide' } })
})

test('a partial URL preserves the accepted card, a new URL drops obsolete metadata', t => {
  const plugin = createLinkPreviewPlugin()
  const runtime = plugin.setup({ t: (_key, fallback) => fallback })
  const controller = new window.AbortController()
  const data = {
    ...plugin.schema.createDefault(), url: 'https://example.org/old',
    domain: 'example.org', title: 'Old article', template: 'compact',
  }
  const block = runtime.create(data, {
    ownerDocument, signal: controller.signal, getData: () => data, isReadOnly: () => false,
  })
  t.after(() => {
    block.destroy()
    controller.abort()
    runtime.destroy()
  })
  const input = block.element.querySelector('input')
  input.value = 'https://'
  assert.deepEqual(block.read(), data)
  input.value = 'https://news.example.org/new'
  const updated = block.read()
  assert.equal(updated.url, input.value)
  assert.equal(updated.domain, 'news.example.org')
  assert.equal(updated.template, 'compact')
  assert.ok(!updated.title)
})
