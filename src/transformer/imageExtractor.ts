import * as path from 'path'
import * as fs from 'fs'
import { createHash } from 'crypto'
import { pathToFileURL } from 'url'
import { escapeRegExp, getFileName, isFile } from '../utils/utils.js'
import { consola, type ConsolaInstance } from 'consola'
import { SvgGenerator } from '../generators/index.js'

/**
 * Allows to extract images from a Latex file.
 */
export abstract class LatexImageExtractor {
  /**
   * The image type to extract (eg. `tikzpicture`).
   */
  imageType: string

  /**
   * The SVG generator instance.
   */
  svgGenerator: SvgGenerator

  /**
   * The logger.
   */
  logger: ConsolaInstance | null

  /**
   * Creates a new `LatexImageExtractor` instance.
   *
   * @param {string} imageType The image type to extract (eg. `tikzpicture`).
   * @param {SvgGenerator} svgGenerator The SVG generator instance.
   * @param printLogs Whether to print logs.
   */
  protected constructor(
    imageType: string,
    {
      svgGenerator = new SvgGenerator(),
      printLogs = true
    }: {
      svgGenerator?: SvgGenerator
      printLogs?: boolean
    } = {}
  ) {
    this.imageType = imageType
    this.svgGenerator = svgGenerator
    this.logger = printLogs ? consola.withTag('imageExtractor') : null
  }

  /**
   * Extract images from LaTeX content and replace them with HTML-friendly references.
   *
   * @param {string} latexContent The content of the LaTeX file.
   * @param {string} texFilePath The absolute path of the LaTeX file.
   * @returns {string} The modified LaTeX content with HTML-friendly image references.
   */
  extractImages(
    latexContent: string,
    texFilePath: string
  ): string {
    const type = escapeRegExp(this.imageType)
    const pattern = new RegExp(`\\\\begin{${type}}.*?\\\\end{${type}}`, 'gs')
    let index = 0
    let extracted = 0
    const result = latexContent.replace(pattern, (block) => {
      const file = this.extractImage(texFilePath, this.getExtractedImageFilename(index++), block)
      if (!file) {
        return block
      }
      extracted++
      const url = pathToFileURL(file).href.replaceAll('%', '\\%')
      return `\\includegraphics{${url}}`
    })
    if (extracted) {
      this.logger?.success('extractImages', `Extracted ${extracted} images of type ${this.imageType} from ${texFilePath}.`)
    }
    return result
  }

  private extractImage(source: string, name: string, block: string): string | null {
    if (path.basename(name) !== name || !name.endsWith('.tex')) {
      throw new Error(`Expected a .tex filename, received ${name}`)
    }
    const root = path.resolve(this.getExtractedImageDirectoryPath(source, name))
    const destination = this.outputDirectory(root, source)
    const stem = getFileName(name)
    const svg = path.join(destination, stem + '.svg')
    if (!this.svgGenerator.generateIfExists && isFile(svg)) {
      return svg
    }

    // Give the template a stable path and keep its relative inputs rooted in the original directory.
    const content = this.renderContent(path.join(root, name), block)
    const cache = this.getExtractedImageCacheDirectoryPath(source, path.join(destination, name))
    const staging = fs.mkdtempSync(path.join(root, 'latex-tmp-'))
    try {
      const tex = path.join(staging, name)
      fs.writeFileSync(tex, content, { flag: 'wx' })
      const result = this.svgGenerator.generate(tex, cache, null, root)
      if (!result.builtFilePath || !isFile(result.builtFilePath)) {
        return null
      }
      // Publish only completed outputs. Keep the PDF and its metadata for previous-build caches.
      for (const suffix of ['.pdf', '.checksums', '.svg.checksums']) {
        const file = path.join(staging, stem + suffix)
        if (isFile(file)) {
          fs.renameSync(file, path.join(destination, stem + suffix))
        }
      }
      if (path.dirname(result.builtFilePath) === staging) {
        fs.renameSync(result.builtFilePath, svg)
      }
      else {
        fs.copyFileSync(result.builtFilePath, svg)
      }
      return svg
    }
    finally {
      fs.rmSync(staging, { recursive: true, force: true })
    }
  }

