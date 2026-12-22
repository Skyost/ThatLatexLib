import type { HTMLElement } from 'node-html-parser'

/**
 * Returned by the `renderMathElement` of `MathRenderer`.
 */
export interface RenderObject {
  /**
   * The HTML content.
   */
  html: string
  /**
   * The CSS content.
   */
  css: string
}

/**
 * Allows to render math elements.
 */
export abstract class MathRenderer {
  /**
   * The function that allows to render math elements.
   *
   * @param element The math element.
   * @param isLast True on the final equation, for renderers with cumulative CSS.
   * @returns The rendered math content.
   */
  abstract renderMathElement(element: HTMLElement, isLast?: boolean): Promise<RenderObject> | RenderObject
}
