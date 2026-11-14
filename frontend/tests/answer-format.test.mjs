import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildAnswerWithSources,
  buildCitationTarget,
  getFollowUpQuestions,
  parseAnswerSections,
} from '../src/lib/answer-format.ts'

const citation = {
  document_id: 'doc-1',
  document_name: 'Java Notes',
  page_number: 7,
  text: 'The program prints Error Complete.',
  available: true,
}

test('parses a direct answer, explanation, ordered steps, and code output', () => {
  const sections = parseAnswerSections(
    `Direct answer: Error Complete.
Explanation: finally runs after catch.
Execution steps:
1. Catch the exception.
2. Run finally.
Output:
\`\`\`text
Error Complete
\`\`\``,
  )

  assert.equal(sections.hasSections, true)
  assert.equal(sections.direct, 'Error Complete.')
  assert.equal(sections.explanation, 'finally runs after catch.')
  assert.equal(sections.steps, '1. Catch the exception.\n2. Run finally.')
  assert.equal(sections.output, 'Error Complete')
})

test('citation target opens the existing document route at its cited page', () => {
  assert.equal(
    buildCitationTarget(citation),
    '/library/doc-1?page=7&snippet=The%20program%20prints%20Error%20Complete.',
  )
  assert.equal(buildCitationTarget({ ...citation, available: false }), null)
})

test('copy-with-sources content includes each citation and passage', () => {
  const copied = buildAnswerWithSources('Direct answer: Error Complete.', [citation])

  assert.match(copied, /Direct answer: Error Complete\./)
  assert.match(copied, /\[Java Notes, p\.7\]/)
  assert.match(copied, /The program prints Error Complete\./)
})

test('follow-up suggestions are contextual questions and omitted without citations', () => {
  const suggestions = getFollowUpQuestions(
    'What is the Java program output?',
    'Direct answer: Error Complete.',
    [citation],
  )

  assert.equal(suggestions.length, 3)
  assert.match(suggestions[0], /Error Complete/)
  assert.match(suggestions[1], /Java Notes/)
  assert.match(suggestions[2], /execution in order/)
  assert.deepEqual(getFollowUpQuestions('What is the result?', 'No clear answer', []), [])
})

test('unstructured model output remains intact rather than being inferred into sections', () => {
  const answer = 'The source does not specify the result.'
  const sections = parseAnswerSections(answer)

  assert.equal(sections.hasSections, false)
  assert.equal(sections.direct, answer)
})
