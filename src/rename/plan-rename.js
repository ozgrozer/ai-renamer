const path = require('path')
const moment = require('moment')
const fs = require('fs').promises

const getNewName = require('../naming/get-new-name')
const convertFile = require('../convert/convert-file')
const { readFileValues } = require('../naming/template-name')
const { addNumber, checkName, isNumberedName } = require('./rename-file')

// The first answer and two more when the name is taken by another file
const maxAsks = 3

// The file's dates for the prompt, missing where a drive does not keep them
const readFileMetadata = async ({ filePath }) => {
  const stats = await fs.stat(filePath).catch(() => null)
  const format = ({ date }) =>
    date && date.getTime() > 0
      ? moment(date).format('YYYY-MM-DD HH:mm')
      : undefined

  const created = format({ date: stats?.birthtime })
  const modified = format({ date: stats?.mtime })
  return created || modified ? { created, modified } : null
}

/*
  The new name of a file. When the name is taken by another file the
  model is asked for another one, then a number is added like photo-2.
  Returns status ready with newPath, same when the file already has the
  name, or skipped with a reason
*/
const planRename = async ({
  file,
  naming,
  verbose,
  settings,
  transcribe,
  plannedPaths,
  canReadImages
}) => {
  const { filePath, fileType } = file
  const { template, fields } = naming
  const needsAi = !template || fields.length > 0
  const readsContent = needsAi && settings.source !== 'filename'

  const { frames } = settings
  const converted = readsContent
    ? await convertFile({ frames, filePath, fileType, transcribe })
    : null

  if (converted?.fileType === 'image' && canReadImages === false) {
    return {
      status: 'skipped',
      reason: `${settings.model} can't read images, pick a vision model with --model`
    }
  }

  const fileMetadata = readsContent
    ? await readFileMetadata({ filePath })
    : null
  // Without a converted file the photo date is read by readFileValues
  const exifData = converted ? converted.exifData || null : undefined
  const fileValues = template
    ? await readFileValues({ filePath, fileType, exifData })
    : null

  const ext = path.extname(filePath)
  const folder = path.dirname(filePath)
  const current = path.basename(filePath, ext)
  const { caseStyle } = settings
  const toPath = ({ name }) => path.join(folder, `${name}${ext}`)
  const ready = ({ name }) => ({ status: 'ready', newPath: toPath({ name }) })

  const previousNames = []
  let name = ''

  for (let ask = 0; ask < (needsAi ? maxAsks : 1); ask++) {
    name = await getNewName({
      file,
      naming,
      verbose,
      settings,
      converted,
      fileValues,
      fileMetadata,
      previousNames
    })

    const state = await checkName({
      filePath,
      plannedPaths,
      newPath: toPath({ name })
    })
    if (state === 'same') return { status: 'same' }
    if (state === 'free') return ready({ name })
    // A file renamed before to photo-2 keeps its name
    if (isNumberedName({ name, current, caseStyle })) return { status: 'same' }
    if (!previousNames.includes(name)) previousNames.push(name)
  }

  for (let number = 2; ; number++) {
    const numbered = addNumber({ name, number, caseStyle })
    const state = await checkName({
      filePath,
      plannedPaths,
      newPath: toPath({ name: numbered })
    })
    if (state === 'same') return { status: 'same' }
    if (state === 'free') return ready({ name: numbered })
  }
}

module.exports = planRename
module.exports.readFileMetadata = readFileMetadata
