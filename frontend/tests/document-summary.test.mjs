import assert from 'node:assert/strict'
import test from 'node:test'

import { getSummaryPresentation } from '../src/lib/summary-view.ts'

test('summary display presents one overview and removes repeated supporting text', () => {
  const display = getSummaryPresentation({
    document_id: 'doc-1',
    overview: 'Rainfall feeds the watershed. This raises river levels downstream.',
    key_points: [
      'Rainfall feeds the watershed.',
      'Monitoring stations record downstream levels [p.4].',
    ],
    findings: 'Rainfall feeds the watershed. This raises river levels downstream.',
    citations: [],
    is_partial: false,
    coverage_note: '',
    model_used: 'test',
    cached: false,
  })

  assert.equal(display.overview, 'Rainfall feeds the watershed. This raises river levels downstream.')
  assert.deepEqual(display.keyPoints, ['Monitoring stations record downstream levels [p.4].'])
  assert.equal(Object.hasOwn(display, 'findings'), false)
})
