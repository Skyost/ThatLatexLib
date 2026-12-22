// noinspection ES6PreferShortImport

import { LatexChecksumsCalculator, LatexIncludeCommand } from '../src/checksums'
import { describe, expect, test, vi } from 'vitest'
import * as path from 'path'
import * as fs from 'fs'
import * as os from 'os'
import { workspace } from './workspace'

vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>()
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) }
})

describe('Checksums', () => {
  test('simple checksums calculator', () => {
    const calculator = new LatexChecksumsCalculator()
    const result = calculator.calculateFileChecksums(path.resolve(__dirname, '_files', 'simple.tex'))
    expect(result).toEqual({ 'file:simple': '108c59e46ac65f9eec3257d5b60903fe' })
  })
  test('complex checksums calculator', () => {
    const calculator = new LatexChecksumsCalculator({
      latexIncludeCommands: [
        LatexIncludeCommand.includeGraphics([path.resolve(__dirname, '_files', 'graphics')]),
        ...LatexIncludeCommand.defaultLatexIncludeCommands
      ]
    })
    const result = calculator.calculateFileChecksums(path.resolve(__dirname, '_files', 'complex.tex'))
    expect(result).toEqual({
      'file:complex': '66702ac7b36e24344d4d9483da16c99b',
      'includegraphics:test.png': 'fd8b322ccb0c9f503d320ac5a6fcb9a9',
      'include:commands.tex': {
        'file:commands': '583d939ec10b45576ad278f0268c308d'
      }
    })
  })

  test('normalizes text line endings', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'that-latex-lib-'))
    const lfFile = path.join(directory, 'lf.tex')
    const crlfFile = path.join(directory, 'crlf.tex')
    fs.writeFileSync(lfFile, 'first\nsecond\n')
    fs.writeFileSync(crlfFile, 'first\r\nsecond\r\n')

    try {
      const calculator = new LatexChecksumsCalculator()
      expect(calculator.calculateFileChecksums(lfFile)['file:lf'])
        .toEqual(calculator.calculateFileChecksums(crlfFile)['file:crlf'])
    }
    finally {
      fs.rmSync(directory, { recursive: true })
    }
  })

  test('handles cyclic includes and special file names', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'that-latex-lib-'))
    const firstFile = path.join(directory, 'first.tex')
    const secondFile = path.join(directory, 'second (v#1).tex')
    fs.writeFileSync(firstFile, '\\input{second (v#1)}')
    fs.writeFileSync(secondFile, '\\input{first}')

    try {
      const result = new LatexChecksumsCalculator().calculateFileChecksums(firstFile)
      expect(result['input:second (v#1)']).toEqual({
        'file:second (v#1)': 'a36096cb00655cbdb99142a36ce68d4a',
        'input:first': {}
      })
    }
    finally {
      fs.rmSync(directory, { recursive: true })
    }
  })

  test('hashes binary data without UTF-8 decoding', () => {
    const calculator = new LatexChecksumsCalculator()
    expect(calculator.generateChecksum(Buffer.from([0xff])))
      .not.toEqual(calculator.generateChecksum(Buffer.from([0xfe])))
  })

  test('uses the compilation directory before the Node process directory', () => {
    const dir = workspace()
    const main = path.join(dir, 'main.tex')
    const child = path.join(dir, 'tests/_files/simple.tex')
    fs.mkdirSync(path.dirname(child), { recursive: true })
    fs.writeFileSync(main, '\\input{tests/_files/simple}')
    fs.writeFileSync(child, 'A')
    const calc = new LatexChecksumsCalculator()
    const first = calc.calculateFileChecksums(main)
    fs.writeFileSync(child, 'B')
    expect(calc.calculateFileChecksums(main)).not.toEqual(first)
  })

  test('reads shared sources once per traversal and invalidates graphics', () => {
    const dir = workspace()
    const main = path.join(dir, 'main.tex')
    fs.writeFileSync(main, '\\graphicspath{{media/}}\\input{a}\\input{b}\n% \\input{unused}')
    for (const name of ['a', 'b']) {
      fs.writeFileSync(path.join(dir, name + '.tex'), '\\input{shared}')
    }
    fs.writeFileSync(path.join(dir, 'unused.tex'), 'unused')
    fs.mkdirSync(path.join(dir, 'shared'))
    fs.writeFileSync(path.join(dir, 'shared.tex'), '\\includegraphics{photo}')
    fs.mkdirSync(path.join(dir, 'media'))
    const image = path.join(dir, 'media/photo.png')
    fs.writeFileSync(image, Buffer.from([255]))
    const calc = new LatexChecksumsCalculator()
    vi.mocked(fs.readFileSync).mockClear()
    const first = calc.calculateFileChecksums(main)
    expect(fs.readFileSync).toHaveBeenCalledTimes(5)
    expect(first['input:unused']).toBeUndefined()
    fs.writeFileSync(image, Buffer.from([254]))
    expect(calc.calculateFileChecksums(main)).not.toEqual(first)
  })

  test('keeps extensions for directory entries and skips subdirectories', () => {
    const dir = workspace()
    const main = path.join(dir, 'main.tex')
    fs.writeFileSync(main, '\\folder{media}')
    fs.mkdirSync(path.join(dir, 'media/nested'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'media/a.pdf'), 'A')
    fs.writeFileSync(path.join(dir, 'media/a.png'), 'B')
    const calc = new LatexChecksumsCalculator({
      latexIncludeCommands: [new LatexIncludeCommand('folder', { targetIsDirectory: true, hasIncludes: false })]
    })
    expect(calc.calculateFileChecksums(main)['folder:media']).toEqual({
      'sub:a.pdf': calc.generateChecksum('A'),
      'sub:a.png': calc.generateChecksum('B')
    })
  })

  test('does not share default commands between calculators', () => {
    const first = new LatexChecksumsCalculator()
    first.latexIncludeCommands[0].excludes.push('a')
    first.latexIncludeCommands.pop()
    const second = new LatexChecksumsCalculator()
    expect(second.latexIncludeCommands[0].excludes).toEqual([])
    expect(second.latexIncludeCommands).toHaveLength(3)
  })
})
