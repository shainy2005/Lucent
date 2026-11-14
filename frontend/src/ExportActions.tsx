import { useState } from 'react'
import { Download } from 'lucide-react'
import { downloadExport, type ExportFormat } from './lib/export'

export default function ExportActions({
  filename,
  markdown,
}: {
  filename: string
  markdown: string | (() => string)
}) {
  const [error, setError] = useState('')

  function exportFile(format: ExportFormat) {
    try {
      const content = typeof markdown === 'function' ? markdown() : markdown
      downloadExport(content, filename, format)
      setError('')
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'The download could not be created.')
    }
  }

  return (
    <div className="export-actions-wrap">
      <div className="export-actions" role="group" aria-label="Export generated content">
        <button className="secondary-button" type="button" onClick={() => exportFile('md')}>
          <Download size={16} /> Download Markdown
        </button>
        <button className="secondary-button" type="button" onClick={() => exportFile('pdf')}>
          <Download size={16} /> Download PDF
        </button>
      </div>
      {error ? <p className="export-error" role="alert">{error}</p> : null}
    </div>
  )
}
