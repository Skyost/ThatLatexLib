// noinspection ES6PreferShortImport

import { PdfGenerator, SvgGenerator } from '../src/generators'
import { LatexMkCommand } from '../src/commands'
import { afterEach, describe, expect, test, vi } from 'vitest'
import * as path from 'path'
import * as fs from 'fs'
import { workspace } from './workspace'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Generator', () => {
  test('generate pdf', () => {
    const directory = workspace()
    fs.copyFileSync(path.resolve(__dirname, '_files/simple.tex'), path.join(directory, 'simple.tex'))
    const fileName = 'simple'
    const generator = new PdfGenerator()
    const result = generator.generate(path.resolve(directory, `${fileName}.tex`))
    expect(result.builtFilePath).toEqual(path.resolve(directory, `${fileName}.pdf`))
    expect(fs.readFileSync(result.builtFilePath!).subarray(0, 5).toString()).toBe('%PDF-')
  }, 30000)
  test('generate svg', () => {
    const directory = workspace()
    fs.copyFileSync(path.resolve(__dirname, '_files/image.tex'), path.join(directory, 'image.tex'))
    const fileName = 'image'
    const generator = new SvgGenerator()
    const result = generator.generate(path.resolve(directory, `${fileName}.tex`))
    expect(result.builtFilePath).toEqual(path.resolve(directory, `${fileName}.svg`))
    expect(fs.readFileSync(result.builtFilePath!, 'utf8')).toContain('<svg ')
  }, 30000)

  test('does not clean when clean is disabled', () => {
    const directory = workspace()
    const texFile = path.join(directory, 'document.tex')
    fs.writeFileSync(texFile, 'content')
    const run = vi.spyOn(LatexMkCommand.prototype, 'run').mockReturnValue(null)
    new PdfGenerator({ clean: false }).generate(texFile)
    expect(run.mock.calls[0].slice(0, 3)).toEqual([directory, 'document.tex', false])
  })
  test('only cleans the requested document', () => {
    const dir = workspace()
    const file = path.join(dir, 'a.tex')
    fs.copyFileSync(path.resolve(__dirname, '_files/simple.tex'), file)
    fs.copyFileSync(file, path.join(dir, 'b.tex'))
    const aux = path.join(dir, 'b.aux')
    fs.writeFileSync(aux, 'keep')
    expect(new PdfGenerator().generate(file).builtFilePath).toBe(path.join(dir, 'a.pdf'))
    expect(fs.readFileSync(aux, 'utf8')).toBe('keep')
    expect(fs.existsSync(path.join(dir, 'a.aux'))).toBe(false)
  }, 30000)

  test('does not certify an existing PDF with unknown inputs', () => {
    const dir = workspace()
    const file = path.join(dir, 'a.tex')
    fs.writeFileSync(file, 'changed')
    fs.writeFileSync(path.join(dir, 'a.pdf'), 'old')
    const gen = new PdfGenerator({ generateIfExists: false })
    const existing = gen.generate(file)
    expect(existing.builtFilePath).toBe(path.join(dir, 'a.pdf'))
    expect(existing.wasCached).toBe(false)
    expect(existing.checksumsFilePath).toBeNull()
    expect(gen.getCacheInfo(file, dir).isFullyCached).toBe(false)
    const metadata = path.join(dir, 'a.checksums')
    fs.writeFileSync(metadata, 'old metadata')
    expect(gen.generate(file).checksumsFilePath).toBeNull()
    expect(fs.readFileSync(metadata, 'utf8')).toBe('old metadata')
  })

  test('restores a different PDF and caches only matching SVGs', () => {
    const dir = workspace()
    const cache = path.join(dir, 'cache')
    fs.mkdirSync(cache)
    const src = path.join(dir, 'figure.tex')
    const gen = new SvgGenerator()
    const svg = path.join(dir, 'figure.svg')
    const read = () => fs.readFileSync(svg, 'utf8')
    fs.copyFileSync(path.resolve(__dirname, '_files/simple.tex'), src)
    expect(gen.generate(src).wasCached).toBe(false)
    const expected = read()
    for (const file of ['figure.pdf', 'figure.checksums']) {
      fs.copyFileSync(path.join(dir, file), path.join(cache, file))
    }
    fs.writeFileSync(src, fs.readFileSync(src, 'utf8').replace('Hello World', 'Another version'))
    gen.generate(src)
    expect(read()).not.toBe(expected)
    fs.copyFileSync(path.resolve(__dirname, '_files/simple.tex'), src)
    expect(gen.generate(src, cache).wasCached).toBe(false)
    expect(read()).toBe(expected)
    expect(gen.generate(src, cache).wasCached).toBe(true)
    fs.unlinkSync(svg)
    expect(gen.generate(src, cache).wasCached).toBe(false)
    for (const file of ['figure.svg', 'figure.svg.checksums']) {
      fs.renameSync(path.join(dir, file), path.join(cache, file))
    }
    expect(gen.generate(src, cache).wasCached).toBe(true)
    expect(read()).toBe(expected)
    gen.optimize = false
    expect(gen.generate(src, cache).wasCached).toBe(false)
    expect(read()).not.toBe(expected)
    gen.optimize = true
    gen.svgoPlugins = [{ name: 'custom', fn: () => ({}) }]
    expect(gen.generate(src, cache).wasCached).toBe(false)
    expect(gen.generate(src, cache).wasCached).toBe(false)
  }, 30000)

  test('uses the PDF path returned by an injected generator', () => {
    const dir = workspace()
    const src = path.join(dir, 'other.tex')
    fs.copyFileSync(path.resolve(__dirname, '_files/simple.tex'), src)
    const pdfGenerator = new PdfGenerator()
    const result = pdfGenerator.generate(src)
    vi.spyOn(pdfGenerator, 'generate').mockReturnValue(result)
    const svg = new SvgGenerator({ pdfGenerator }).generate(path.join(dir, 'alias.tex'))
    expect(svg.builtFilePath).toBe(path.join(dir, 'other.svg'))
  }, 30000)
})
