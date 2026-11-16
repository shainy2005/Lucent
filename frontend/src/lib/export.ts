import type { ComparisonClaim, DocumentComparisonResult } from './comparison'
import type { CitationItem, DocumentOverviewResult, QuestionResult } from './types'
import type { StudyResult } from './study'

export type ExportFormat = 'md' | 'pdf'

export interface QuizScore {
  correct: number
  total: number
  answered: number
}

export interface ExportDownloadLink {
  href: string
  download: string
  click(): void
}

export interface ExportDownloadEnvironment {
  createObjectURL(blob: Blob): string
  revokeObjectURL(url: string): void
  createLink(): ExportDownloadLink
  appendLink(link: ExportDownloadLink): void
  removeLink(link: ExportDownloadLink): void
}

const defaultDownloadEnvironment: ExportDownloadEnvironment = {
  createObjectURL: (blob) => URL.createObjectURL(blob),
  revokeObjectURL: (url) => window.setTimeout(() => URL.revokeObjectURL(url), 1000),
  createLink: () => document.createElement('a'),
  appendLink: (link) => document.body.appendChild(link as HTMLAnchorElement),
  removeLink: (link) => (link as HTMLAnchorElement).remove(),
}

function escapeMarkdown(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/([`*_{}\[\]<>#+\-.!|])/g, '\\$1')
    .replace(/\r?\n/g, '  \n')
}

function nonEmpty(value: string | undefined | null, label: string): string {
  if (!value?.trim()) throw new Error(`There is no ${label} content to export.`)
  return value.trim()
}

function citationLine(citation: Pick<CitationItem, 'document_name' | 'page_number'>): string {
  return `- ${escapeMarkdown(citation.document_name)}, p. ${citation.page_number}`
}

function pageCitation(documentName: string, pageNumber: number): string {
  return `Source: ${escapeMarkdown(documentName)}, p. ${pageNumber}`
}

function citationSection(citations: CitationItem[], includePassages: boolean): string[] {
  if (!citations.length) return ['No source citations were provided.']
  return citations.flatMap((citation) => includePassages
    ? [
      citationLine(citation),
      '',
      `  > ${escapeMarkdown(citation.text)}`,
      '',
    ]
    : [citationLine(citation)])
}

export function buildOverviewMarkdown(overview: DocumentOverviewResult): string {
  if (!overview.supported) throw new Error('There is no supported document overview to export.')
  const documentName = escapeMarkdown(overview.document_name)
  const topics = overview.key_topics.map((item) => `- ${escapeMarkdown(item.text)} (${pageCitation(overview.document_name, item.page_number)})`)
  const concepts = overview.important_concepts.map((item) => (
    `- **${escapeMarkdown(item.term)}:** ${escapeMarkdown(item.explanation)} (${pageCitation(overview.document_name, item.page_number)})`
  ))
  const takeaways = overview.revision_takeaways.map((item) => (
    `- ${escapeMarkdown(item.text)} (${pageCitation(overview.document_name, item.page_number)})`
  ))
  return [
    `# Document Overview: ${documentName}`,
    '',
    '## Brief Summary',
    '',
    escapeMarkdown(nonEmpty(overview.brief_summary, 'overview summary')),
    '',
    '## Key Topics',
    '',
    ...(topics.length ? topics : ['No key topics were provided.']),
    '',
    '## Important Concepts',
    '',
    ...(concepts.length ? concepts : ['No important concepts were provided.']),
    '',
    '## Revision Takeaways',
    '',
    ...(takeaways.length ? takeaways : ['No revision takeaways were provided.']),
    '',
    '## Sources',
    '',
    ...citationSection(overview.citations, true),
  ].join('\n').trim() + '\n'
}

function selectedOptionText(item: StudyResult['items'][number], optionId: string | undefined): string {
  if (!optionId) return 'No answer selected'
  return item.options?.find((option) => option.id === optionId)?.text ?? 'No valid answer selected'
}

export function buildStudyMarkdown(
  result: StudyResult,
  selections: Record<number, string>,
  submitted: boolean,
  score: QuizScore,
): string {
  if (!result.supported) throw new Error('There is no supported study content to export.')
  if (!result.items.length) throw new Error('There is no generated study content to export.')
  const documentName = result.document_name || 'Selected document'
  const title = result.tool === 'smart-notes' ? 'Smart Notes'
    : result.tool === 'mcq' ? 'Multiple-Choice Questions'
      : result.tool === 'flashcards' ? 'Flashcards'
        : 'Practice Quiz'
  const body: string[] = [`# ${title}`, '', `Document: ${escapeMarkdown(documentName)}`, '']

  if (result.tool === 'smart-notes') {
    result.items.forEach((item, index) => {
      body.push(`## ${escapeMarkdown(item.heading?.trim() || `Note ${index + 1}`)}`, '', escapeMarkdown(nonEmpty(item.content, 'study note')), '', pageCitation(documentName, item.page_number), '')
    })
  } else if (result.tool === 'flashcards') {
    result.items.forEach((item, index) => {
      body.push(
        `## Card ${index + 1}`,
        '',
        `**Front — Question:** ${escapeMarkdown(nonEmpty(item.question, 'flashcard question'))}`,
        '',
        `**Back — Answer:** ${escapeMarkdown(nonEmpty(item.answer, 'flashcard answer'))}`,
        '',
        pageCitation(documentName, item.page_number),
        '',
      )
    })
  } else {
    if (result.tool === 'quiz' && submitted) {
      body.push('## Quiz Score', '', `**Score:** ${score.correct} / ${score.total} correct; ${score.answered} answered.`, '')
    }
    result.items.forEach((item, index) => {
      body.push(`## Question ${index + 1}`, '', escapeMarkdown(nonEmpty(item.question, 'question')), '', '### Answer Choices', '')
      for (const option of item.options || []) {
        body.push(`- ${escapeMarkdown(option.id)}. ${escapeMarkdown(option.text)}`)
      }
      const correct = item.options?.find((option) => option.id === item.correct_option_id)?.text
      if (correct) body.push('', `**Correct answer:** ${escapeMarkdown(correct)}`)
      if (result.tool === 'quiz') {
        body.push(`**Your selected answer:** ${escapeMarkdown(selectedOptionText(item, selections[index]))}`)
      }
      if (item.explanation?.trim()) body.push('', `**Explanation:** ${escapeMarkdown(item.explanation)}`)
      body.push('', pageCitation(documentName, item.page_number), '')
    })
  }
  return body.join('\n').trim() + '\n'
}

function appendClaimSection(lines: string[], title: string, claims: ComparisonClaim[]): void {
  lines.push(`## ${title}`, '')
  if (!claims.length) {
    lines.push('No supported claims were provided.', '')
    return
  }
  claims.forEach((claim) => {
    lines.push(`- ${escapeMarkdown(claim.text)}`)
    for (const citation of claim.citations) lines.push(`  - ${citationLine(citation).slice(2)}`)
    lines.push('')
  })
}

export function buildComparisonMarkdown(comparison: DocumentComparisonResult): string {
  if (!comparison.supported) throw new Error('There is no supported document comparison to export.')
  const lines = [
    '# Document Comparison',
    '',
    `- **Document A:** ${escapeMarkdown(comparison.document_a.name)}`,
    `- **Document B:** ${escapeMarkdown(comparison.document_b.name)}`,
    '',
  ]
  appendClaimSection(lines, 'Shared Topics', comparison.shared_topics)
  appendClaimSection(lines, 'Key Differences', comparison.key_differences)
  appendClaimSection(lines, `Unique to Document A — ${comparison.document_a.name}`, comparison.unique_to_a)
  appendClaimSection(lines, `Unique to Document B — ${comparison.document_b.name}`, comparison.unique_to_b)
  lines.push('## Overall Takeaway', '')
  if (comparison.overall_takeaway) {
    lines.push(escapeMarkdown(comparison.overall_takeaway.text), '')
    for (const citation of comparison.overall_takeaway.citations) lines.push(citationLine(citation))
  } else {
    lines.push('No supported overall takeaway was provided.')
  }
  return lines.join('\n').trim() + '\n'
}

export function buildAskMarkdown(question: string, result: QuestionResult): string {
  nonEmpty(result.answer, 'answer')
  const lines = [
    '# Lucent Answer',
    '',
    '## Question',
    '',
    escapeMarkdown(question || 'Question unavailable'),
    '',
    '## Answer',
    '',
    escapeMarkdown(result.answer),
    '',
    '## Sources',
    '',
    ...citationSection(result.citations, true),
  ]
  return lines.join('\n').trim() + '\n'
}

export function sanitizeExportFilename(baseName: string, format: ExportFormat): string {
  const withoutExistingExtension = baseName.replace(/\.(?:md|pdf)$/i, '')
  const normalized = withoutExistingExtension.normalize('NFKC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.\-]+|[.\-]+$/g, '')
    .slice(0, 100)
  const safeBase = normalized && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(normalized)
    ? normalized
    : 'lucent-export'
  return `${safeBase}.${format}`
}

interface PdfLine {
  text: string
  fontSize: number
  bold: boolean
  indent: number
  gapBefore: number
}

const winAnsiOverrides: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87,
  'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91,
  '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98,
  '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
}

function toWinAnsiHex(value: string): string {
  return Array.from(value, (character) => {
    const code = character.codePointAt(0) ?? 0x3f
    const byte = winAnsiOverrides[character] ?? (code >= 0x20 && code <= 0xff ? code : 0x3f)
    return byte.toString(16).padStart(2, '0')
  }).join('').toUpperCase()
}

function plainMarkdownLine(line: string): { text: string; fontSize: number; bold: boolean; indent: number; gapBefore: number } | null {
  if (!line.trim()) return { text: '', fontSize: 10, bold: false, indent: 0, gapBefore: 3 }
  const heading = line.match(/^(#{1,3})\s+(.*)$/)
  if (heading) return {
    text: heading[2].replace(/\\([\\`*_{}\[\]<>#+\-.!|])/g, '$1'),
    fontSize: heading[1].length === 1 ? 18 : heading[1].length === 2 ? 14 : 11,
    bold: true,
    indent: 0,
    gapBefore: 9,
  }
  const list = line.match(/^(\s*)[-*+]\s+(.*)$/)
  const numberedList = line.match(/^(\s*\d+[.)])\s+(.*)$/)
  let text = line
  let indent = 0
  if (list) {
    text = `• ${list[2]}`
    indent = list[1].length ? 20 : 10
  } else if (numberedList) {
    text = `${numberedList[1]} ${numberedList[2]}`
    indent = 10
  } else if (/^\s*>/.test(line)) {
    text = line.replace(/^\s*>\s?/, '')
    indent = 10
  }
  text = text
    .replace(/\\([\\`*_{}\[\]<>#+\-.!|])/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_~]/g, '')
  return { text, fontSize: 10, bold: false, indent, gapBefore: 0 }
}

function wrapPdfLine(line: PdfLine, maxChars = 96): PdfLine[] {
  if (!line.text) return [line]
  const available = Math.max(20, maxChars - Math.floor(line.indent / 5))
  const words = line.text.split(/\s+/)
  const wrapped: PdfLine[] = []
  let current = ''
  for (const word of words) {
    const parts = word.length > available
      ? word.match(new RegExp(`.{1,${available}}`, 'gu')) || [word]
      : [word]
    for (const part of parts) {
      if (current && `${current} ${part}`.length > available) {
        wrapped.push({ ...line, text: current, gapBefore: wrapped.length ? 0 : line.gapBefore })
        current = part
      } else {
        current = current ? `${current} ${part}` : part
      }
    }
  }
  if (current) wrapped.push({ ...line, text: current, gapBefore: wrapped.length ? 0 : line.gapBefore })
  return wrapped
}

function linesFromMarkdown(markdown: string): PdfLine[] {
  return markdown.split(/\r?\n/)
    .map(plainMarkdownLine)
    .filter((line): line is PdfLine => line !== null)
    .flatMap(wrapPdfLine)
}

function pdfPageContent(lines: PdfLine[]): string {
  let y = 792
  const drawing: string[] = []
  for (const line of lines) {
    y -= line.gapBefore
    if (line.text) {
      const font = line.bold ? 'F2' : 'F1'
      drawing.push(`BT /${font} ${line.fontSize} Tf 50 ${y} Td <${toWinAnsiHex(line.text)}> Tj ET`)
    }
    y -= line.fontSize + 4
  }
  return drawing.join('\n')
}

export function createPdfBytes(markdown: string): ArrayBuffer {
  nonEmpty(markdown, 'document')
  const lines = linesFromMarkdown(markdown)
  if (!lines.some((line) => line.text.trim())) throw new Error('There is no readable content to export.')
  const pages: PdfLine[][] = []
  let currentPage: PdfLine[] = []
  let pageHeightUsed = 0
  for (const line of lines) {
    const lineHeight = line.gapBefore + line.fontSize + 4
    if (currentPage.length && pageHeightUsed + lineHeight > 740) {
      pages.push(currentPage)
      currentPage = []
      pageHeightUsed = 0
    }
    currentPage.push(line)
    pageHeightUsed += lineHeight
  }
  if (currentPage.length) pages.push(currentPage)

  const objects: string[] = []
  const putObject = (id: number, contents: string) => { objects[id] = `${id} 0 obj\n${contents}\nendobj\n` }
  putObject(1, '<< /Type /Catalog /Pages 2 0 R >>')
  putObject(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  putObject(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  const pageIds: number[] = []
  pages.forEach((page, index) => {
    const pageId = 5 + index * 2
    const streamId = pageId + 1
    const content = pdfPageContent(page)
    pageIds.push(pageId)
    putObject(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${streamId} 0 R >>`)
    putObject(streamId, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  })
  putObject(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`)

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = pdf.length
    pdf += objects[id]
  }
  const xrefOffset = pdf.length
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`
  for (let id = 1; id < objects.length; id++) {
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return new TextEncoder().encode(pdf).buffer
}

export function downloadExport(
  content: string,
  baseName: string,
  format: ExportFormat,
  environment: ExportDownloadEnvironment = defaultDownloadEnvironment,
): void {
  nonEmpty(content, 'generated')
  const blob = format === 'md'
    ? new Blob([content], { type: 'text/markdown;charset=utf-8' })
    : new Blob([createPdfBytes(content)], { type: 'application/pdf' })
  const filename = sanitizeExportFilename(baseName, format)
  const url = environment.createObjectURL(blob)
  let link: ExportDownloadLink | undefined
  try {
    link = environment.createLink()
    link.href = url
    link.download = filename
    environment.appendLink(link)
    link.click()
  } catch (error) {
    throw new Error('The download could not be started. Please try again.', { cause: error })
  } finally {
    try {
      if (link) environment.removeLink(link)
    } finally {
      environment.revokeObjectURL(url)
    }
  }
}

export interface SummaryExportInput {
  documentName: string
  title: string
  paragraphs: string[]
  sections: Array<{ heading: string; points: string[]; pages: number[] }>
  terms: Array<{ term: string; definition: string }>
  sources: CitationItem[]
  status: 'complete' | 'partial'
  coverageNote: string
  instructions: string
}

export function buildSummaryMarkdown(summary: SummaryExportInput): string {
  if (!summary.paragraphs.join('').trim()) throw new Error('There is no summary content to export.')
  const lines = [
    `# ${escapeMarkdown(summary.title)}`,
    '',
    `Document: ${escapeMarkdown(summary.documentName)}`,
    ...(summary.instructions ? ['', `Summary request: ${escapeMarkdown(summary.instructions)}`] : []),
    ...(summary.status === 'partial' ? ['', `**Partial summary.** ${escapeMarkdown(summary.coverageNote)}`] : []),
    '',
    '## Summary',
    '',
    ...summary.paragraphs.flatMap((paragraph) => [escapeMarkdown(paragraph), '']),
  ]
  for (const section of summary.sections) {
    lines.push(`## ${escapeMarkdown(section.heading)}`, '')
    for (const point of section.points) lines.push(`- ${escapeMarkdown(point)}`)
    lines.push('')
  }
  if (summary.terms.length) {
    lines.push('## Important Terms', '')
    for (const term of summary.terms) lines.push(`- **${escapeMarkdown(term.term)}:** ${escapeMarkdown(term.definition)}`)
    lines.push('')
  }
  lines.push('## Sources', '', ...citationSection(summary.sources, false))
  return lines.join('\n').trim() + '\n'
}

export function buildOverviewExport(overview: DocumentOverviewResult): string {
  return buildOverviewMarkdown(overview)
}

export function buildStudyExport(
  result: StudyResult,
  selections: Record<number, string>,
  submitted: boolean,
  score: QuizScore,
): string {
  return buildStudyMarkdown(result, selections, submitted, score)
}

export function buildComparisonExport(comparison: DocumentComparisonResult): string {
  return buildComparisonMarkdown(comparison)
}

export function buildAnswerExport(question: string, result: QuestionResult): string {
  return buildAskMarkdown(question, result)
}
