import * as path from 'path'
import * as fs from 'fs'
import { fileURLToPath } from 'url'
import { parse, type HTMLElement } from 'node-html-parser'
import { KatexRenderer } from './renderer/katex.js'
import type { MathRenderer } from './renderer/renderer.js'
import { TransformResult } from './result.js'
import { type LatexImageExtractor, LatexImageExtractorInDirectory } from './imageExtractor.js'
import { getFileName, isFile } from '../utils/utils.js'
import { PandocCommand } from '../commands/index.js'
import { SvgGenerator } from '../generators/index.js'

/**
 * Allows to transform a Latex file into HTML thanks to Pandoc.
 */
export class PandocTransformer {
  /**
   * The image `src` attribute resolver.
   */
  imageSrcResolver: ImageSrcResolver | null

  /**
   * The image extractors to use.
   */
  imageExtractors: LatexImageExtractor[]

  /**
   * The math renderer.
   */
  mathRenderer: MathRenderer

  /**
   * The Pandoc command.
   */
  pandoc: PandocCommand

  /**
   * Creates a new `PandocTransformer` instance.
   *
   * @param imageSrcResolver The image `src` attribute resolver.
   * @param imageExtractors The Latex image extractors.
   * @param mathRenderer The math renderer.
   * @param pandoc The Pandoc command.
   */
  constructor(
    {
      imageSrcResolver = null,
      imageExtractors = [],
      mathRenderer = new KatexRenderer(),
      pandoc = new PandocCommand()
    }: {
      imageSrcResolver?: ImageSrcResolver | null
      imageExtractors?: LatexImageExtractor[]
      mathRenderer?: MathRenderer
      pandoc?: PandocCommand
    } = {}
  ) {
    this.imageSrcResolver = imageSrcResolver
    this.imageExtractors = imageExtractors
    this.mathRenderer = mathRenderer
    this.pandoc = pandoc
  }

  /**
   * Transforms a Latex file to HTML.
   *
   * @param {string} texFilePath Path to the main LaTeX file.
   * @param {string} texFileContent The Latex file content.
   * @returns {TransformResult} The transformation result.
   */
  async transform(
    texFilePath: string,
    texFileContent?: string
  ): Promise<TransformResult> {
    // Read the tex content.
    let content = texFileContent ?? fs.readFileSync(texFilePath, { encoding: 'utf8' })

    // Extract images from the .tex file content and return the modified content.
    for (const imageExtractor of this.imageExtractors) {
      content = imageExtractor.extractImages(content, texFilePath)
    }

    // Parse the content using Pandoc.
    const pandocResult = this.pandoc.run(path.resolve(path.dirname(texFilePath)), content)
    if (!pandocResult) {
      return new TransformResult()
    }

    // Parse the Pandoc HTML output.
    const root = parse(pandocResult)

    // Replace images in the HTML content.
    const replacedImages = this.replaceImages(root, texFilePath)

    // Render math.
    const mathCss = await this.renderMath(root)

    return new TransformResult({
      htmlResult: root,
      replacedImages,
      mathCss
    })
  }

  /**
   * Replace LaTeX image references in the HTML tree with resolved image sources.
   *
   * @param {HTMLElement} root The root of the HTML tree.
   * @param {string} texFilePath The path of the LaTeX file from the content directory.
   * @returns {ImageSrcResolverResult[]} The replaced images.
   */
  replaceImages(
    root: HTMLElement,
    texFilePath: string
  ): ImageSrcResolverResult[] {
    const result: ImageSrcResolverResult[] = []
    if (!this.imageSrcResolver) {
      return result
    }
    for (const image of root.querySelectorAll('img, embed')) {
      const src = image.getAttribute('src')
      const embed = image.localName === 'embed'
      if (!src || (embed && !/\.(tex|pdf)$/i.test(src))) {
        continue
      }
      const resolved = this.imageSrcResolver(this, texFilePath, src)
      if (!resolved) {
        continue
      }
      if (embed) {
        image.tagName = 'img'
        image.removeAttribute('type')
      }
      image.setAttribute('src', resolved.resolvedSrc)
      const alt = image.getAttribute('alt')
      if (!alt || alt === 'image') {
        image.setAttribute('alt', getFileName(src))
      }
      result.push(resolved)
    }
    return result
  }

