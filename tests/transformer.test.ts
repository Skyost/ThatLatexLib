// noinspection ES6PreferShortImport

import * as path from 'path'
import * as fs from 'fs'
import { Writable } from 'stream'
import { parse } from 'node-html-parser'
import { pathToFileURL } from 'url'
import { workspace } from './workspace'
import { describe, expect, test, vi } from 'vitest'
import { GenerateResult, LatexImageExtractorInDirectory, MathJaxRenderer, PandocCommand, PandocTransformer, SvgGenerator } from '../src'

describe('Transformer', () => {
  test('simple html transform', async () => {
    const transformer = new PandocTransformer()
    const result = await transformer.transform(path.resolve(__dirname, '_files', 'simple.tex'))
    expect(removeLineBreaks(result.htmlResult!.toString())).toEqual('<p>Hello World !</p>')
  }, 30000)
  test('complex html transform', async () => {
    const dir = workspace()
    const assets = path.join(dir, 'graphics')
    fs.mkdirSync(assets)
    fs.copyFileSync(path.resolve(__dirname, '_files/graphics/test.png'), path.join(assets, 'test.png'))
    const transformer = new PandocTransformer({
      imageSrcResolver: PandocTransformer.resolveFromAssetsRoot(
        assets
      ),
      imageExtractors: [
        new LatexImageExtractorInDirectory(
          'tikzpicture',
          path.join(assets, 'extracted'),
          (_: string, latexContent: string) => {
            return `\\documentclass[tikz]{standalone}
\\usepackage{tkz-euclide}
\\usepackage{fourier-otf}
\\usepackage{fontspec}
\\tikzset{
  graphfonctionlabel/.style args={at #1 #2 with #3}{
    postaction={
      decorate, decoration={markings, mark= at position #1 with \\node [#2] {#3};}
    }
  },
every picture/.append style={scale=1.5, every node/.style={scale=1.5}}
}
\\begin{document}
  ${latexContent}
\\end{document}`
          }
        )
      ],
      pandoc: new PandocCommand({
        header: '\\providecommand{\\ifpandoc}[2]{#1}'
      })
    })
    const result = await transformer.transform(path.resolve(__dirname, '_files', 'complex.tex'))
    const root = result.htmlResult!
    expect(root.querySelector('.center .katex')?.textContent).toBe('2+2=4')
    expect(root.textContent).toContain('We’re using Pandoc !')
    const [image, tikz] = root.querySelectorAll('img')
    expect(image.getAttribute('src')).toBe('/graphics/test.png')
    expect(image.getAttribute('style')).toBe('height:5cm')
    expect(tikz.getAttribute('src')).toMatch(/^\/graphics\/extracted\/latex-[a-f0-9]+\/tikzpicture-1\.svg$/)
    expect(tikz.getAttribute('alt')).toBe('tikzpicture-1')
    expect(result.mathCss).toHaveLength(1)
    expect(result.replacedImages.every(image => fs.existsSync(image.resolvedToFilePath))).toBe(true)
  }, 30000)

  test('preserves media, authored SVGs and alt text, and rejects missing file URLs', () => {
    const dir = workspace()
    fs.writeFileSync(path.join(dir, 'photo.svg'), '<svg/>')
    fs.writeFileSync(path.join(dir, 'photo.tex'), 'not a figure')
    const missing = pathToFileURL(path.join(dir, 'missing.png'))
    const root = parse(`<embed src="sound.mp3"><img src="photo" alt="Photo"><img src="${missing}">`)
    const transformer = new PandocTransformer({ imageSrcResolver: PandocTransformer.resolveFromAssetsRoot(dir) })
    const images = transformer.replaceImages(root, path.join(dir, 'doc.tex'))
    expect(images.map(image => image.resolvedToFilePath)).toEqual([path.join(dir, 'photo.svg')])
    expect(root.querySelector('img')?.getAttribute('alt')).toBe('Photo')
    expect(root.querySelector('embed')?.getAttribute('src')).toBe('sound.mp3')
  })

  test('updates generated images and handles explicit TeX and PDF embeds', async () => {
    const dir = workspace()
    const src = path.join(dir, 'figure.tex')
    const t = new PandocTransformer({ imageSrcResolver: PandocTransformer.resolveFromAssetsRoot(dir) })
    const transform = (ext: string) => t.transform(path.join(dir, 'doc.tex'), `\\includegraphics[height=2cm]{figure${ext}}`)
    const document = fs.readFileSync(path.resolve(__dirname, '_files/simple.tex'), 'utf8')
    fs.writeFileSync(src, document)
    const initial = await transform('')
    const file = initial.replacedImages[0].resolvedToFilePath
    const old = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(src, document.replace('Hello World', 'Another version'))
    await transform('')
    expect(fs.readFileSync(file, 'utf8')).not.toBe(old)
    for (const ext of ['.tex', '.pdf']) {
      const result = await transform(ext)
      const image = result.htmlResult!.querySelector('img')
      expect(image?.getAttribute('src')).toMatch(/\/figure\.svg$/)
      expect(image?.getAttribute('style')).toBe('height:2cm')
      expect(result.replacedImages[0].resolvedToFilePath).toBe(file)
    }
  }, 30000)

  test('isolates documents and resolves template inputs from the original directory', async () => {
    const dir = path.join(workspace(), 'illustrations partagées')
    fs.mkdirSync(dir)
    const original = path.join(dir, 'tikzpicture-1.tex')
    fs.writeFileSync(original, 'keep')
    fs.writeFileSync(path.join(dir, 'title.tex'), 'Shared title')
    const extractor = new LatexImageExtractorInDirectory('tikzpicture', dir, (_, block) =>
      `\\documentclass[tikz]{standalone}\n\\begin{document}\\input{title}${block}\\end{document}`)
    const transformer = new PandocTransformer({
      imageExtractors: [extractor],
      imageSrcResolver: PandocTransformer.resolveFromAssetsRoot(dir)
    })
    const paths = []
    for (const name of ['a', 'b']) {
      const result = await transformer.transform(path.join(dir, name + '.tex'),
        `\\begin{tikzpicture}\\node {${name}};\\end{tikzpicture}`)
      const svg = result.replacedImages[0].resolvedToFilePath
      expect(fs.existsSync(svg)).toBe(true)
      paths.push(svg)
    }
    expect(new Set(paths).size).toBe(2)
    expect(fs.readFileSync(original, 'utf8')).toBe('keep')
    expect(fs.readdirSync(dir).some(file => file.startsWith('latex-tmp-'))).toBe(false)
  }, 30000)

  test('matches literal environment names and keeps the failed occurrence in place', () => {
    const dir = workspace()
    const generator = new SvgGenerator()
    const run = vi.spyOn(generator, 'generate').mockReturnValueOnce(new GenerateResult())
      .mockImplementation((file) => {
        const svg = file.replace(/\.tex$/, '.svg')
        fs.writeFileSync(svg, '<svg/>')
        return new GenerateResult({ builtFilePath: svg })
      })
    const extractor = new LatexImageExtractorInDirectory('example*', dir, (_, body) => body, { svgGenerator: generator, printLogs: false })
    const block = '\\begin{example*}A\\end{example*}'
    const other = '\\begin{example}B\\end{example}'
    const result = extractor.extractImages(block + other + block, path.join(dir, 'a.tex'))
    expect(run).toHaveBeenCalledTimes(2)
    expect(result.startsWith(block + other + '\\includegraphics{')).toBe(true)
    expect(fs.readdirSync(dir).some(file => file.startsWith('latex-tmp-'))).toBe(false)
  })

  test('refuses to publish into an unowned directory and cleans up on errors', () => {
    const dir = workspace()
    const generator = new SvgGenerator()
    const run = vi.spyOn(generator, 'generate').mockImplementation(() => {
      throw new Error('conversion failed')
    })
    const extractor = new LatexImageExtractorInDirectory('picture', dir, (_, body) => body, { svgGenerator: generator })
    const extract = () => extractor.extractImages('\\begin{picture}A\\end{picture}', path.join(dir, 'a.tex'))
    expect(extract).toThrow('conversion failed')
    const entries = fs.readdirSync(dir)
    expect(entries).toHaveLength(1)
    const destination = path.join(dir, entries[0])
    fs.unlinkSync(path.join(destination, '.that-latex-lib'))
    const authored = path.join(destination, 'picture-1.svg')
    fs.writeFileSync(authored, 'preserve')
    expect(extract).toThrow('unrelated directory')
    expect(run).toHaveBeenCalledTimes(1)
    expect(fs.readFileSync(authored, 'utf8')).toBe('preserve')
  })

  test('handles Pandoc output larger than 1 MiB', () => {
    const content = ('LaTeX is fun. '.repeat(400) + '\n\n').repeat(200)
    expect(new PandocCommand().run(workspace(), content)?.length).toBeGreaterThan(1024 * 1024)
  }, 30000)

  test('streams HTML without relying on the synchronous buffer size', async () => {
    const cmd = new PandocCommand({ maxBuffer: 8, header: '\\newcommand{\\greeting}{Hello}' })
    let content = ''
    const output = new Writable({
      write(chunk, _, done) {
        content += chunk.toString()
        done()
      }
    })
    await cmd.runToStream(workspace(), '\\greeting{} World!', output)
    expect(content.trim()).toBe('<p>Hello World!</p>')
    expect(output.writableFinished).toBe(true)
  })

  test('loads MathJax extensions and produces one stylesheet per document', async () => {
    const renderer = new MathJaxRenderer()
    const other = new MathJaxRenderer({ em: 21 })
    expect(other.doc.adaptor).toBe(other.adaptor)
    expect(other.adaptor).not.toBe(renderer.adaptor)
    const stylesheet = vi.spyOn(renderer.outputJax, 'styleSheet')
    const transform = new PandocTransformer({ mathRenderer: renderer })
    const root = parse('<eq>\\color{red}{x}</eq><eq>\\newcommand{\\foo}{z}\\foo</eq><eq>\\begin{align}x&amp;=1\\end{align}</eq>')
    const styles = await transform.renderMath(root)
    expect(root.outerHTML).toContain('color: red')
    expect(root.outerHTML).toContain('mjx-mtable')
    expect(root.outerHTML).not.toContain('mjx-merror')
    expect(styles).toHaveLength(1)
    expect(styles[0]).toContain('mjx-container')
    expect(stylesheet).toHaveBeenCalledTimes(1)
    const next = await transform.renderMath(parse('<eq>a</eq>'))
    expect(next[0]).not.toContain('mjx-mtable')
    const invalid = parse('<eq>\\undefinedcommand</eq>')
    await transform.renderMath(invalid)
    expect(invalid.outerHTML).toContain('mjx-merror')
  })

  test('preserves separate CSS fragments from custom renderers', async () => {
    const transformer = new PandocTransformer({
      mathRenderer: { renderMathElement: element => ({ html: 'x', css: element.text }) }
    })
    expect(await transformer.renderMath(parse('<eq>a</eq><eq>b</eq><eq>a</eq>'))).toEqual(['a', 'b'])
  })
})

const removeLineBreaks = (input: string): string => input.trim().replace(/\r\n|\r|\n/g, '')
