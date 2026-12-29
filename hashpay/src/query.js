export const query = () => new URLSearchParams(window.location.hash.split('?')[1] || '');
