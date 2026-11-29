const path = require('path')
const fs = require('fs').promises

// What goes between a name and its number in each case style, like photo-2
const numberSeparators = {
  noCase: ' ',
  dotCase: '.',
  snakeCase: '_',
  capitalCase: ' ',
  sentenceCase: ' ',
  constantCase: '_',
  pascalSnakeCase: '_'
}

const getSeparator = ({ caseStyle }) => numberSeparators[caseStyle] ?? '-'

const addNumber = ({ name, number, caseStyle }) =>
  `${name}${getSeparator({ caseStyle })}${number}`

// Whether a name is the name with a number, like photo-2 for photo
const isNumberedName = ({ name, current, caseStyle }) => {
  const separator = getSeparator({ caseStyle })
  const escaped = `${name}${separator}`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${escaped}\\d+$`, 'i').test(current)
}

const toKey = ({ filePath }) => path.resolve(filePath).toLowerCase()

const exists = ({ filePath }) =>
  fs.lstat(filePath).then(
    () => true,
    () => false
  )

const isSameFile = async ({ filePath, otherPath }) => {
  try {
    const [a, b] = await Promise.all([fs.stat(filePath), fs.stat(otherPath)])
    return a.ino === b.ino && a.dev === b.dev
  } catch {
    return false
  }
}

/*
  Whether newPath can be used for the file: same (it already has this
  name), free, or taken by another file or by an earlier file of a dry run
  (plannedPaths). On macOS and Windows a name that only changes the letter
  case points to the same file, so it is free
*/
const checkName = async ({ filePath, newPath, plannedPaths }) => {
  if (path.resolve(newPath) === path.resolve(filePath)) return 'same'
  if (plannedPaths?.has(toKey({ filePath: newPath }))) return 'taken'
  if (!(await exists({ filePath: newPath }))) return 'free'

  const caseOnly = toKey({ filePath }) === toKey({ filePath: newPath })
  const sameFile =
    caseOnly && (await isSameFile({ filePath, otherPath: newPath }))
  return sameFile ? 'free' : 'taken'
}

// Checked again right before, a file may have taken the name since
const renameFile = async ({ filePath, newPath }) => {
  const state = await checkName({ filePath, newPath })
  if (state === 'taken') {
    throw new Error(`${path.basename(newPath)} exists now, nothing was renamed`)
  }
  await fs.rename(filePath, newPath)
}

module.exports = {
  toKey,
  exists,
  addNumber,
  checkName,
  renameFile,
  isNumberedName
}
