<div align="center">
<img src="https://raw.githubusercontent.com/Skyost/ThatLatexLib/refs/heads/main/logo.svg" height="100" title="That LaTeX lib" alt="That LaTeX lib"/>
</div>

<br>

A very simple wrapper around `latexmk`, `pdftocairo`, `svgo` and `pandoc` that allows me
to convert my LaTeX documents into PDFs, SVGs or HTMLs documents.
Best used with [`skyost/latex-docker`](https://github.com/Skyost/LaTeXDocker) Docker image.

## Features

* Convert your LaTeX files to use them in your web pages.
* Calculate TeX files checksums so that you don't have to regenerate it each time
  you want a PDF.
* Extract and convert your `tikzpicture` images from your LaTeX documents.
* Automatically compress your SVG files using SVGO.
* Render transformed HTML math elements using Katex (can easily be configured).

## Use cases

I'm currently using it in three of my Nuxt projects :

* [MesCoursDeMaths](https://github.com/Skyost/MesCoursDeMaths) ;
* [Agregation](https://github.com/Skyost/Agregation) ;
* [Bacomathiques](https://github.com/Skyost/Bacomathiques).

In these projects, everything is written in LaTeX, then processed using this library.
Here's an [example output page](https://agreg.skyost.eu/developpements/caracterisation-reelle-de-gamma/).

Feel free to use it in your projects as well :wink:

## Usage

Install `that-latex-lib` and make sure the commands you use are on your `PATH`.
PDF generation needs `latexmk` and LuaLaTeX, SVG conversion needs `pdftocairo`,
and HTML conversion needs Pandoc. Use trusted LaTeX sources.

```js
import { PdfGenerator } from 'that-latex-lib/pdf'
import { PandocTransformer } from 'that-latex-lib/pandoc'

const pdf = new PdfGenerator().generate('lessons/algebra.tex', 'previous-build')
const page = await new PandocTransformer().transform('lessons/algebra.tex')
```

The root import still exports the whole library. Import `/checksums`, `/commands`,
`/generators`, `/pdf`, `/svg`, `/images`, `/pandoc` or `/katex` directly to avoid loading
MathJax and its type declarations. Use `/mathjax` for the MathJax renderer.
With TypeScript 6 and strict declaration checking, MathJax 4.1.3 reports type
errors through the root and MathJax imports. The specialized imports above
work with `skipLibCheck: false`.
The [tests](https://github.com/Skyost/ThatLatexLib/blob/main/tests/) include complete examples.

### Reusing a previous build

The PDF generator writes `name.pdf` and `name.checksums` alongside the source.
Keep both files in the previous build directory to reuse a matching PDF. The
optional third argument to `generate` selects a different cache basename.
With `generateIfExists: false` an existing local PDF is kept even if it is out
of date. In that case unverified checksums are not returned, and `wasCached` is
only true for a verified match.

The default calculator follows literal `\input`, `\include` and `\includegraphics`
references. It checks paths relative to the compilation directory and recognizes
literal `\graphicspath{{images/}{plots/}}` directories. The scanner does not
expand TeX macros. Supplying `latexIncludeCommands` replaces the default list.

```js
import { LatexChecksumsCalculator, LatexIncludeCommand } from 'that-latex-lib/checksums'
import { PdfGenerator } from 'that-latex-lib/pdf'

const checksumsCalculator = new LatexChecksumsCalculator({
  latexIncludeCommands: [
    ...LatexIncludeCommand.defaultLatexIncludeCommands,
    LatexIncludeCommand.includeGraphics(['images', '../shared/plots']),
    new LatexIncludeCommand('usepackage', { extensions: ['.sty'] })
  ]
})
const generator = new PdfGenerator({ checksumsCalculator })
```

An SVG has its own `name.svg.checksums` file. Keep it with the SVG so that
extensionless image references can distinguish generated images from authored
ones. A changed PDF, edited SVG or changed optimization settings invalidate the
conversion. Custom SVGO plugin objects trigger a fresh conversion.

### Extracted illustrations

Each source document gets a stable `latex-<id>` subdirectory under the configured
output directory. Copy this directory with its metadata when caching a build.
Regenerate the HTML once when migrating from the old flat image paths.
Compilation uses a temporary directory, while relative paths in the template
still resolve from the configured output directory. Reserve the generated
subdirectory for the library.

### Large documents

Commands capture up to 16 MiB per output stream by default. Set `maxBuffer` in
bytes on the command to change this limit. To write raw Pandoc HTML directly
to a stream without buffering the output or applying DOM transformations,
use `runToStream`. It closes the destination and rejects on errors.

```js
import { createWriteStream, readFileSync } from 'node:fs'
import { PandocCommand } from 'that-latex-lib/commands'

const latexContent = readFileSync('lessons/algebra.tex', 'utf8')
await new PandocCommand().runToStream('lessons', latexContent, createWriteStream('lesson.html'))
```

### Development

Run `npm ci`, `npm test`, `npm run lint` and `npm run test:package`. The last
command builds the package through `prepack`, imports the archived entry points
and checks a TypeScript consumer. It requires `tar`.

### Publishing a release

From a clean, up-to-date `main` branch, sign in with `npm login` and set
`GITHUB_TOKEN` to a token with contents write access to this repository.
Use the same explicit version for the preview and the release.

```sh
npm run release:preview -- X.Y.Z
npm run release -- X.Y.Z
```

`release-it` runs lint and tests, updates both npm manifests, and checks the
packed library. Confirm the prompts to publish on npm, push the release
commit and annotated `vX.Y.Z` tag together, and create the GitHub release.
The preview shows the planned commands without running the build or publishing.

## License

Licensed under the MIT license. See [here](https://github.com/Skyost/ThatLatexLib/blob/main/LICENSE).
