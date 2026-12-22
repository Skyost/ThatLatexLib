import * as path from 'path'
import * as fs from 'fs'
import { getFileName } from '../utils/utils.js'
import { GenerateCommand, type CommandOptions } from './command.js'

/** Compile a LaTeX document with LuaLaTeX. */
export class LatexMkCommand extends GenerateCommand {
  constructor(options: CommandOptions = {}) {
    super('latexmk', options)
  }

  /** Keep relative inputs rooted in directory even when staging the output elsewhere. */
  override run(directory: string, texFile: string, clean = true, outputDirectory = directory): string | null {
    const base = path.resolve(outputDirectory, getFileName(texFile))
    try {
      this.execute(directory, ['-lualatex', ...this.outputArgs(directory, outputDirectory), texFile])
      if (clean) {
        this.clean(directory, texFile, outputDirectory)
      }
      return `${base}.pdf`
    }
    catch (error) {
      this.logger?.fatal(error)
      if (this.logger && fs.existsSync(`${base}.log`)) {
        this.logger.fatal(fs.readFileSync(`${base}.log`, 'utf8'))
      }
      return null
    }
  }

  /** Omit texFile only to explicitly clean the entire directory. */
  clean(directory: string, texFile?: string, outputDirectory = directory) {
    this.execute(directory, ['-quiet', '-c', ...this.outputArgs(directory, outputDirectory), ...(texFile ? [texFile] : [])])
  }

  private outputArgs(directory: string, outputDirectory: string): string[] {
    return path.resolve(directory) === path.resolve(outputDirectory) ? [] : [`-outdir=${path.resolve(outputDirectory)}`]
  }
}
