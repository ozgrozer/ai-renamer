const { readTemplate } = require('../naming/template-name')

// A saved template's name, like insurance or tax-forms
const namePattern = /^[a-z0-9][a-z0-9-]*$/

/*
  Saves the template of --template (a pattern or a saved one) under name.
  Returns the new config, or an error message
*/
const saveTemplate = ({ name, value, config, dateFormat }) => {
  const key = String(name || '')
    .trim()
    .toLowerCase()
  if (!namePattern.test(key)) {
    return {
      error: `"${name}" can't be a template name. Use lowercase letters, numbers and dashes, like tax-forms`
    }
  }
  if (!value) {
    return {
      error: `Give the template to save with --template, like --template "{date}_{company}" --save-template ${key}`
    }
  }

  const { error, template } = readTemplate({
    value,
    dateFormat,
    savedTemplates: config.templates
  })
  if (error) return { error }

  const saved = {
    pattern: template.pattern,
    dateFormat: template.dateFormat,
    ...(template.fields.length && { fields: template.fields })
  }
  return {
    template: saved,
    config: { ...config, templates: { ...config.templates, [key]: saved } }
  }
}

const deleteTemplate = ({ name, config }) => {
  const key = String(name || '')
    .trim()
    .toLowerCase()
  if (!config.templates?.[key]) {
    return { error: `There is no saved template named "${name}"` }
  }

  const templates = { ...config.templates }
  delete templates[key]
  const next = { ...config, templates }
  // A template that was in use is not used any more
  if (next.template === key) delete next.template
  return { config: next }
}

const printTemplates = ({ savedTemplates }) => {
  const saved = Object.entries(savedTemplates || {})
  const example =
    '   ai-renamer --template "{date}_{company}_{title}" --save-template my-template'

  if (!saved.length) {
    console.log('⚪ You have no templates yet. Save one with:')
    console.log(example)
    return
  }

  const width = Math.max(...saved.map(([name]) => name.length))
  console.log('⚪ Your templates:')
  saved.forEach(([name, template]) =>
    console.log(`   ${name.padEnd(width + 2)}${template.pattern}`)
  )
  console.log('⚪ Use one with --template <name>')
}

module.exports = {
  namePattern,
  saveTemplate,
  deleteTemplate,
  printTemplates
}
