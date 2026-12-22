import * as path from 'path'
import { getFileName } from '../utils/utils.js'
import { GenerateCommand, type CommandOptions } from './command.js'

export class PdfToCairoCommand extends GenerateCommand {
  constructor(options: CommandOptions = {}) {
    super('pdftocairo', options)
  }

  /** Convert a PDF to SVG, replacing any previous output. */
  override run(directory: string, pdfFile: string): string | null {
    const svgFile = `${getFileName(pdfFile)}.svg`
    try {
      this.execute(directory, ['-svg', pdfFile, svgFile])
      return path.resolve(directory, svgFile)
    }
    catch (error) {
      this.logger?.fatal(error)
      return null
    }
  }
}
