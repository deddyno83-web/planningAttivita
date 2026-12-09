import { buildExportSheets, exportFileName, toWorkbook, type ExportOptions, type ExportSheet } from './export'
import type { Dataset } from './types'

/** Genera e scarica un vero file .xlsx nel browser. */
export async function downloadXlsx(prefix: string, ds: Dataset, opts: ExportOptions): Promise<void> {
  const sheets = buildExportSheets(ds, opts)
  // caricata solo al momento dell'esportazione (bundle iniziale più leggero)
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  await writeXlsxFile(toWorkbook(sheets) as never).toFile(exportFileName(prefix, opts.today))
}

/** Scarica fogli già pronti (es. il report personale). */
export async function downloadSheets(prefix: string, today: string, sheets: ExportSheet[]): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  await writeXlsxFile(toWorkbook(sheets) as never).toFile(exportFileName(prefix, today))
}
