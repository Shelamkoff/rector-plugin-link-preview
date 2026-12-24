import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { JSDOM } from 'jsdom'
import { createEditor } from '@shelamkoff/rector-core'
import { createLinkPreviewPlugin } from '@shelamkoff/rector-plugin-link-preview'

test('submitting another URL aborts the old HTTP request and publishes only the new preview', { timeout: 8000 }, async t => {
  const paths = []
  const server = createServer((request, response) => {
    paths.push(request.url)
    if (request.url === '/first') return
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ title: 'Second page', description: 'Current article' }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  const { window } = new JSDOM('<main></main>', { url: base, pretendToBeVisual: true })
  let editor
  t.after(() => {
    editor?.destroy()
    window.close()
    server.closeAllConnections()
    return new Promise(resolve => server.close(resolve))
  })
  const { document } = window
  const holder = document.querySelector('main')
  const plugin = createLinkPreviewPlugin({ injectStyles: false, async fetchMeta(url, { signal }) {
    const response = await fetch(url, { signal })
    return response.json()
  } })
  const received = once(server, 'request')
  editor = createEditor({
    holder, injectStyles: false, plugins: [plugin], locale: { 'plugin.linkPreview.title': 'Link preview' },
    data: { version: '2.0.0', blocks: [
      { type: plugin.type, id: 'one', ...plugin.schema.encode({ url: base + '/first' }) },
    ] },
  })
  const [, waiting] = await received
  const stopped = once(waiting, 'close')
  const input = holder.querySelector('.oe-lp__url-input')
  input.focus()
  input.value = base + '/second'
  const enter = isComposing => input.dispatchEvent(new window.KeyboardEvent('keydown', {
    key: 'Enter', bubbles: true, cancelable: true, isComposing,
  }))
  const published = new Promise(resolve => {
    const observer = new window.MutationObserver(() => {
      if (holder.querySelector('.oe-lp__title')?.textContent === 'Second page') resolve()
    })
    observer.observe(holder, { childList: true, subtree: true, characterData: true })
    t.after(() => observer.disconnect())
  })
  assert.equal(enter(true), true)
  assert.equal(editor.save().blocks[0].data.url, base + '/first')
  assert.equal(enter(false), false)
  input.dispatchEvent(new window.Event('change', { bubbles: true }))
  await Promise.all([stopped, published])
  assert.equal(waiting.writableEnded, false)
  assert.deepEqual(paths, ['/first', '/second'])
  const { url, title, description } = editor.save().blocks[0].data
  assert.deepEqual({ url, title, description }, {
    url: base + '/second', title: 'Second page', description: 'Current article',
  })
  assert.equal(editor.undo(), true)
  assert.equal(editor.save().blocks[0].data.url, base + '/first')
  assert.equal(editor.redo(), true)
  assert.equal(editor.save().blocks[0].data.title, 'Second page')
})
