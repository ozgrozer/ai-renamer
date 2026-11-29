const path = require('path')
const fs = require('fs').promises

const formatCount = require('../cli/format-count')
const { exists, checkName } = require('./rename-file')
const toDisplayPath = require('../files/to-display-path')
const { readLog, markUndone, findLatestLog } = require('./rename-log')

/*
  Puts back the names of a run, the last one or the one of the log file
  given, in the reverse order. A file is skipped when it is gone or when
  its old name is taken again. The log is marked undone when every file
  got its name back, so the next --undo goes one run further back
*/
const undoRenames = async ({ logPath }) => {
  const file = logPath ? path.resolve(logPath) : await findLatestLog()
  if (!file) {
    console.log('🟡 There is no run to undo')
    return
  }

  let entries
  try {
    entries = await readLog({ logPath: file })
  } catch (err) {
    console.log(`🔴 Could not read ${file}: ${err.message}`)
    process.exitCode = 1
    return
  }

  console.log(`⚪ Undoing the renames in ${file}`)
  console.log('--------------------------------------------------')

  let undone = 0
  let failed = 0

  for (const { oldPath, newPath } of entries.reverse()) {
    const oldName = toDisplayPath({ filePath: oldPath })
    const newName = toDisplayPath({ filePath: newPath })

    if (!(await exists({ filePath: newPath }))) {
      failed += 1
      console.log(`🟡 Not found: ${newName}`)
      continue
    }

    const state = await checkName({ filePath: newPath, newPath: oldPath })
    if (state === 'taken') {
      failed += 1
      console.log(`🟡 Skipped: ${oldName} exists again`)
      continue
    }

    try {
      await fs.rename(newPath, oldPath)
      undone += 1
      console.log(`🟢 Renamed back: ${newName} to ${path.basename(oldPath)}`)
    } catch (err) {
      failed += 1
      console.log(`🔴 ${err.message} (${newName})`)
    }
  }

  console.log('--------------------------------------------------')
  const total = formatCount({ count: entries.length, word: 'file' })
  console.log(`⚪ Renamed back ${undone} of ${total}`)

  if (failed) {
    process.exitCode = 1
    console.log(
      '⚪ The log is kept, so you can try again after fixing the files above'
    )
    return
  }
  await markUndone({ logPath: file })
}

module.exports = undoRenames