  /** Render equations in order so macro definitions can carry over. */
  async renderMath(root: HTMLElement): Promise<string[]> {
    const css = new Set<string>()
    const equations = root.querySelectorAll('eq')
    for (const [index, element] of equations.entries()) {
      const rendered = await this.mathRenderer.renderMathElement(element, index === equations.length - 1)
      element.replaceWith(rendered.html)
      if (rendered.css) {
        css.add(rendered.css)
      }
    }
    return [...css]
  }

  /**
   * Allows to resolve an image `src` attribute from an assets root directory.
   *
   * @param {string} assetsRootDirectoryPath  The assets root directory path.
   * @param subdirectories Subdirectories to check for assets.
   * @param getImageCacheDirectoryPath Allows to return the image cache directory from a given image path.
   * @param imagePathToSrc Converts an image path to a `src` attribute.
   */
  static resolveFromAssetsRoot(
    assetsRootDirectoryPath: string,
    {
      subdirectories = [],
      getImageCacheDirectoryPath = null,
      imagePathToSrc = null
    }: {
      subdirectories?: string[]
      getImageCacheDirectoryPath?: ((imagePath: string) => string) | null
      imagePathToSrc?: ((imagePath: string) => string) | null
    } = {}
  ): ImageSrcResolver {
    const fallbackGenerator = new SvgGenerator()
    return (transformer, texFilePath, src) => {
      const directories = [
        assetsRootDirectoryPath,
        path.dirname(path.resolve(texFilePath)),
        ...subdirectories.map(dir => path.resolve(assetsRootDirectoryPath, dir))
      ]
      for (const extractor of transformer.imageExtractors) {
        if (extractor instanceof LatexImageExtractorInDirectory) {
          directories.push(path.resolve(extractor.directoryPath))
        }
      }
      const file = findImage(src, directories)
      if (!file) {
        return null
      }
      const generator = transformer.imageExtractors[0]?.svgGenerator ?? fallbackGenerator
      const image = convertImage(file, generator, getImageCacheDirectoryPath)
      if (!image) {
        return null
      }
      const relative = path.relative(path.dirname(assetsRootDirectoryPath), image).split(path.sep).join('/')
      return {
        resolvedSrc: imagePathToSrc?.(image) ?? '/' + relative,
        resolvedToFilePath: image
      }
    }
  }
}

function findImage(src: string, directories: string[]): string | null {
  if (src.startsWith('file://')) {
    try {
      const file = fileURLToPath(src)
      return isFile(file) ? file : null
    }
    catch {
      return null
    }
  }
  if (/^(?:https?:|data:|\/\/)/i.test(src)) {
    return null
  }
  for (const dir of new Set(directories)) {
    const base = path.resolve(dir, src)
    if (isFile(base)) {
      return base
    }
    // A generated sibling must not hide an updated TeX or PDF source.
    const svg = base + '.svg'
    if (isFile(svg) && !SvgGenerator.generatedSource(svg)) {
      return svg
    }
    for (const ext of ['.tex', '.pdf', '.png', '.jpeg', '.jpg', '.gif', '.svg']) {
      if (isFile(base + ext)) {
        return base + ext
      }
    }
  }
  return null
}

function convertImage(
  file: string,
  generator: SvgGenerator,
  getCacheDirectory: ((image: string) => string) | null
): string | null {
  const extension = path.extname(file).toLowerCase()
  if (extension !== '.tex' && extension !== '.pdf') {
    return file
  }
  const base = path.join(path.dirname(file), getFileName(file))
  const svg = base + '.svg'
  const source = SvgGenerator.generatedSource(svg)
  if (isFile(svg) && !source) {
    // An explicit conversion must not replace an author's standalone SVG.
    return null
  }
  // Pandoc can expand an extensionless reference to the intermediate PDF on the next run.
  if (extension === '.pdf') {
    const tex = base + '.tex'
    if (source !== 'tex' || !isFile(tex)) {
      return generator.generateFromPdf(file).builtFilePath
    }
    file = tex
  }
  return generator.generate(file, getCacheDirectory?.(file)).builtFilePath
}

/**
 * Allows to resolve an image `src` attribute.
 */
export type ImageSrcResolver = (pandocTransformer: PandocTransformer, texFilePath: string, src: string) => ImageSrcResolverResult | null

/**
 * Returned by an image source resolver.
 */
export interface ImageSrcResolverResult {
  /**
   * The resolved `src` attribute.
   */
  resolvedSrc: string
  /**
   * To which file the source has been resolved.
   */
  resolvedToFilePath: string
}
