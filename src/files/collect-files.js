const path = require('path')
const fs = require('fs').promises

const getFileType = require('./get-file-type')
const matchPattern = require('./match-pattern')

// Folders that are never walked into. Hidden ones like .git are skipped by
// isSkippedName
const skippedFolders = ['node_modules']

// Hidden files and the lock files Office makes next to an open document
const isSkippedName = ({ name }) =>
  name.startsWith('.') || name.startsWith('~$')

const byName = (a, b) =>
  a.name.localeCompare(b.name, undefined, { numeric: true })

/*
  The files to rename from the paths given: files as they are and the files
  in folders, with their subfolders when includeSubdirectories is set.
  Returns the files with a type, the ones with an extension ai-renamer does
  not read, and the paths that do not exist
*/
const collectFiles = async ({ paths, patterns, includeSubdirectories }) => {
  const seen = new Set()
  const files = []
  const missing = []
  const unsupported = []

  const addFile = ({ root, filePath }) => {
    if (seen.has(filePath)) return
    seen.add(filePath)

    const relativePath = path.relative(root, filePath)
    if (!matchPattern({ patterns, relativePath })) return

    const fileType = getFileType({ filePath })
    if (!fileType) {
      unsupported.push(filePath)
      return
    }
    files.push({ root, filePath, fileType, displayPath: relativePath })
  }

  const walk = async ({ root, folder }) => {
    const entries = await fs.readdir(folder, { withFileTypes: true })

    for (const entry of entries.sort(byName)) {
      if (isSkippedName({ name: entry.name })) continue
      const entryPath = path.join(folder, entry.name)

      // Links are left alone, a link to a folder could loop
      if (entry.isFile()) {
        addFile({ root, filePath: entryPath })
      } else if (
        entry.isDirectory() &&
        includeSubdirectories &&
        !skippedFolders.includes(entry.name)
      ) {
        await walk({ root, folder: entryPath })
      }
    }
  }

  for (const inputPath of paths) {
    const resolved = path.resolve(String(inputPath))
    const stats = await fs.stat(resolved).catch(() => null)

    if (!stats) {
      missing.push(String(inputPath))
    } else if (stats.isDirectory()) {
      await walk({ root: resolved, folder: resolved })
    } else if (stats.isFile()) {
      addFile({ filePath: resolved, root: path.dirname(resolved) })
    }
  }

  return { files, missing, unsupported }
}

module.exports = collectFiles
module.exports.isSkippedName = isSkippedName
module.exports.skippedFolders = skippedFolders
