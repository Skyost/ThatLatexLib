import * as fs from 'fs'
import * as path from 'path'
import { escapeRegExp, getFileName, isFile } from '../utils/utils.js'
import type { Checksums } from './checksums.js'
import { ChecksumsCalculator } from './calculator.js'

interface IncludeOptions {
  command?: string
  directories?: string[]
  extensions?: string[]
  excludes?: string[]
  hasIncludes?: boolean
  targetIsDirectory?: boolean
}

/** A LaTeX command that introduces a dependency. */
export class LatexIncludeCommand {
  command: string
  directories: string[]
  extensions: string[]
  excludes: string[]
  hasIncludes: boolean
  targetIsDirectory: boolean

  constructor(command: string, {
    directories = [],
    extensions = ['.tex'],
    excludes = [],
    hasIncludes = true,
    targetIsDirectory = false
  }: IncludeOptions = {}) {
    this.command = command
    this.directories = [...directories]
    this.extensions = [...extensions]
    this.excludes = [...excludes]
    this.hasIncludes = hasIncludes
    this.targetIsDirectory = targetIsDirectory
  }

  static get defaultLatexIncludeCommands(): LatexIncludeCommand[] {
    return [new LatexIncludeCommand('include'), new LatexIncludeCommand('input')]
  }

  static includeGraphics(directories: string[]): LatexIncludeCommand {
    return new LatexIncludeCommand('includegraphics', {
      directories,
      extensions: ['.pdf', '.svg', '.png', '.jpeg', '.jpg'],
      hasIncludes: false
    })
  }

  /** Scan the same source text for every configured command. */
  appendToChecksums(
    filePath: string,
    currentDirectory: string,
    calculator: LatexChecksumsCalculator,
    checksums: Checksums,
    content = fs.readFileSync(filePath, 'utf8'),
    graphicsDirectories: string[] = []
  ) {
    const pattern = new RegExp(`\\\\${escapeRegExp(this.command)}\\s*(?:\\[[^\\]]*]\\s*)?{([^{}]+)}`, 'g')
    const directories = new Set([
      path.resolve(currentDirectory),
      ...this.directories.map(dir => path.resolve(currentDirectory, dir)),
      ...(this.command === 'includegraphics' ? graphicsDirectories : []),
      path.dirname(path.resolve(filePath))
    ])
    for (const match of content.matchAll(pattern)) {
      const file = match[1].trim()
      const key = `${this.command}:${file}`
      if (!file || this.excludes.includes(file) || key in checksums) {
        continue
      }
      const target = this.resolveTarget(file, directories)
      if (target) {
        checksums[key] = this.targetIsDirectory
          ? this.directoryChecksums(target, currentDirectory, calculator)
          : this.checksum(target, currentDirectory, calculator)
      }
    }
  }

  private resolveTarget(file: string, directories: Set<string>): string | undefined {
    const extensions = this.targetIsDirectory ? [''] : ['', ...this.extensions]
    for (const directory of directories) {
      const base = path.resolve(directory, file)
      for (const extension of extensions) {
        const candidate = base + extension
        if (this.targetIsDirectory ? fs.statSync(candidate, { throwIfNoEntry: false })?.isDirectory() : isFile(candidate)) {
          return candidate
        }
      }
    }
  }

  private directoryChecksums(directory: string, root: string, calculator: LatexChecksumsCalculator): Checksums {
    const result: Checksums = {}
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isFile()) {
        result[`sub:${entry.name}`] = this.checksum(path.join(directory, entry.name), root, calculator)
      }
    }
    return result
  }

  private checksum(file: string, root: string, calculator: LatexChecksumsCalculator): string | Checksums {
    return this.hasIncludes ? calculator.calculateFileChecksums(file, root) : calculator.calculateBinaryChecksum(file)
  }
}

interface Source {
  content: string
  checksum: string
}

/** Calculates checksums for a LaTeX file and its dependencies. */
export class LatexChecksumsCalculator extends ChecksumsCalculator {
  latexIncludeCommands: LatexIncludeCommand[]
  private readonly activeFiles = new Set<string>()
  private readonly sources = new Map<string, Source>()
  private readonly binaryChecksums = new Map<string, string>()
  private graphicsDirectories: string[] = []

  constructor({
    latexIncludeCommands = [...LatexIncludeCommand.defaultLatexIncludeCommands, LatexIncludeCommand.includeGraphics([])]
  }: { latexIncludeCommands?: LatexIncludeCommand[] } = {}) {
    super()
    this.latexIncludeCommands = [...latexIncludeCommands]
  }

  /** Memoize file contents only for this traversal. Cycles depend on the current branch. */
  override calculateFileChecksums(filePath: string, currentDirectory: string | null = null): Checksums {
    const file = path.resolve(filePath)
    if (this.activeFiles.has(file)) {
      return {}
    }
    this.activeFiles.add(file)
    const previousDirectories = this.graphicsDirectories
    try {
      const root = path.resolve(currentDirectory ?? path.dirname(file))
      const { content, checksum } = this.readSource(file)
      const graphics = content.match(/\\graphicspath\s*{((?:\s*{[^{}]*}\s*)+)}/)
      if (graphics) {
        this.graphicsDirectories = Array.from(graphics[1].matchAll(/{([^{}]+)}/g), m => path.resolve(root, m[1]))
      }
      const result: Checksums = { [`file:${getFileName(file)}`]: checksum }
      for (const command of this.latexIncludeCommands) {
        command.appendToChecksums(file, root, this, result, content, this.graphicsDirectories)
      }
      return result
    }
    finally {
      this.graphicsDirectories = previousDirectories
      this.activeFiles.delete(file)
      if (!this.activeFiles.size) {
        this.sources.clear()
        this.binaryChecksums.clear()
      }
    }
  }

  calculateBinaryChecksum(filePath: string): string {
    const cached = this.binaryChecksums.get(filePath)
    if (cached) {
      return cached
    }
    const checksum = this.generateChecksum(fs.readFileSync(filePath))
    if (this.activeFiles.size) {
      this.binaryChecksums.set(filePath, checksum)
    }
    return checksum
  }

  private readSource(file: string): Source {
    const cached = this.sources.get(file)
    if (cached) {
      return cached
    }
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n')
    const source = {
      content: text.replace(/(?<!\\)%[^\n]*/g, ''),
      checksum: this.generateChecksum(text)
    }
    this.sources.set(file, source)
    return source
  }
}
