const path = require('path')

// A path as it is shown: inside the current folder without it, else in full
const toDisplayPath = ({ filePath }) => {
  const relative = path.relative(process.cwd(), filePath)
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative)
    ? relative
    : filePath
}

module.exports = toDisplayPath
