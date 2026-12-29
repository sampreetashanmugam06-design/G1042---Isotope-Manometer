"use strict";

const canvas = document.getElementById("gameCanvas");
const context = canvas.getContext("2d");
const GAME_WIDTH = 960;
const GAME_HEIGHT = 540;
const GAME_STATES = Object.freeze({
  start: "start",
  playing: "playing",
  levelComplete: "levelcomplete",
  win: "win",
  gameOver: "gameover",
});
const STATE_TRANSITIONS = Object.freeze({
  start: ["playing"],
  playing: ["levelcomplete", "win", "gameover"],
  levelcomplete: ["playing", "win", "gameover"],
  win: ["playing"],
  gameover: ["playing"],
});
const STATE_PRESENTATION = Object.freeze({
  start: {
    eyebrow: "Simulation ready",
    title: "Initialize chamber",
    message: "Press Space or select below to begin.",
    action: "Start simulation",
  },
  levelcomplete: {
    eyebrow: "Sector secured",
    title: "Level complete",
    message: "The chamber is stable. Continue when you are ready.",
    action: "Continue simulation",
  },
  win: {
    eyebrow: "Mission complete",
    title: "Research complete",
    message: "All simulation objectives have been completed.",
    action: "Run simulation again",
  },
  gameover: {
    eyebrow: "Simulation halted",
    title: "Containment lost",
    message: "The run has ended. Restart to try again.",
    action: "Restart simulation",
  },
});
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

const gameOverlay = document.getElementById("gameOverlay");
const stateEyebrow = document.getElementById("stateEyebrow");
const stateTitle = document.getElementById("stateTitle");
const stateMessage = document.getElementById("stateMessage");
const stateAction = document.getElementById("stateAction");

let previousFrameTime = 0;
let elapsedTime = 0;
let currentState = GAME_STATES.start;

function transitionTo(nextState) {
  if (!STATE_TRANSITIONS[currentState].includes(nextState)) {
    throw new Error(`Invalid game state transition: ${currentState} -> ${nextState}`);
  }

  currentState = nextState;
  renderGameState();
}

function renderGameState() {
  const isPlaying = currentState === GAME_STATES.playing;
  gameOverlay.hidden = isPlaying;
  gameOverlay.setAttribute("aria-hidden", String(isPlaying));

  if (isPlaying) {
    return;
  }

  const presentation = STATE_PRESENTATION[currentState];
  stateEyebrow.textContent = presentation.eyebrow;
  stateTitle.textContent = presentation.title;
  stateMessage.textContent = presentation.message;
  stateAction.textContent = presentation.action;
}

function activateCurrentState() {
  switch (currentState) {
    case GAME_STATES.start:
      gameManager.start();
      break;
    case GAME_STATES.levelComplete:
      gameManager.continueLevel();
      break;
    case GAME_STATES.win:
    case GAME_STATES.gameOver:
      gameManager.restart();
      break;
  }
}

const gameManager = Object.freeze({
  get state() {
    return currentState;
  },
  start() {
    elapsedTime = 0;
    transitionTo(GAME_STATES.playing);
  },
  levelComplete() {
    transitionTo(GAME_STATES.levelComplete);
  },
  continueLevel() {
    transitionTo(GAME_STATES.playing);
  },
  win() {
    transitionTo(GAME_STATES.win);
  },
  gameOver() {
    transitionTo(GAME_STATES.gameOver);
  },
  restart() {
    elapsedTime = 0;
    transitionTo(GAME_STATES.playing);
  },
});
window.gameManager = gameManager;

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
  if (currentState !== GAME_STATES.playing) {
    return;
  }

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
  if (action === "space" && !event.repeat) {
    activateCurrentState();
  }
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
  activateCurrentState();
});
stateAction.addEventListener("click", activateCurrentState);

renderGameState();
resizeCanvas();
window.addEventListener("resize", resizeCanvas);

if ("ResizeObserver" in window) {
  const resizeObserver = new ResizeObserver(resizeCanvas);
  resizeObserver.observe(canvas.parentElement);
}

requestAnimationFrame(gameLoop);
