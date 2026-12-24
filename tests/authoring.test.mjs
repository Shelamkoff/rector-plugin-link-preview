import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { createEditor } from '@shelamkoff/rector-core'
import { createLinkPreviewPlugin } from '@shelamkoff/rector-plugin-link-preview'

test('a late metadata response cannot overwrite a replacement link or add an undo step', async t => {
  const { window } = new JSDOM('<main></main>', { url: 'https://example.test/', pretendToBeVisual: true })
  const holder = window.document.querySelector('main')
  const pending = []
  const fetchMeta = (url, { signal }) => new Promise(resolve => pending.push({ url, signal, resolve }))
  const plugin = createLinkPreviewPlugin({ injectStyles: false, fetchMeta })
  const block = { id: 'one', type: plugin.type, dataVersion: plugin.schema.currentVersion, data: { url: 'https://first.example/test' } }
  const editor = createEditor({
    holder, plugins: [plugin], injectStyles: false,
    locale: { 'plugin.linkPreview.title': 'Link preview' },
    data: { version: '2.0.0', blocks: [block] },
  })
  t.after(() => { editor.destroy(); window.close() })
  const data = () => editor.save().blocks[0].data
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(pending.length, 1)
  editor.blocks.update('one', () => ({ data: { url: 'https://other.example/item', title: 'New article' } }))
  assert.equal(pending[0].signal.aborted, true)
  pending[0].resolve({ title: 'Stale article' })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(data().title, 'New article')
  assert.equal(data().url, 'https://other.example/item')
  assert.equal(holder.querySelector('.oe-lp__title').textContent, 'New article')
  assert.equal(editor.undo(), true)
  assert.equal(editor.canUndo, false)
  assert.equal(data().url, 'https://first.example/test')
})
