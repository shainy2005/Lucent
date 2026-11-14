import assert from 'node:assert/strict'
import test from 'node:test'

import {
  NO_SELECTION_MESSAGE,
  buildAskRequestBody,
  getAskAvailability,
  initialDocumentSelection,
  reconcileSelection,
  resolveAskScope,
  toggleDocumentSelection,
} from '../src/lib/document-library.ts'

const library = [{ id: 'doc-a' }, { id: 'doc-b' }, { id: 'doc-c' }]

test('initial document selection is empty', () => {
  assert.deepEqual(initialDocumentSelection(), [])
})

test('fetching the library does not select all documents', () => {
  const afterFetch = reconcileSelection(initialDocumentSelection(), library)
  assert.deepEqual(afterFetch, [])
})

test('selecting one document selects only that document', () => {
  assert.deepEqual(toggleDocumentSelection([], 'doc-b'), ['doc-b'])
  assert.deepEqual(toggleDocumentSelection(['doc-a'], 'doc-c'), ['doc-a', 'doc-c'])
})

test('deselecting a document removes only that document', () => {
  assert.deepEqual(toggleDocumentSelection(['doc-a', 'doc-b'], 'doc-a'), ['doc-b'])
  assert.deepEqual(toggleDocumentSelection(['doc-b'], 'doc-b'), [])
})

test('refreshing the library preserves valid selections without adding others', () => {
  assert.deepEqual(reconcileSelection(['doc-c', 'doc-a'], library), ['doc-c', 'doc-a'])
})

test('deleted or invalid document IDs are not retained and nothing replaces them', () => {
  const afterDelete = [{ id: 'doc-a' }, { id: 'doc-c' }]
  assert.deepEqual(reconcileSelection(['doc-b', 'missing', 'doc-c'], afterDelete), ['doc-c'])
  assert.deepEqual(reconcileSelection(['doc-b'], afterDelete), [])
  assert.deepEqual(reconcileSelection(['doc-a', 'doc-a'], library), ['doc-a'])
})

test('Ask is unavailable with an empty selection and explains why', () => {
  assert.deepEqual(getAskAvailability([], library), { canAsk: false, message: NO_SELECTION_MESSAGE })
  assert.equal(getAskAvailability(['missing'], library).canAsk, false)
  assert.equal(resolveAskScope([], library).length, 0)
  assert.equal(getAskAvailability(['doc-a'], library).canAsk, true)
  assert.match(NO_SELECTION_MESSAGE, /Select at least one document from Your Library/)
})

test('an Ask request cannot be built with an empty scope', () => {
  assert.throws(() => buildAskRequestBody('What is this?', [], 'session-1'), /Select at least one document/)
})

test('Ask sends exactly the selected document IDs', () => {
  const scope = resolveAskScope(['doc-c', 'doc-a'], library)
  const body = buildAskRequestBody('What is this?', scope, 'session-1')
  assert.deepEqual(body, { question: 'What is this?', document_ids: ['doc-c', 'doc-a'], top_k: 5, session_id: 'session-1' })
  assert.equal(body.document_ids.includes('doc-b'), false)
})

test('changing the selection changes the scope of the next Ask request', () => {
  let selection = toggleDocumentSelection(initialDocumentSelection(), 'doc-a')
  const first = buildAskRequestBody('Q1', resolveAskScope(selection, library), 's')
  selection = toggleDocumentSelection(toggleDocumentSelection(selection, 'doc-a'), 'doc-b')
  const second = buildAskRequestBody('Q2', resolveAskScope(selection, library), 's')
  assert.deepEqual(first.document_ids, ['doc-a'])
  assert.deepEqual(second.document_ids, ['doc-b'])
})
