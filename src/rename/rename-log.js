const path = require('path')
const moment = require('moment')
const fs = require('fs').promises

const { configFolder } = require('../cli/config')

// One csv file for each run, so a run can be undone
const logsFolder = path.join(configFolder, 'logs')
// One csv file for each dry run, the names --apply renames the files to
const plansFolder = path.join(configFolder, 'plans')

const escapeCsv = ({ value }) =>
  /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value

// The rows of a csv file, quoted values can have commas and new lines
const parseCsv = ({ text }) => {
  const rows = []
  let row = []
  let value = ''
  let quoted = false

  for (let index = 0; index < text.length; index++) {
    const char = text[index]

    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        value += '"'
        index += 1
      } else if (char === '"') quoted = false
      else value += char
    } else if (char === '"') {
      quoted = true
    } else if (char === ',') {
      row.push(value)
      value = ''
    } else if (char === '\n') {
      rows.push([...row, value.replace(/\r$/, '')])
      row = []
      value = ''
    } else {
      value += char
    }
  }

  if (value || row.length) rows.push([...row, value])
  return rows
}

// A new file named by the time, like 2026-11-29_14-03-22.csv, with _2 when a
// run in the same second has that name. The tests give their own folder and name
const createLogPath = async ({
  folder = logsFolder,
  name = moment().format('YYYY-MM-DD_HH-mm-ss')
} = {}) => {
  for (let number = 1; ; number++) {
    const logPath = path.join(
      folder,
      `${name}${number > 1 ? `_${number}` : ''}.csv`
    )
    const taken = await fs.access(logPath).then(
      () => true,
      () => false
    )
    if (!taken) return logPath
  }
}

/*
  The log of a run, or the plan of a dry run in plansFolder. The file is
  made at the first rename and every rename is added as it happens, so the
  log is complete even if the run stops
*/
const createRenameLog = ({ folder = logsFolder } = {}) => {
  let logPath = null

  const add = async ({ oldPath, newPath }) => {
    if (!logPath) {
      await fs.mkdir(folder, { recursive: true })
      logPath = await createLogPath({ folder })
      await fs.writeFile(logPath, 'datetime,old,new\n')
    }
    const values = [moment().format(), oldPath, newPath]
    await fs.appendFile(
      logPath,
      `${values.map(value => escapeCsv({ value })).join(',')}\n`
    )
  }

  return { add, getPath: () => logPath }
}

/*
  The log of the last run that is not undone yet, or with plansFolder and
  .applied.csv the plan of the last dry run that is not applied yet
*/
const findLatestLog = async ({
  folder = logsFolder,
  doneEnding = '.undone.csv'
} = {}) => {
  const names = await fs.readdir(folder).catch(() => [])
  const latest = names
    .filter(name => name.endsWith('.csv') && !name.endsWith(doneEnding))
    .sort()
    .pop()
  return latest ? path.join(folder, latest) : null
}

const readLog = async ({ logPath }) => {
  const rows = parseCsv({ text: await fs.readFile(logPath, 'utf8') })
  return rows
    .slice(1)
    .filter(row => row.length >= 3 && row[1] && row[2])
    .map(([datetime, oldPath, newPath]) => ({ datetime, oldPath, newPath }))
}

// An undone log or an applied plan stays as a record but is not used again
const markDone = ({ logPath, ending = '.undone.csv' }) =>
  fs.rename(logPath, logPath.replace(/\.csv$/i, ending))

module.exports = {
  readLog,
  parseCsv,
  markDone,
  logsFolder,
  plansFolder,
  createLogPath,
  findLatestLog,
  createRenameLog
}
