import { spawn } from 'child_process'
import { once } from 'events'
import type { Writable } from 'stream'
import { pipeline } from 'stream/promises'
import { GenerateCommand, type CommandOptions } from './command.js'

export class PandocCommand extends GenerateCommand {
  header: string
  additionalArguments: string[]

  constructor({
    header = '',
    additionalArguments = [],
    ...options
  }: CommandOptions & {
    header?: string
    additionalArguments?: string[]
  } = {}) {
    super('pandoc', options)
    this.header = header ? header + '\n' : ''
    this.additionalArguments = additionalArguments
  }

  private get args(): string[] {
    return [
      '-f', 'latex-auto_identifiers',
      '-t', 'html',
      '--gladtex',
      '--html-q-tags',
      ...this.additionalArguments
    ]
  }

  /** Convert LaTeX content into HTML. */
  override run(directory: string, content: string): string | null {
    try {
      return this.execute(directory, this.args, this.header + content)
    }
    catch (error) {
      this.logger?.fatal(error)
      return null
    }
  }

  /** Stream raw Pandoc HTML to a writable destination. Rejects on conversion or I/O errors. */
  async runToStream(directory: string, content: string, output: Writable): Promise<void> {
    const child = spawn(this.commandName, this.args, { cwd: directory })
    let diagnostics = ''
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      diagnostics = (diagnostics + chunk).slice(-8192)
    })
    try {
      const [[status, signal]] = await Promise.all([
        once(child, 'close'),
        pipeline([this.header, content], child.stdin),
        pipeline(child.stdout, output)
      ])
      if (status !== 0) {
        throw new Error(diagnostics.trim() || `${this.commandName}: ${signal ?? status}`)
      }
    }
    finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill()
      }
    }
  }
}
