// Contact details are configured once for the web preview, in theme.js.
const operator = window.vismaadContact
if (operator?.name) {
  for (const el of document.querySelectorAll('[data-operator]')) el.textContent = operator.name
}
if (operator?.email) {
  for (const el of document.querySelectorAll('[data-contact]')) {
    const link = document.createElement('a')
    link.href = 'mailto:' + operator.email
    link.textContent = operator.email
    el.replaceChildren(link)
  }
}
