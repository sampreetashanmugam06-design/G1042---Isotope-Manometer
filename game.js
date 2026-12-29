"use strict";

const canvas = document.getElementById("gameCanvas");
const context = canvas.getContext("2d");
const GAME_WIDTH = 960;
const GAME_HEIGHT = 540;
const KEY_BINDINGS = new Map([
  ["arrowup", "up"],
  ["w", "up"],
  ["arrowdown", "down"],
  ["s", "down"],
  ["arrowleft", "left"],
  ["a", "left"],
  ["arrowright", "right"],
  ["d", "right"],
]);
const input = {
  keysDown: new Set(),
  pointer: {
    x: 0,
    y: 0,
    isDown: false,
    lastClick: null,
  },
};

let previousFrameTime = 0;
let elapsedTime = 0;

function updatePointerPosition(event) {
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    return;
  }

  input.pointer.x = Math.max(
    0,
    Math.min(GAME_WIDTH, ((event.clientX - rect.left) / rect.width) * GAME_WIDTH)
  );
  input.pointer.y = Math.max(
    0,
    Math.min(GAME_HEIGHT, ((event.clientY - rect.top) / rect.height) * GAME_HEIGHT)
  );
}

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

function handleKeyDown(event) {
  const action = event.code === "Space"
    ? "space"
    : KEY_BINDINGS.get(event.key.toLowerCase());
  if (!action) {
    return;
  }

  event.preventDefault();
  input.keysDown.add(action);
}

function handleKeyUp(event) {
  const action = event.code === "Space"
    ? "space"
    : KEY_BINDINGS.get(event.key.toLowerCase());
  if (action) {
    input.keysDown.delete(action);
  }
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

window.addEventListener("keydown", handleKeyDown);
window.addEventListener("keyup", handleKeyUp);
window.addEventListener("blur", () => {
  input.keysDown.clear();
  input.pointer.isDown = false;
});
window.addEventListener("pointerup", () => {
  input.pointer.isDown = false;
});
window.addEventListener("pointercancel", () => {
  input.pointer.isDown = false;
});
canvas.addEventListener("pointermove", updatePointerPosition);
canvas.addEventListener("pointerdown", (event) => {
  updatePointerPosition(event);
  input.pointer.isDown = true;
  canvas.focus({ preventScroll: true });
});
canvas.addEventListener("click", (event) => {
  updatePointerPosition(event);
  input.pointer.lastClick = { x: input.pointer.x, y: input.pointer.y };
});

resizeCanvas();
window.addEventListener("resize", resizeCanvas);

if ("ResizeObserver" in window) {
  const resizeObserver = new ResizeObserver(resizeCanvas);
  resizeObserver.observe(canvas.parentElement);
}

requestAnimationFrame(gameLoop);
