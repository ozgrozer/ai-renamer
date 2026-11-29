const path = require('path')
const moment = require('moment')
const chokidar = require('chokidar')
const fs = require('fs').promises

const renameOne = require('./rename-one')
const getFileType = require('../files/get-file-type')
const matchPattern = require('../files/match-pattern')
const collectFiles = require('../files/collect-files')
const toDisplayPath = require('../files/to-display-path')
const { printSummary, createSession } = require('./create-session')
const { isSkippedName, skippedFolders } = require('../files/collect-files')

// A path ai-renamer just renamed a file to is skipped for this long, for
// drives without inodes
const ignoreDuration = 30 * 1000

// The file's device and inode, so a file renamed inside the folder is
// known by it. Some drives, like FAT, have no inodes
const readFileInfo = async ({ filePath }) => {
  try {
    const stats = await fs.stat(filePath, { bigint: true })
    const key = stats.ino ? `${stats.dev}:${stats.ino}` : null
    return { key, size: Number(stats.size) }
  } catch {
    return null
  }
}

/*
  Keeps running and renames the files that come into the folders, one at
  a time, like the watch folder of the desktop app. The files that are
  there when it starts are left alone, and so are files only renamed in
  the folder (by the user or by ai-renamer itself), known by their inode.
  An empty file, like the one Firefox makes while it downloads, is renamed
  when its content arrives. Stops with Ctrl+C
*/
const watchFolders = async ({
  run,
  naming,
  folders,
  settings,
  canReadImages
}) => {
  const session = createSession({ run, naming, settings, canReadImages })
  const { patterns } = run
  const { includeSubdirectories } = settings
  const known = new Set()
  const empty = new Set()
  const queued = new Set()
  const ignored = new Set()
  let queue = Promise.resolve()
  let stopping = false
  let resolveStopped
  const stopped = new Promise(resolve => (resolveStopped = resolve))

  // The watched folder a file is in, the deepest one when they nest
  const findRoot = ({ filePath }) =>
    folders
      .filter(folder => filePath.startsWith(`${folder}${path.sep}`))
      .sort((a, b) => b.length - a.length)[0]

  // The file as renameOne takes it, or null when it is not renamed
  const toFile = ({ filePath }) => {
    const root = findRoot({ filePath })
    const fileType = getFileType({ filePath })
    if (
      !root ||
      !fileType ||
      isSkippedName({ name: path.basename(filePath) })
    ) {
      return null
    }

    const relativePath = path.relative(root, filePath)
    if (!matchPattern({ patterns, relativePath })) return null
    return { root, filePath, fileType, displayPath: relativePath }
  }

  const ignorePath = ({ filePath }) => {
    const resolved = path.resolve(filePath)
    ignored.add(resolved)
    // Runs 30 seconds later, after the tests are done
    /* node:coverage ignore next */
    setTimeout(() => ignored.delete(resolved), ignoreDuration).unref()
  }

  const stop = async () => {
    if (stopping) return
    stopping = true
    await watcher.close()
    // A question --confirm is asking ends as quit
    session.confirm?.close()
    await queue
    resolveStopped()
  }

  const processFile = async ({ filePath }) => {
    if (stopping) return
    // The file was moved or deleted before its turn came
    const info = await readFileInfo({ filePath })
    const file = toFile({ filePath })
    if (!info || !file) return
    if (info.key) known.add(info.key)

    const step = `[${moment().format('HH:mm:ss')}]`
    if (info.size === 0) {
      empty.add(filePath)
      console.log(
        `⚪ ${step} Waiting for ${file.displayPath} to get its content`
      )
      return
    }

    const { quit, newPath } = await renameOne({ file, step, session })
    if (newPath) ignorePath({ filePath: newPath })
    if (quit) stop()
  }

  // Files are renamed one at a time
  const queueFile = ({ filePath }) => {
    if (queued.has(filePath)) return
    queued.add(filePath)
    queue = queue
      .then(() => processFile({ filePath }))
      // renameOne handles its errors, this keeps the queue going if not
      /* node:coverage ignore next */
      .catch(err => console.log(`🔴 ${err.message}`))
      .finally(() => queued.delete(filePath))
  }

  const onAdd = async ({ filePath }) => {
    if (!toFile({ filePath })) return
    const info = await readFileInfo({ filePath })
    if (!info) return

    const isKnown = info.key && known.has(info.key)
    if (info.key) known.add(info.key)
    if (isKnown || ignored.has(path.resolve(filePath))) return
    queueFile({ filePath })
  }

  // The files already there, by inode. Empty ones are still downloading
  const { files } = await collectFiles({
    paths: folders,
    includeSubdirectories
  })
  for (const { filePath } of files) {
    const info = await readFileInfo({ filePath })
    if (info?.size === 0) empty.add(filePath)
    else if (info?.key) known.add(info.key)
  }

  const watcher = chokidar.watch(folders, {
    ignoreInitial: true,
    ...(!includeSubdirectories && { depth: 0 }),
    awaitWriteFinish: { pollInterval: 200, stabilityThreshold: 2000 },
    ignored: (filePath, stats) => {
      if (folders.includes(filePath)) return false
      const name = path.basename(filePath)
      const isSkippedFolder =
        stats?.isDirectory() && skippedFolders.includes(name)
      return isSkippedName({ name }) || Boolean(isSkippedFolder)
    }
  })

  watcher.on('add', filePath => onAdd({ filePath }))
  watcher.on('change', filePath => {
    if (empty.delete(filePath)) queueFile({ filePath })
  })
  // Errors of the system, like too many open files
  /* node:coverage ignore next */
  watcher.on('error', err => console.log(`🔴 ${err.message}`))

  await new Promise(resolve => watcher.on('ready', resolve))
  const names = folders.map(folder => toDisplayPath({ filePath: folder }))
  console.log(
    `⚪ Watching ${names.join(', ')} for new files. Press Ctrl+C to stop`
  )

  // A second Ctrl+C stops at once, without waiting for the file in work
  const onSignal = () => (stopping ? process.exit(130) : stop())
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)

  await stopped
  process.off('SIGINT', onSignal)
  process.off('SIGTERM', onSignal)

  printSummary({ session })
  if (session.counts.failed) process.exitCode = 1
}

module.exports = watchFolders
