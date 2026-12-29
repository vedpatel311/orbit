// Runs before first paint so the window never flashes the wrong theme.
(function () {
  var choice = 'system'
  try {
    choice = localStorage.getItem('orbit-theme') || 'system'
  } catch (e) {}
  var dark =
    choice === 'dark' ||
    (choice === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
})()
