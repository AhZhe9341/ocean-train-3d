import { OceanTrainApp } from './app/OceanTrainApp.js';

window.addEventListener('load', () => {
  try {
    new OceanTrainApp(document.getElementById('canvas-container'));
  } catch (err) {
    console.error('OceanTrain initialization failed:', err);
    const box = document.getElementById('error-box');
    if (box) {
      box.textContent = `WebGL2 渲染初始化失败：${err.message || err}`;
      box.classList.remove('hidden');
    }
  }
});
