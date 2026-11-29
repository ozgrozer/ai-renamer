const formatCount = require('../cli/format-count')
const createConfirm = require('../cli/ask-confirm')
const { formatDuration } = require('./format-time')
const createTranscriber = require('./create-transcriber')
const { plansFolder, createRenameLog } = require('./rename-log')

const divider = '--------------------------------------------------'

/*
  What one run shares between its files: the settings, the log, the
  counts, the names a dry run already gave and whether the model still
  reads images. Used by rename-files.js and watch-folders.js
*/
const createSession = ({ run, naming, settings, canReadImages }) => {
  const confirm = run.confirm && !run.dryRun ? createConfirm() : null

  return {
    run,
    naming,
    confirm,
    settings,
    startedAt: Date.now(),
    log: createRenameLog(),
    plannedPaths: new Set(),
    askEach: Boolean(confirm),
    readsImages: canReadImages,
    counts: { failed: 0, renamed: 0, skipped: 0 },
    transcribe: createTranscriber({ settings, verbose: run.verbose }),
    // A dry run saves its names, so --apply can rename the files to them
    plan: run.dryRun ? createRenameLog({ folder: plansFolder }) : null
  }
}

const printSummary = ({ session }) => {
  const { run, log, counts, startedAt } = session
  const { renamed, skipped, failed } = counts
  const files = formatCount({ word: 'file', count: renamed })
  const time = formatDuration({ ms: Date.now() - startedAt })

  console.log(divider)
  if (run.dryRun) {
    console.log(
      `⚪ Dry run, nothing was renamed. ${files} would be renamed, ${skipped} skipped and ${failed} failed in ${time}`
    )
    if (session.plan.getPath()) {
      console.log(`⚪ Saved these names in ${session.plan.getPath()}`)
      console.log(
        '⚪ To rename the files to them without asking the AI again, run: npx ai-renamer --apply'
      )
    }
    return
  }

  console.log(
    `⚪ Renamed ${files}, skipped ${skipped} and ${failed} failed in ${time}`
  )
  if (log.getPath()) {
    console.log(`⚪ Saved the old names in ${log.getPath()}`)
    console.log('⚪ To put them back, run: npx ai-renamer --undo')
  }
}

module.exports = { divider, printSummary, createSession }
