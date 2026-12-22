import { getFileName, isFile } from '../utils/utils.js'
import * as path from 'path'
import * as fs from 'fs'
import { LatexMkCommand } from '../commands/index.js'
import { LatexGenerator } from './generator.js'
import { GenerateResult } from './result.js'

/**
 * The checksums file extension.
 */
const checksumsExtension = '.checksums'

/**
 * Class for the result of PDF generation.
 */
export class PdfGenerateResult extends GenerateResult {
  /**
   * Path to verified checksums, or `null` when unavailable.
   */
  checksumsFilePath: string | null

  /**
   * Creates a new `PdfGenerateResult` instance.
   *
   * @param builtFilePath Path to the generated file or `null` if generation fails.
   * @param wasCached Indicates whether the file was retrieved from the cache.
   * @param checksumsFilePath Path to verified checksums, or `null` when unavailable.
   */
  constructor(
    {
      builtFilePath = null,
      wasCached = false,
      checksumsFilePath = null
    }: {
      builtFilePath?: string | null
      wasCached?: boolean
      checksumsFilePath?: string | null
    } = {}
  ) {
    super({ builtFilePath, wasCached })
    this.checksumsFilePath = checksumsFilePath
  }
}

/**
 * Class for caching information.
 */
export interface CacheResult {
  /**
   * Indicates whether the file and its checksums are fully cached.
   */
  isFullyCached: boolean
  /**
   * Checksums of the file and its dependencies.
   */
  checksums: string
  /**
   * Path to the cached PDF file.
   */
  cachedPdfFilePath: string
  /**
   * Path to the cached checksums file.
   */
  cachedChecksumsFilePath: string
}

/**
 * Generates a PDF from a Latex file.
 */
export class PdfGenerator extends LatexGenerator {
  /** Compile alongside the source, optionally resolving relative inputs from a different directory. */
  override generate(
    filePath: string,
    cacheDirectoryPath: string | null = null,
    cachedFileName: string | null = null,
    workingDirectory = path.dirname(filePath)
  ): PdfGenerateResult {
    const directory = path.dirname(filePath)
    const base = path.resolve(directory, getFileName(filePath))
    const pdf = `${base}.pdf`
    const metadata = base + checksumsExtension

    // Keeping an existing PDF is independent of whether it is a verified cache hit.
    if (!this.generateIfExists && isFile(pdf)) {
      return this.existingPdf(filePath, workingDirectory, pdf, metadata)
    }
    const cache = cacheDirectoryPath
      ? this.getCacheInfo(filePath, cacheDirectoryPath, cachedFileName, workingDirectory)
      : null
    if (cache?.isFullyCached) {
      return this.restorePdf(cache, pdf, metadata)
    }
    return this.compile(filePath, workingDirectory, metadata, cache?.checksums)
  }

  private restorePdf(cache: CacheResult, pdf: string, metadata: string): PdfGenerateResult {
    if (cache.cachedPdfFilePath !== pdf) {
      fs.copyFileSync(cache.cachedPdfFilePath, pdf)
      fs.copyFileSync(cache.cachedChecksumsFilePath, metadata)
    }
    return new PdfGenerateResult({ builtFilePath: pdf, wasCached: true, checksumsFilePath: metadata })
  }

  private existingPdf(file: string, root: string, pdf: string, metadata: string): PdfGenerateResult {
    const verified = isFile(metadata) && isFile(file) && this.getCacheInfo(file, path.dirname(pdf), null, root).isFullyCached
    return new PdfGenerateResult({
      builtFilePath: pdf,
      wasCached: verified,
      checksumsFilePath: verified ? metadata : null
    })
  }

  private compile(file: string, root: string, metadata: string, checksums?: string): PdfGenerateResult {
    const directory = path.dirname(file)
    const input = path.resolve(directory) === path.resolve(root) ? path.basename(file) : path.resolve(file)
    const result = new LatexMkCommand().run(root, input, this.clean, directory)
    if (!result || !isFile(result)) {
      return new PdfGenerateResult()
    }
    fs.writeFileSync(metadata, checksums ?? JSON.stringify(this.checksumsCalculator.calculateFileChecksums(file, root)))
    return new PdfGenerateResult({ builtFilePath: result, checksumsFilePath: metadata })
  }

  /** Compare the requested source and dependencies with a previous build. */
  getCacheInfo(
    texFilePath: string,
    cacheDirectoryPath: string,
    cachedFileName: string | null = null,
    workingDirectory = path.dirname(texFilePath)
  ): CacheResult {
    const fileName = cachedFileName ?? getFileName(texFilePath)
    const checksums = JSON.stringify(this.checksumsCalculator.calculateFileChecksums(texFilePath, workingDirectory))
    const cachedPdfFilePath = path.resolve(cacheDirectoryPath, `${fileName}.pdf`)
    const cachedChecksumsFilePath = path.resolve(cacheDirectoryPath, fileName + checksumsExtension)
    const isFullyCached = isFile(cachedPdfFilePath) && isFile(cachedChecksumsFilePath)
      && checksums === fs.readFileSync(cachedChecksumsFilePath, 'utf8')
    return { isFullyCached, checksums, cachedPdfFilePath, cachedChecksumsFilePath }
  }
}
