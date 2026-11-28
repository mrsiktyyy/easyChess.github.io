/* Загружает chess.js поочерёдно с нескольких CDN и только затем запускает игру. */
(() => {
  const sources = [
    'https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js',
    'https://cdn.jsdelivr.net/npm/chess.js@0.10.3/chess.min.js',
    'https://unpkg.com/chess.js@0.10.3/chess.min.js'
  ];
  const showError = () => {
    const box = document.getElementById('engineError');
    if (!box) return;
    box.hidden = false;
    box.textContent = 'Не удалось загрузить шахматный движок. Проверьте подключение к интернету и обновите страницу.';
    const play = document.getElementById('bBot');
    if (play) play.disabled = true;
  };
  const loadApp = () => {
    const app = document.createElement('script');
    app.src = './assets/js/app.js';
    app.onerror = showError;
    document.body.appendChild(app);
  };
  const loadEngine = index => {
    if (index >= sources.length) return showError();
    const script = document.createElement('script');
    script.src = sources[index];
    script.onload = () => {
      if (typeof window.Chess === 'function') loadApp();
      else loadEngine(index + 1);
    };
    script.onerror = () => loadEngine(index + 1);
    document.head.appendChild(script);
  };
  loadEngine(0);
})();
