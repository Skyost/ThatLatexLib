import { spawnSync } from 'child_process'
import { consola, type ConsolaInstance } from 'consola'

export interface CommandOptions {
  printLogs?: boolean
  /** Maximum captured bytes per output stream. Defaults to 16 MiB. */
  maxBuffer?: number
}

export abstract class GenerateCommand {
  commandName: string
  logger: ConsolaInstance | null
  maxBuffer: number

  protected constructor(commandName: string, { printLogs = true, maxBuffer = 16 * 1024 * 1024 }: CommandOptions = {}) {
    this.commandName = commandName
    this.logger = printLogs ? consola.withTag(commandName) : null
    this.maxBuffer = maxBuffer
  }

  protected execute(directory: string, args: string[], input?: string): string {
    const result = spawnSync(this.commandName, args, {
      cwd: directory,
      encoding: 'utf8',
      maxBuffer: this.maxBuffer,
      input
    })
    if (result.error) {
      throw result.error
    }
    if (result.status !== 0) {
      const reason = result.stderr?.trim() || result.stdout?.trim() || result.signal || `status ${result.status}`
      throw new Error(`${this.commandName}: ${reason}`)
    }
    return result.stdout
  }

  /** Returns the conversion result, or null on failure. */
  abstract run(directory: string, argument: string): string | null
}
