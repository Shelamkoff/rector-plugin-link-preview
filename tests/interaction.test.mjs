import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { createEditor } from '@shelamkoff/rector-core'
import { createLinkPreviewPlugin } from '@shelamkoff/rector-plugin-link-preview'

test('successful metadata fills the matching card without retaining the provider object', { timeout: 5000 }, async t => {
  const { window } = new JSDOM('<main></main>', { url: 'https://reader.test/', pretendToBeVisual: true })
  const holder = window.document.querySelector('main')
  const plugin = createLinkPreviewPlugin({ injectStyles: false, async fetchMeta() {
    return { title: 'North coast', description: 'Travel journal' }
  } })
  const initial = { url: 'https://reader.test/story' }
  const block = { type: plugin.type, id: 'one', ...plugin.schema.encode(initial) }
  const editor = createEditor({
    holder, injectStyles: false, plugins: [plugin], locale: { 'plugin.linkPreview.title': 'Link preview' },
    data: { version: '2.0.0', blocks: [block] },
  })
  t.after(() => { editor.destroy(); window.close() })
  const saved = () => editor.save().blocks[0].data
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(saved().title, 'North coast')
  assert.equal(saved().description, 'Travel journal')
  assert.ok(holder.textContent.includes('North coast'))
  const detached = saved()
  detached.title = 'Local copy'
  assert.equal(saved().title, 'North coast')
  assert.equal(saved().url, initial.url)
  editor.setReadOnly(true)
  assert.ok(holder.textContent.includes('Travel journal'))
})

test('template controls own their focus, dismiss and clear without deleting the block', t => {
  const { window } = new JSDOM('<main></main>', { url: 'https://reader.test/', pretendToBeVisual: true })
  const { document } = window
  const holder = document.querySelector('main')
  const plugin = createLinkPreviewPlugin({ injectStyles: false })
  const initial = { url: 'https://reader.test/story', title: 'North coast', image: '/cover.jpg' }
  const editor = createEditor({
    holder, injectStyles: false, plugins: [plugin], locale: { 'plugin.linkPreview.title': 'Link preview' },
    data: { version: '2.0.0', blocks: [{ type: plugin.type, id: 'one', ...plugin.schema.encode(initial) }] },
  })
  t.after(() => { editor.destroy(); window.close() })
  const saved = () => editor.save().blocks[0].data
  const settings = holder.querySelector('.oe-lp__dropdown > button')
  const input = holder.querySelector('.oe-lp__url-input')
  const clear = holder.querySelector('.oe-lp__action-btn--danger')
  const expanded = () => settings.getAttribute('aria-expanded')
  settings.click()
  assert.equal(expanded(), 'true')
  assert.equal(document.activeElement, settings)
  const alternative = holder.querySelector('.oe-lp__tpl-btn[aria-pressed="false"]')
  alternative.focus()
  alternative.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' }))
  assert.equal(expanded(), 'false')
  assert.equal(document.activeElement, settings)
  settings.click()
  alternative.click()
  assert.equal(saved().template, alternative.dataset.template)
  assert.equal(alternative.getAttribute('aria-pressed'), 'true')
  assert.equal(document.activeElement, input)
  document.body.click()
  assert.equal(expanded(), 'false')
  const before = saved()
  settings.click()
  editor.setReadOnly(true)
  assert.equal(expanded(), 'false')
  clear.click()
  assert.deepEqual(saved(), before)
  editor.setReadOnly(false)
  clear.click()
  assert.deepEqual(saved(), plugin.schema.createDefault())
  assert.equal(document.activeElement, input)
  assert.equal(holder.querySelector('.oe-lp__card').hasAttribute('href'), false)
  assert.ok(editor.undo())
  assert.deepEqual(saved(), before)
  assert.ok(editor.redo())
  assert.equal(saved().url, '')
})
