// The case styles as people write them, like kebab-case, and the function
// of the change-case library each one uses inside ai-renamer
const caseStyles = {
  'camel-case': 'camelCase',
  'capital-case': 'capitalCase',
  'constant-case': 'constantCase',
  'dot-case': 'dotCase',
  'kebab-case': 'kebabCase',
  'no-case': 'noCase',
  'pascal-case': 'pascalCase',
  'pascal-snake-case': 'pascalSnakeCase',
  'sentence-case': 'sentenceCase',
  'snake-case': 'snakeCase',
  'train-case': 'trainCase'
}

const caseNames = Object.keys(caseStyles)

/*
  The change-case function of a case style written like kebab-case, or
  like kebabCase as before 2.0 and in older saved settings. null for a
  word that is not a case style
*/
const readCaseStyle = ({ value }) => {
  const text = String(value || '')
    .trim()
    .toLowerCase()
  if (caseStyles[text]) return caseStyles[text]
  return (
    Object.values(caseStyles).find(style => style.toLowerCase() === text) ||
    null
  )
}

// The name shown and saved, like kebab-case for kebabCase
const toCaseName = ({ caseStyle }) =>
  caseNames.find(name => caseStyles[name] === caseStyle)

module.exports = { caseNames, toCaseName, readCaseStyle }
