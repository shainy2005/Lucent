import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildAnswerExport,
  buildComparisonExport,
  buildOverviewExport,
  buildStudyExport,
  createPdfBytes,
  downloadExport,
  sanitizeExportFilename,
} from '../src/lib/export.ts'

const sourceA = {
  document_id: 'doc-a',
  document_name: 'Alpha [Guide].pdf',
  page_number: 4,
  text: 'Evidence *from* Alpha.',
  score: 0.9,
  citation: 'Alpha p.4',
  available: true,
}
const sourceB = {
  document_id: 'doc-b',
  document_name: 'Beta Guide.pdf',
  page_number: 9,
  text: 'Evidence from Beta.',
  score: 0.8,
  citation: 'Beta p.9',
  available: true,
}

test('overview Markdown contains all visible sections and source details with escaped special characters', () => {
  const markdown = buildOverviewExport({
    document_id: 'doc-a',
    document_name: 'Alpha [Guide].pdf',
    supported: true,
    message: '',
    brief_summary: 'Summary with *emphasis* and [brackets].',
    key_topics: [{ text: 'Topic #1', page_number: 4 }],
    important_concepts: [{ term: 'A_B', explanation: 'A concept with `code`.', page_number: 4 }],
    revision_takeaways: [{ text: 'Remember this!', page_number: 5 }],
    citations: [sourceA],
  })

  assert.match(markdown, /Document Overview/)
  assert.match(markdown, /Brief Summary/)
  assert.match(markdown, /Key Topics/)
  assert.match(markdown, /Important Concepts/)
  assert.match(markdown, /Revision Takeaways/)
  assert.match(markdown, /Topic \\#1/)
  assert.match(markdown, /A\\_B/)
  assert.ok(markdown.includes('Alpha \\[Guide\\]\\.pdf, p. 4'))
  assert.ok(markdown.includes('Evidence \\*from\\* Alpha\\.'))
})

test('Study Mode exports notes, MCQs, flashcards, and quizzes with citations and answer distinctions', () => {
  const notes = buildStudyExport({
    tool: 'smart-notes', supported: true, message: '', document_name: 'Alpha Guide',
    items: [{ heading: 'Core idea', content: 'Preserve the record.', page_number: 4 }],
  }, {}, false, { correct: 0, total: 0, answered: 0 })
  assert.match(notes, /Core idea/)
  assert.match(notes, /Preserve the record/)
  assert.match(notes, /Alpha Guide, p\. 4/)

  const mcq = buildStudyExport({
    tool: 'mcq', supported: true, message: '', document_name: 'Alpha Guide',
    items: [{
      question: 'What protects the record?', page_number: 4, correct_option_id: 'b',
      options: [{ id: 'a', text: 'A lock' }, { id: 'b', text: 'Encryption' }, { id: 'c', text: 'A label' }, { id: 'd', text: 'A list' }],
      explanation: 'The source describes encryption.',
    }],
  }, {}, false, { correct: 0, total: 1, answered: 0 })
  assert.match(mcq, /- a\. A lock/)
  assert.match(mcq, /Correct answer:\*\* Encryption/)
  assert.ok(mcq.includes('Explanation:** The source describes encryption\\.'))

  const cards = buildStudyExport({
    tool: 'flashcards', supported: true, message: '', document_name: 'Alpha Guide',
    items: [{ question: 'What protects it?', answer: 'Encryption.', page_number: 4 }],
  }, {}, false, { correct: 0, total: 0, answered: 0 })
  assert.ok(cards.includes('Front — Question:** What protects it?'))
  assert.ok(cards.includes('Back — Answer:** Encryption\\.'))

  const quiz = {
    tool: 'quiz', supported: true, message: '', document_name: 'Alpha Guide',
    items: [{
      question: 'What protects the record?', page_number: 4, correct_option_id: 'b',
      options: [{ id: 'a', text: 'A lock' }, { id: 'b', text: 'Encryption' }],
      explanation: 'The source names encryption.',
    }],
  }
  const unsubmitted = buildStudyExport(quiz, { 0: 'a' }, false, { correct: 0, total: 1, answered: 1 })
  assert.doesNotMatch(unsubmitted, /Quiz Score/)
  assert.match(unsubmitted, /Correct answer:\*\* Encryption/)
  assert.match(unsubmitted, /Your selected answer:\*\* A lock/)
  const submitted = buildStudyExport(quiz, { 0: 'a' }, true, { correct: 0, total: 1, answered: 1 })
  assert.match(submitted, /Score:\*\* 0 \/ 1 correct; 1 answered/)
})

test('comparison Markdown preserves both document identities and claim citations', () => {
  const markdown = buildComparisonExport({
    supported: true,
    message: '',
    document_a: { id: 'doc-a', name: 'Alpha Guide' },
    document_b: { id: 'doc-b', name: 'Beta Guide' },
    shared_topics: [{ text: 'Both explain records.', citations: [sourceA, sourceB] }],
    key_differences: [{ text: 'They use different methods.', citations: [sourceA, sourceB] }],
    unique_to_a: [{ text: 'Qualified Alpha topic.', citations: [sourceA] }],
    unique_to_b: [{ text: 'Qualified Beta topic.', citations: [sourceB] }],
    overall_takeaway: { text: 'They complement each other.', citations: [sourceA, sourceB] },
  })
  assert.match(markdown, /Document A:\*\* Alpha Guide/)
  assert.match(markdown, /Document B:\*\* Beta Guide/)
  assert.match(markdown, /Shared Topics/)
  assert.match(markdown, /Key Differences/)
  assert.match(markdown, /Unique to Document A/)
  assert.match(markdown, /Unique to Document B/)
  assert.match(markdown, /Overall Takeaway/)
  assert.ok(markdown.includes('Alpha \\[Guide\\]\\.pdf, p. 4'))
  assert.ok(markdown.includes('Beta Guide\\.pdf, p. 9'))
})

test('Ask answer export includes the displayed question, answer, and cited source passages', () => {
  const markdown = buildAnswerExport('What is the finding?', {
    answer: 'The answer is supported.',
    citations: [sourceA],
    evidence_summary: 'One source.',
    confidence: 'high',
    model_used: 'local',
    warnings: [],
  })
  assert.match(markdown, /What is the finding\?/)
  assert.ok(markdown.includes('The answer is supported\\.'))
  assert.ok(markdown.includes('Evidence \\*from\\* Alpha\\.'))
})

test('filename sanitation removes unsafe characters and appends the chosen extension', () => {
  assert.equal(sanitizeExportFilename('Alpha: Beta/Final?', 'md'), 'Alpha-Beta-Final.md')
  assert.equal(sanitizeExportFilename('Lucent Overview.pdf', 'md'), 'Lucent-Overview.md')
  assert.equal(sanitizeExportFilename('CON', 'pdf'), 'lucent-export.pdf')
  assert.equal(sanitizeExportFilename('   ', 'md'), 'lucent-export.md')
})

test('PDF output is a valid searchable text PDF, supports WinAnsi text, and paginates long exports', () => {
  const text = '# Export title\n\n## Evidence\n\nCafé and “quoted” text — selectable.';
  const pdf = new TextDecoder().decode(createPdfBytes(text))
  assert.ok(pdf.startsWith('%PDF-1.4'))
  assert.ok(pdf.endsWith('%%EOF\n'))
  assert.match(pdf, /\/BaseFont \/Helvetica/)
  assert.match(pdf, /436166E9/) // Café in WinAnsi hex
  assert.match(pdf, /71756F746564/) // searchable text is stored in text operators
  const xrefOffset = Number(pdf.match(/startxref\n(\d+)/)?.[1])
  assert.equal(pdf.slice(xrefOffset, xrefOffset + 4), 'xref')
  const xrefEntries = pdf.slice(xrefOffset).match(/xref\n0 (\d+)\n([\s\S]*?)trailer/)?.[2].trim().split('\n') || []
  for (const [index, entry] of xrefEntries.slice(1).entries()) {
    const objectOffset = Number(entry.slice(0, 10))
    assert.ok(pdf.slice(objectOffset).startsWith(`${index + 1} 0 obj\n`))
  }

  const longPdf = new TextDecoder().decode(createPdfBytes(`# Long export\n\n${'A readable searchable paragraph. '.repeat(400)}`))
  assert.match(longPdf, /\/Count (?:[2-9]|1\d+)/)
})

test('empty content and failed browser downloads return clear errors and clean resources', () => {
  assert.throws(() => buildStudyExport({
    tool: 'smart-notes', supported: false, message: '', items: [],
  }, {}, false, { correct: 0, total: 0, answered: 0 }), /no supported study content/i)
  assert.throws(() => createPdfBytes(' \n '), /no document content/i)
  assert.throws(() => downloadExport('', 'empty', 'md'), /no generated content/i)

  const link = { href: '', download: '', click() { throw new Error('simulated click failure') } }
  let removed = false
  let revoked = false
  assert.throws(() => downloadExport('A document.', 'report', 'md', {
    createObjectURL: () => 'blob:test',
    revokeObjectURL: (url) => { revoked = url === 'blob:test' },
    createLink: () => link,
    appendLink: () => undefined,
    removeLink: () => { removed = true },
  }), /download could not be started/i)
  assert.equal(link.download, 'report.md')
  assert.equal(removed, true)
  assert.equal(revoked, true)
})
