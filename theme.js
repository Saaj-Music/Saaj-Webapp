// One place to update the public operator details on all policy pages.
window.vismaadContact = {name:'Prannvat Singh', email:'prannvat2005@gmail.com'}
try {
  const theme = localStorage.getItem('vismaad-theme')
  if (theme) document.documentElement.dataset.theme = theme
} catch {}
if (!document.documentElement.dataset.theme)
  document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
