import { Download } from 'lucide-react'
import { downloadExport, type ExportFormat } from '../lib/export'
import { useFeedback } from '../ui/feedback'
import Button from '../ui/Button'

/** Markdown / PDF download buttons for any generated content. */
export default function ExportActions({
  filename,
  markdown,
  size = 'sm',
}: {
  filename: string
  markdown: string | (() => string)
  size?: 'sm' | 'md'
}) {
  const { toast } = useFeedback()

  function exportFile(format: ExportFormat) {
    try {
      const content = typeof markdown === 'function' ? markdown() : markdown
      downloadExport(content, filename, format)
      toast('success', `${format === 'md' ? 'Markdown' : 'PDF'} downloaded`)
    } catch (exportError) {
      toast('error', 'Export failed', exportError instanceof Error ? exportError.message : 'The download could not be created.')
    }
  }

  return (
    <div className="button-row" role="group" aria-label="Export">
      <Button variant="ghost" size={size} icon={<Download size={15} />} onClick={() => exportFile('md')}>Markdown</Button>
      <Button variant="ghost" size={size} icon={<Download size={15} />} onClick={() => exportFile('pdf')}>PDF</Button>
    </div>
  )
}
