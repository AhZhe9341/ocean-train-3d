import { OceanTrainApp } from './app/OceanTrainApp.js';

let app = null;

function mountApp() {
  if (app) {
    app.dispose();
    app = null;
  }
  try {
    app = new OceanTrainApp(document.getElementById('canvas-container'));
  } catch (err) {
    console.error('OceanTrain initialization failed:', err);
    const box = document.getElementById('error-box');
    if (box) {
      box.textContent = `WebGL2 渲染初始化失败：${err.message || err}`;
      box.classList.remove('hidden');
    }
  }
}

if (document.readyState === 'complete') {
  mountApp();
} else {
  window.addEventListener('load', mountApp, { once: true });
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    if (app) {
      app.dispose();
      app = null;
    }
  });
}
