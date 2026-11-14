import assert from 'node:assert/strict'
import test from 'node:test'

import {
  getIndexedComparisonDocuments,
  isValidComparisonSelection,
} from '../src/lib/comparison.ts'

const documents = [
  { id: 'doc-a', name: 'Research A', status: 'processed', chunk_count: 4 },
  { id: 'doc-b', name: 'Research B', status: 'processed', chunk_count: 2 },
  { id: 'doc-empty', name: 'No text', status: 'warning', chunk_count: 0 },
  { id: 'doc-deleted', name: 'Removed', status: 'deleted', chunk_count: 9 },
]

test('comparison choices include only available documents with indexed passages', () => {
  assert.deepEqual(getIndexedComparisonDocuments(documents).map((document) => document.id), ['doc-a', 'doc-b'])
})

test('comparison selection requires two distinct indexed documents', () => {
  assert.equal(isValidComparisonSelection('doc-a', 'doc-b', documents), true)
  assert.equal(isValidComparisonSelection('doc-a', 'doc-a', documents), false)
  assert.equal(isValidComparisonSelection('doc-a', '', documents), false)
  assert.equal(isValidComparisonSelection('doc-a', 'doc-empty', documents), false)
  assert.equal(isValidComparisonSelection('doc-a', 'doc-deleted', documents), false)
})
