// A count with its word, like 1 file or 3 files
const formatCount = ({ count, word }) =>
  `${count} ${word}${count === 1 ? '' : 's'}`

module.exports = formatCount
