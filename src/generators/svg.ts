import { getFileName, isFile } from '../utils/utils.js'
import * as path from 'path'
import * as fs from 'fs'
import { LatexGenerator } from './generator.js'
import { optimize, type PluginConfig } from 'svgo'
import { GenerateResult } from './result.js'
import { LatexChecksumsCalculator } from '../checksums/index.js'
import { PdfToCairoCommand } from '../commands/index.js'
import { PdfGenerator } from './pdf.js'

interface SvgCache {
  source: 'tex' | 'pdf'
  pdf: string
  svg: string
  options: string | null
}

function readCache(svg: string): SvgCache | null {
  const file = svg + '.checksums'
  if (!isFile(file)) {
    return null
  }
  try {
    const cache = JSON.parse(fs.readFileSync(file, 'utf8'))
    return cache?.source === 'tex' || cache?.source === 'pdf' ? cache : null
  }
  catch {
    return null
  }
}

/**
 * Generates a SVG from a Latex file.
 */
export class SvgGenerator extends LatexGenerator {
  /**
   * Whether to compress the SVG.
   */
  optimize: boolean
  /**
   * SVGO plugins to run.
   */
  svgoPlugins: PluginConfig[]
  /**
   * The PDF generator to use.
   */
  pdfGenerator: PdfGenerator

  /**
   * Creates a new `SvgGenerator` instance.
   *
   * @param generateIfExists If true, generate the PDF even if it already exists.
   * @param clean If true, clean auxiliary files after compilation.
   * @param optimize Whether to compress the SVG.
   * @param svgoPlugins SVGO plugins to run.
   * @param checksumsCalculator The Latex checksums calculator.
   * @param pdfGenerator The PDF generator to use.
   */
  constructor(
    {
      generateIfExists = true,
      clean = true,
      checksumsCalculator = new LatexChecksumsCalculator(),
      optimize = true,
      svgoPlugins = [forceUnit],
      pdfGenerator = null
    }: {
      generateIfExists?: boolean
      clean?: boolean
      checksumsCalculator?: LatexChecksumsCalculator
      optimize?: boolean
      svgoPlugins?: PluginConfig[]
      pdfGenerator?: PdfGenerator | null
    } = {}
  ) {
    super({ generateIfExists, clean, checksumsCalculator })
    this.optimize = optimize
    this.svgoPlugins = svgoPlugins
    this.pdfGenerator = pdfGenerator ?? (new PdfGenerator({ generateIfExists, clean, checksumsCalculator }))
  }

  /** Generate the intermediate PDF and validate the SVG independently. */
  override generate(
    filePath: string,
    cacheDirectoryPath: string | null = null,
    cachedFileName: string | null = null,
    workingDirectory = path.dirname(filePath)
  ): GenerateResult {
    const svg = path.resolve(path.dirname(filePath), `${getFileName(filePath)}.svg`)
    if (!this.generateIfExists && isFile(svg)) {
      return new GenerateResult({ builtFilePath: svg, wasCached: true })
    }
    const pdf = this.pdfGenerator.generate(filePath, cacheDirectoryPath, cachedFileName, workingDirectory)
    if (!pdf.builtFilePath) {
      return new GenerateResult()
    }
    const cachedSvg = pdf.wasCached && cacheDirectoryPath
      ? path.resolve(cacheDirectoryPath, `${cachedFileName ?? getFileName(filePath)}.svg`)
      : null
    return this.convert(pdf.builtFilePath, 'tex', cachedSvg)
  }

  /** Distinguish derived assets from SVGs supplied by the author. */
  static generatedSource(svg: string): SvgCache['source'] | null {
    return readCache(svg)?.source ?? null
  }

  /** Convert a PDF or reuse an SVG produced from the same PDF and options. */
  generateFromPdf(pdf: string): GenerateResult {
    return this.convert(pdf, 'pdf', null)
  }

  private convert(pdf: string, source: SvgCache['source'], cachedSvg: string | null): GenerateResult {
    const directory = path.dirname(pdf)
    const svg = path.resolve(directory, `${getFileName(pdf)}.svg`)
    const options = this.cacheOptions()
    const pdfHash = this.checksumsCalculator.generateChecksum(fs.readFileSync(pdf))
    const inputs = { source, pdf: pdfHash, options }
    for (const candidate of new Set([svg, cachedSvg])) {
      if (!candidate || !this.matchesCache(candidate, inputs)) {
        continue
      }
      if (candidate !== svg) {
        fs.copyFileSync(candidate, svg)
        fs.copyFileSync(candidate + '.checksums', svg + '.checksums')
      }
      return new GenerateResult({ builtFilePath: svg, wasCached: true })
    }

    const result = new PdfToCairoCommand().run(directory, path.basename(pdf))
    if (!result || !isFile(result)) {
      return new GenerateResult()
    }
    const content = fs.readFileSync(result, 'utf8')
    const output = this.optimize ? this.optimizeSvg(content, result) : content
    if (output !== content) {
      fs.writeFileSync(result, output)
    }
    const metadata: SvgCache = { ...inputs, svg: this.checksumsCalculator.generateChecksum(output) }
    fs.writeFileSync(result + '.checksums', JSON.stringify(metadata))
    return new GenerateResult({ builtFilePath: result })
  }

  private matchesCache(svg: string, inputs: Omit<SvgCache, 'svg'>): boolean {
    const cache = readCache(svg)
    return inputs.options !== null && cache?.source === inputs.source
      && cache.options === inputs.options && cache.pdf === inputs.pdf
      && isFile(svg) && cache.svg === this.checksumsCalculator.generateChecksum(fs.readFileSync(svg))
  }

  private cacheOptions(): string | null {
    if (!this.optimize) {
      return 'raw-v1'
    }
    // A custom plugin may capture state that cannot be serialized.
    if (this.svgoPlugins.some(plugin => plugin !== forceUnit && typeof plugin !== 'string')) {
      return null
    }
    return JSON.stringify(['svgo-v1', ...this.svgoPlugins.map(plugin => plugin === forceUnit ? 'forceUnit' : plugin)])
  }

  private optimizeSvg(content: string, file: string): string {
    return optimize(content, {
      path: file,
      multipass: true,
      floatPrecision: Buffer.byteLength(content) >= 100000 ? 2 : 5,
      plugins: ['preset-default', ...this.svgoPlugins]
    }).data
  }
}

/** Cairo uses PDF points. Restore physical dimensions after optimization. */
const forceUnit: PluginConfig = {
  name: 'forceUnit',
  fn: () => ({
    element: {
      enter(node, parent) {
        if (node.name !== 'svg' || parent.type !== 'root') {
          return
        }
        const attrs = node.attributes
        const viewBox = attrs.viewBox?.trim().split(/[\s,]+/)
        if (viewBox?.length === 4) {
          attrs.width = viewBox[2] + 'pt'
          attrs.height = viewBox[3] + 'pt'
          return
        }
        for (const dimension of ['width', 'height']) {
          const value = attrs[dimension]
          if (value && /^\d*\.?\d+(?:px|pt|cm|mm|in|em|ex|pc)?$/.test(value)) {
            attrs[dimension] = parseFloat(value) + 'pt'
          }
        }
      }
    }
  })
}
