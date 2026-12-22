import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'

// Use the dependencies from npm ci, but resolve the library from the actual archive.
const cwd = fs.mkdtempSync(path.resolve('tests/package-'))
try {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
  execFileSync('npm', ['pack', '--pack-destination', cwd], { stdio: 'inherit' })
  const dest = path.resolve(cwd, 'node_modules', pkg.name)
  fs.mkdirSync(dest, { recursive: true })
  execFileSync('tar', ['-xzf', `${pkg.name}-${pkg.version}.tgz`, '--strip-components=1', '-C', dest], { cwd })
  fs.writeFileSync(path.join(cwd, 'package.json'), '{"type":"module"}')
  for (const key of Object.keys(pkg.exports)) {
    if (key.includes('*')) {
      continue
    }
    const specifier = key.replace('.', pkg.name)
    execFileSync(process.execPath, ['--input-type=module', '-e', `await import('${specifier}')`], { cwd })
  }

  fs.writeFileSync(path.join(cwd, 'consumer.mts'), `
    import { LatexChecksumsCalculator } from 'that-latex-lib/checksums'
    import { PdfGenerator } from 'that-latex-lib/pdf'
    import { SvgGenerator } from 'that-latex-lib/svg'
    import { PandocTransformer } from 'that-latex-lib/pandoc'
    import { LatexImageExtractorInDirectory } from 'that-latex-lib/images'
    import { KatexRenderer, type RenderObject } from 'that-latex-lib/katex'
    const pdfGenerator = new PdfGenerator({ checksumsCalculator: new LatexChecksumsCalculator() })
    const svgGenerator = new SvgGenerator({ pdfGenerator })
    const extractor = new LatexImageExtractorInDirectory('picture', '.', (_, body) => body, { svgGenerator })
    new PandocTransformer({ imageExtractors: [extractor], mathRenderer: new KatexRenderer() })
  `)
  execFileSync('tsc', ['--ignoreConfig', '--noEmit', '--strict', '--module', 'NodeNext', '--types', 'node', '--skipLibCheck', 'false', 'consumer.mts'], {
    cwd, stdio: 'inherit'
  })
}
finally {
  fs.rmSync(cwd, { recursive: true, force: true })
}
