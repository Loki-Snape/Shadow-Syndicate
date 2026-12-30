(function () {
  const root = document.getElementById('location-root');
  if (!root) return;

  function fitShellHeight() {
    const nav = document.querySelector('nav');
    const navHeight = nav ? Math.ceil(nav.getBoundingClientRect().height) : 0;
    root.style.setProperty('--nav-h', navHeight + 'px');
  }

  window.addEventListener('resize', fitShellHeight);
  fitShellHeight();
})();