  /** A shared assets root can contain images from many different source documents. */
  private outputDirectory(root: string, source: string): string {
    const relative = path.relative(root, path.resolve(source)).split(path.sep).join('/')
    const id = createHash('sha256').update(relative).digest('hex').slice(0, 20)
    const directory = path.join(root, `latex-${id}`)
    const marker = path.join(directory, '.that-latex-lib')
    if (fs.mkdirSync(directory, { recursive: true })) {
      fs.writeFileSync(marker, id, { flag: 'wx' })
    }
    else if (!isFile(marker) || fs.readFileSync(marker, 'utf8') !== id) {
      throw new Error(`Refusing to overwrite an unrelated directory: ${directory}`)
    }
    return directory
  }

  /**
   * Should return the extracted image directory.
   *
   * @param {string} extractedFrom Where the file comes from.
   * @param {string} extractedFileName The extracted file name.
   * @returns {string} The extracted image directory path.
   */
  getExtractedImageDirectoryPath(extractedFrom: string, _extractedFileName: string): string {
    return path.dirname(extractedFrom)
  }

  /**
   * Renders the Latex content into a Latex document.
   */
  abstract renderContent(extractedImageTexFilePath: string, latexContent: string): string

  /**
   * Should return the extracted image filename.
   *
   * @returns {string} The extracted image path.
   */
  getExtractedImageFilename(imageIndex: number): string {
    return `${this.imageType}-${(imageIndex + 1)}.tex`
  }

  /**
   * Should return the extracted image cache directory (where the transformer can find the checksums,
   * the previous build, ...).
   *
   * @param {string} extractedFrom Where the file comes from.
   * @param {string} extractedImageTexFilePath The extracted file path.
   * @returns {string} The extracted image cache directory path.
   */
  getExtractedImageCacheDirectoryPath(
    _extractedFrom: string,
    _extractedImageTexFilePath: string
  ): string | null {
    return null
  }
}

/**
 * Allows to extract all images in the same directory.
 */
export class LatexImageExtractorInDirectory extends LatexImageExtractor {
  /**
   * Path to the extracted images directory.
   */
  directoryPath: string

  /**
   * The content renderer.
   */
  contentRenderer: ContentRenderer

  /**
   * Creates a new `LatexImageExtractor` instance.
   *
   * @param {string} imageType The image type to extract (eg. `tikzpicture`).
   * @param {string} directoryPath The path where to extract images.
   * @param {ContentRenderer} contentRenderer The content renderer.
   * @param svgGenerator The SVG generator instance.
   * @param printLogs Whether to print logs.
   */
  constructor(
    imageType: string,
    directoryPath: string,
    contentRenderer: ContentRenderer,
    {
      svgGenerator = new SvgGenerator(),
      printLogs = true
    }: {
      svgGenerator?: SvgGenerator
      printLogs?: boolean
    } = {}
  ) {
    super(imageType, { svgGenerator, printLogs })
    this.directoryPath = directoryPath
    this.contentRenderer = contentRenderer
  }

  override getExtractedImageDirectoryPath(): string {
    return this.directoryPath
  }

  override renderContent(extractedImageTexFilePath: string, latexContent: string): string {
    return this.contentRenderer(extractedImageTexFilePath, latexContent)
  }
}

/**
 * Renders the Latex content into a Latex document.
 * @param {string} extractedImageTexFilePath The extracted image Latex file path.
 * @param {string} latexContent The Latex content.
 * @returns {string} The rendered content.
 */
export type ContentRenderer = (
  extractedImageTexFilePath: string,
  latexContent: string
) => string
