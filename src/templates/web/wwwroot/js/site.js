const menuButton = document.querySelector('.ui-menu-btn');
const menu = document.getElementById('menu');

menuButton?.addEventListener('click', () => {
  const isOpen = menu.classList.toggle('is-open');
  menuButton.setAttribute('aria-expanded', String(isOpen));
});
