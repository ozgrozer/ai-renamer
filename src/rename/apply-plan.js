const path = require('path')

const { divider } = require('./create-session')
const formatCount = require('../cli/format-count')
const toDisplayPath = require('../files/to-display-path')
const { exists, checkName, renameFile } = require('./rename-file')
const {
  readLog,
  markDone,
  plansFolder,
  findLatestLog,
  createRenameLog
} = require('./rename-log')

/*
  Renames the files to the names a dry run showed, saved in its plan, so
  the model is not asked again and the names are the ones that were seen.
  The last plan not applied yet is used, or the plan file given. A file is
  skipped when it is gone or its new name is taken by now. The renames go
  into a log like any run, so --undo puts them back. The plan is marked
  applied when every file got its new name
*/
const applyPlan = async ({ planPath }) => {
  const file = planPath
    ? path.resolve(planPath)
    : await findLatestLog({ folder: plansFolder, doneEnding: '.applied.csv' })
  if (!file) {
    console.log(
      '🟡 There is no dry run to apply. Run ai-renamer with --dry-run first'
    )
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

  console.log(`⚪ Renaming the files to the names in ${file}`)
  console.log(divider)

  const log = createRenameLog()
  let renamed = 0
  let failed = 0

  for (const { oldPath, newPath } of entries) {
    const oldName = toDisplayPath({ filePath: oldPath })
    const newName = path.basename(newPath)

    if (!(await exists({ filePath: oldPath }))) {
      failed += 1
      console.log(`🟡 Not found: ${oldName}`)
      continue
    }

    const state = await checkName({ filePath: oldPath, newPath })
    if (state === 'same') {
      console.log(`⚪ Already named: ${oldName}`)
      continue
    }
    if (state === 'taken') {
      failed += 1
      console.log(
        `🟡 Skipped: ${newName} is taken by another file now (${oldName})`
      )
      continue
    }

    try {
      await renameFile({ filePath: oldPath, newPath })
      await log.add({ oldPath, newPath })
      renamed += 1
      console.log(`🟢 Renamed: ${oldName} to ${newName}`)
    } catch (err) {
      failed += 1
      console.log(`🔴 ${err.message} (${oldName})`)
    }
  }

  console.log(divider)
  const total = formatCount({ count: entries.length, word: 'file' })
  console.log(`⚪ Renamed ${renamed} of ${total}`)
  if (log.getPath()) {
    console.log(`⚪ Saved the old names in ${log.getPath()}`)
    console.log('⚪ To put them back, run: npx ai-renamer --undo')
  }

  if (failed) {
    process.exitCode = 1
    console.log(
      '⚪ The plan is kept, so you can apply it again after fixing the files above'
    )
    return
  }
  await markDone({ logPath: file, ending: '.applied.csv' })
}

module.exports = applyPlan
