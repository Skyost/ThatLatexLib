import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import { onTestFinished } from 'vitest'

export function workspace() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'that-latex-lib-'))
  onTestFinished(() => fs.rmSync(directory, { recursive: true, force: true }))
  return directory
}
