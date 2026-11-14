import assert from 'node:assert/strict'
import test from 'node:test'

import { documentFilePath, documentPagePath, toggleDocumentSelection } from '../src/lib/document-library.ts'

test('selecting or deselecting a document only changes selection state', () => {
  let downloadRequests = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = () => {
    downloadRequests += 1
    return Promise.resolve(new Response())
  }

  try {
    const selected = toggleDocumentSelection([], 'doc-1')
    const deselected = toggleDocumentSelection(selected, 'doc-1')

    assert.deepEqual(selected, ['doc-1'])
    assert.deepEqual(deselected, [])
    assert.equal(downloadRequests, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('opening a document navigates to its detail route, not the PDF endpoint', () => {
  assert.equal(documentPagePath('doc 1'), '/library/doc%201')
  assert.equal(documentPagePath('doc-1').includes('/file'), false)
  assert.equal(documentFilePath('doc-1'), '/api/documents/doc-1/file')
})

test('PDF download URL is used only when explicitly requested', () => {
  assert.equal(documentFilePath('doc-1', undefined, true), '/api/documents/doc-1/file?download=true')
  assert.equal(documentFilePath('doc-1', 4), '/api/documents/doc-1/file#page=4')
})

test('file URLs preserve the configured API base for different document ids', () => {
  const apiBase = 'https://lucent.example/api'

  assert.equal(documentFilePath('doc-1', undefined, false, apiBase), 'https://lucent.example/api/documents/doc-1/file')
  assert.equal(documentFilePath('doc-2', 3, false, apiBase), 'https://lucent.example/api/documents/doc-2/file#page=3')
  assert.equal(documentFilePath('doc-2', undefined, true, apiBase), 'https://lucent.example/api/documents/doc-2/file?download=true')
})
