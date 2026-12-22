import * as path from 'path'
import * as fs from 'fs'

export const getFileName = (file: string): string => path.parse(file).name

export const isFile = (file: string): boolean => fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false

export const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
