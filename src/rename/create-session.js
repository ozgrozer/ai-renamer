const formatCount = require('../cli/format-count')
const createConfirm = require('../cli/ask-confirm')
const { formatDuration } = require('./format-time')
const { createRenameLog } = require('./rename-log')
const createTranscriber = require('./create-transcriber')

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
    transcribe: createTranscriber({ settings, verbose: run.verbose })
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
