import type { HTMLElement } from 'node-html-parser'
import katex, { type KatexOptions } from 'katex'
import { readFileSync } from 'fs'
import { createRequire } from 'module'
import { MathRenderer, type RenderObject } from './renderer.js'

export type { RenderObject } from './renderer.js'

/**
 * The KaTeX math renderer.
 */
export class KatexRenderer extends MathRenderer {
  private static css: string

  /**
   * The KaTeX CSS.
   */
  katexCss: string

  /**
   * The macros to use in the Katex parser.
   */
  macros: KatexOptions['macros']

  /**
   * Creates a new KaTeX math renderer instance.
   *
   * @param macros The macros to use in the Katex parser.
   */
  constructor(
    {
      macros
    }: {
      macros?: KatexOptions['macros']
    } = {}
  ) {
    super()

    KatexRenderer.css ??= readFileSync(createRequire(import.meta.url).resolve('katex/dist/katex.min.css'), 'utf8')
    this.katexCss = KatexRenderer.css
    this.macros = macros
  }

  /**
   * The function that allows to render math elements.
   *
   * @param {string} element The math element.
   * @returns {Promise<RenderObject>} The rendered math content.
   */
  override async renderMathElement(element: HTMLElement): Promise<RenderObject> {
    const math = this.filterUnknownSymbols(element.text.trim())
    return {
      html: katex.renderToString(
        math,
        {
          displayMode: element.getAttribute('env') === 'displaymath', // Determine if it's a display math environment.
          output: 'html',
          trust: true,
          strict: errorCode => errorCode === 'htmlExtension' ? 'ignore' : 'warn',
          macros: this.macros
        }
      ),
      css: this.katexCss
    }
  }

  /**
   * Allows removing unknown symbols.
   *
   * @param {string} math The math content.
   * @returns {string} The filtered math content.
   */
  filterUnknownSymbols(math: string): string {
    return math
  }
}
