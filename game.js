"use strict";

const canvas = document.getElementById("gameCanvas");
const context = canvas.getContext("2d");
const GAME_WIDTH = 960;
const GAME_HEIGHT = 540;

let previousFrameTime = 0;
let elapsedTime = 0;

function resizeCanvas() {
  const { width, height } = canvas.getBoundingClientRect();
  if (width === 0 || height === 0) {
    return;
  }

  const pixelRatio = window.devicePixelRatio || 1;
  const backingWidth = Math.round(width * pixelRatio);
  const backingHeight = Math.round(height * pixelRatio);

  if (canvas.width === backingWidth && canvas.height === backingHeight) {
    return;
  }

  canvas.width = backingWidth;
  canvas.height = backingHeight;
  context.setTransform(
    backingWidth / GAME_WIDTH,
    0,
    0,
    backingHeight / GAME_HEIGHT,
    0,
    0
  );
}

function update(deltaTime) {
  elapsedTime += deltaTime;
}

function render() {
  context.clearRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
  context.fillStyle = "#09131e";
  context.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
}

function gameLoop(timestamp) {
  const deltaTime = previousFrameTime === 0
    ? 0
    : Math.min((timestamp - previousFrameTime) / 1000, 0.1);
  previousFrameTime = timestamp;

  update(deltaTime);
  render();
  requestAnimationFrame(gameLoop);
}

resizeCanvas();
window.addEventListener("resize", resizeCanvas);

if ("ResizeObserver" in window) {
  const resizeObserver = new ResizeObserver(resizeCanvas);
  resizeObserver.observe(canvas.parentElement);
}

requestAnimationFrame(gameLoop);
