"use strict";

const canvas = document.getElementById("gameCanvas");
const context = canvas.getContext("2d");
const GAME_WIDTH = 960;
const GAME_HEIGHT = 540;
const MIN_PRESSURE = 0;
const MAX_PRESSURE = 1.5;
const PRESSURE_STEP = 0.05;
const CLEAN_PASS_TIME_BONUS_SECONDS = 10;
const TANK_BLOWOUT_THRESHOLD_MPA = 3;
const TANK_PRESSURE_RISE_MPA_PER_SECOND = 0.02;
const INITIAL_TANK_PRESSURES_MPA = Object.freeze([2.4, 1.8]);
const HAZARD_RING_RADIUS = 150;
const HAZARD_ANGULAR_SPEED = 0.9;
const HAZARD_PARTICLE_INTERVAL = 0.045;
const HAZARD_PARTICLE_LIFETIME = 1.1;
const HAZARD_COLLISION_RADIUS = 18;
const HAZARD_START_ANGLE = Math.PI / 2;
const KEY_REPEAT_DELAY_SECONDS = 0.32;
const KEY_REPEAT_INTERVAL_SECONDS = 0.11;
const INITIAL_UNIT_PRESSURES = Object.freeze([0.42, 0.28]);
let unitPressures = [...INITIAL_UNIT_PRESSURES];
let tankPressuresMpa = [...INITIAL_TANK_PRESSURES_MPA];
const hazardParticles = [];
let hazardAngle = 0;
let hazardSpawnAccumulator = 0;
const LEVELS = Object.freeze([
  Object.freeze({
    id: 1,
    name: "Tutorial Room: Single Target",
    type: "Tutorial",
    roomLabel: "TUTORIAL ROOM",
    objective: "Lower the target pressure into the ±0.05 kPa clean-pass band.",
    equalizeThreshold: 0.05,
    trailCollisionEnabled: false,
    targets: Object.freeze([
      Object.freeze({
        id: "target-a",
        label: "Target A",
        position: Object.freeze({ x: 480, y: 120 }),
      }),
    ]),
  }),
  Object.freeze({
    id: 2,
    name: "Dual-Target Arena",
    type: "Split-lane",
    roomLabel: "SPLIT-LANE ARENA · 30s",
    timeLimitSeconds: 30,
    objective: "Equalize both lane targets within ±0.05 kPa before the 30-second timer expires. Trail contact briefly blocks the affected route.",
    equalizeThreshold: 0.05,
    trailCollisionEnabled: true,
    targets: Object.freeze([
      Object.freeze({
        id: "target-a",
        label: "Lane A",
        color: "#65e0e8",
        position: Object.freeze({ x: 340, y: 270 }),
      }),
      Object.freeze({
        id: "target-b",
        label: "Lane B",
        color: "#f0c578",
        position: Object.freeze({ x: 620, y: 270 }),
      }),
    ]),
  }),
]);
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
    eyebrow: "Cyclotron pressure challenge",
    title: "Isotope Manometer",
    message: "Stabilize target pressures and chain clean passes.",
    action: "Play",
  },
  levelcomplete: {
    eyebrow: "Threshold achieved",
    title: "Clean pass!",
    message: "",
    action: "Continue",
  },
  win: {
    eyebrow: "Mission complete",
    title: "Campaign complete",
    message: "All simulation objectives have been completed.",
    action: "Play again",
  },
  gameover: {
    eyebrow: "Simulation failed",
    title: "Game over",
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
  keysDown: new Map(),
  keyRepeatTimers: new Map(),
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
const levelLabel = document.getElementById("levelLabel");
const levelTitle = document.getElementById("levelTitle");
const levelObjective = document.getElementById("levelObjective");
const levelNumber = document.getElementById("levelNumber");
const targetCount = document.getElementById("targetCount");
const activeUnitLabel = document.getElementById("activeUnitLabel");
const activePlayerLabel = document.getElementById("activePlayerLabel");
const comboLabel = document.getElementById("comboCount");
const playerOneScore = document.getElementById("playerOneScore");
const playerTwoScore = document.getElementById("playerTwoScore");
const timerDisplay = document.getElementById("timerDisplay");
const timerBonus = document.getElementById("timerBonus");
const tankStatusIndicator = document.getElementById("tankStatusIndicator");
const tankStatusText = document.getElementById("tankStatusText");
const labStatus = document.querySelector(".lab-status");
const controlHint = document.getElementById("controlHint");
const stabilityValue = document.getElementById("stabilityValue");
const stabilityMeter = document.getElementById("stabilityMeter");
const stabilityFill = document.getElementById("stabilityFill");

let previousFrameTime = 0;
let elapsedTime = 0;
let timeRemaining = 0;
let timerBonusTimeout = 0;
let currentState = GAME_STATES.start;
let currentLevelIndex = 0;
let activeUnitIndex = 0;
let currentPlayerIndex = 0;
let comboCount = 0;
let playerScores = [0, 0];
let blownTankIndex = null;

function getCurrentLevel() {
  return LEVELS[currentLevelIndex];
}

function getPlayerName(index) {
  return `Player ${index + 1}`;
}

function clearHeldInput() {
  input.keysDown.clear();
  input.keyRepeatTimers.clear();
  input.pointer.isDown = false;
}

function hasActiveCountdown() {
  return getCurrentLevel().timeLimitSeconds !== undefined;
}

function isUnitBlocked(unitIndex) {
  if (
    currentState !== GAME_STATES.playing
    || !getCurrentLevel().trailCollisionEnabled
  ) {
    return false;
  }

  const target = getCurrentLevel().targets[unitIndex];
  if (!target) {
    return false;
  }

  return hazardParticles.some((particle) => {
    const deltaX = target.position.x - particle.x;
    const deltaY = target.position.y - particle.y;
    const collisionDistance = HAZARD_COLLISION_RADIUS + particle.size;
    return deltaX * deltaX + deltaY * deltaY <= collisionDistance * collisionDistance;
  });
}

function renderActiveUnitStatus() {
  const activeUnit = getCurrentLevel().targets[activeUnitIndex];
  const status = isUnitBlocked(activeUnitIndex) ? " · BLOCKED" : "";
  activeUnitLabel.textContent = `${activeUnit.label}${status}`;
}

function resetTankPressures() {
  tankPressuresMpa = [...INITIAL_TANK_PRESSURES_MPA];
  blownTankIndex = null;
  renderTankStatus();
}

function resetHazard() {
  hazardParticles.length = 0;
  hazardAngle = HAZARD_START_ANGLE;
  hazardSpawnAccumulator = 0;
}

function renderTankStatus() {
  const criticalTankIndex = tankPressuresMpa.findIndex(
    (pressure) => pressure >= TANK_BLOWOUT_THRESHOLD_MPA * 0.85
  );
  const isAlert = blownTankIndex !== null || criticalTankIndex !== -1;

  if (blownTankIndex !== null) {
    tankStatusText.textContent = `TANK ${blownTankIndex + 1} BLOWOUT`;
  } else if (criticalTankIndex !== -1) {
    tankStatusText.textContent = `TANK ${criticalTankIndex + 1} CRITICAL`;
  } else {
    tankStatusText.textContent = "CHAMBER ONLINE";
  }
  labStatus.classList.toggle("lab-status--alert", isAlert);
  tankStatusIndicator.classList.toggle("status-indicator--alert", isAlert);
}

function formatTime(seconds) {
  const totalSeconds = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
}

function renderTimer() {
  if (!hasActiveCountdown()) {
    timerDisplay.textContent = "TRAINING";
    return;
  }

  const formattedTime = formatTime(timeRemaining);
  if (timerDisplay.textContent !== formattedTime) {
    timerDisplay.textContent = formattedTime;
  }
}

function renderStabilityMeter() {
  const targets = getCurrentLevel().targets;
  const averagePressure = targets.reduce((total, _, index) => (
    total + Math.abs(unitPressures[index])
  ), 0) / targets.length;
  const stability = Math.round(
    (1 - Math.min(averagePressure / MAX_PRESSURE, 1)) * 100
  );
  const color = stability < 40
    ? "#ff667a"
    : stability < 75
      ? "#e6b86b"
      : "#71e0b4";

  stabilityValue.textContent = `${stability}%`;
  stabilityValue.style.color = color;
  stabilityMeter.setAttribute("aria-valuenow", String(stability));
  stabilityFill.style.width = `${stability}%`;
  stabilityFill.style.backgroundColor = color;
  stabilityFill.style.color = color;
}

function showTimerExtension() {
  if (!hasActiveCountdown()) {
    return;
  }

  timeRemaining += CLEAN_PASS_TIME_BONUS_SECONDS;
  renderTimer();
  timerBonus.textContent = `+${CLEAN_PASS_TIME_BONUS_SECONDS}s`;
  timerBonus.hidden = false;
  timerDisplay.classList.remove("timer-extension-flash");
  timerBonus.classList.remove("timer-bonus-visible");
  void timerDisplay.offsetWidth;
  timerDisplay.classList.add("timer-extension-flash");
  timerBonus.classList.add("timer-bonus-visible");

  if (timerBonusTimeout) {
    window.clearTimeout(timerBonusTimeout);
  }
  timerBonusTimeout = window.setTimeout(() => {
    timerDisplay.classList.remove("timer-extension-flash");
    timerBonus.classList.remove("timer-bonus-visible");
    timerBonus.hidden = true;
    timerBonusTimeout = 0;
  }, 1200);
}

function clearTimerExtensionFeedback() {
  if (timerBonusTimeout) {
    window.clearTimeout(timerBonusTimeout);
    timerBonusTimeout = 0;
  }

  timerDisplay.classList.remove("timer-extension-flash");
  timerBonus.classList.remove("timer-bonus-visible");
  timerBonus.hidden = true;
  timerBonus.textContent = "";
}

function isCurrentLevelEqualized() {
  const { equalizeThreshold, targets } = getCurrentLevel();
  return targets.every((_, index) => (
    Math.abs(unitPressures[index]) <= equalizeThreshold
  ));
}

function adjustUnitPressure(unitIndex, direction) {
  if (currentState !== GAME_STATES.playing) {
    return;
  }
  if (
    !Number.isInteger(unitIndex)
    || unitIndex < 0
    || unitIndex >= getCurrentLevel().targets.length
  ) {
    throw new RangeError(`Invalid pressure target index: ${unitIndex}`);
  }
  if (direction !== -1 && direction !== 1) {
    throw new RangeError(`Invalid pressure adjustment direction: ${direction}`);
  }
  if (isUnitBlocked(unitIndex)) {
    return;
  }

  const nextPressure = unitPressures[unitIndex] + direction * PRESSURE_STEP;
  unitPressures[unitIndex] = Math.max(
    MIN_PRESSURE,
    Math.min(MAX_PRESSURE, Math.round(nextPressure * 100) / 100)
  );
  triggerCleanPassIfReady();
}

function adjustActivePressure(direction) {
  adjustUnitPressure(activeUnitIndex, direction);
}

function applyKeyboardAction(action) {
  switch (action) {
    case "left":
      changeActiveUnit(-1);
      break;
    case "right":
      changeActiveUnit(1);
      break;
    case "up":
      adjustActivePressure(1);
      break;
    case "down":
      adjustActivePressure(-1);
      break;
  }
}

function processHeldInput(deltaTime) {
  const repeatedActions = new Set();
  for (const [keyId, action] of input.keysDown) {
    const timeUntilRepeat = input.keyRepeatTimers.get(keyId);
    if (timeUntilRepeat === undefined) {
      continue;
    }
    if (timeUntilRepeat > deltaTime) {
      input.keyRepeatTimers.set(keyId, timeUntilRepeat - deltaTime);
      continue;
    }

    if (!repeatedActions.has(action)) {
      applyKeyboardAction(action);
      repeatedActions.add(action);
    }
    if (currentState !== GAME_STATES.playing) {
      return;
    }
    input.keyRepeatTimers.set(keyId, KEY_REPEAT_INTERVAL_SECONDS);
  }
}

function resetUnitPressures() {
  unitPressures = [...INITIAL_UNIT_PRESSURES];
}

function triggerCleanPassIfReady() {
  if (currentState === GAME_STATES.playing && isCurrentLevelEqualized()) {
    gameManager.cleanPass();
  }
}

function transitionTo(nextState) {
  if (!STATE_TRANSITIONS[currentState].includes(nextState)) {
    throw new Error(`Invalid game state transition: ${currentState} -> ${nextState}`);
  }

  if (nextState !== GAME_STATES.playing) {
    clearHeldInput();
  }
  currentState = nextState;
  renderGameState();
}

function renderGameState() {
  const level = getCurrentLevel();
  const isPlaying = currentState === GAME_STATES.playing;
  renderTankStatus();
  renderTimer();
  renderStabilityMeter();
  gameOverlay.classList.toggle("game-overlay--start", currentState === GAME_STATES.start);
  gameOverlay.classList.toggle("game-overlay--level-complete", currentState === GAME_STATES.levelComplete);
  gameOverlay.classList.toggle("game-overlay--win", currentState === GAME_STATES.win);
  gameOverlay.classList.toggle("game-overlay--game-over", currentState === GAME_STATES.gameOver);
  gameOverlay.hidden = isPlaying;
  gameOverlay.setAttribute("aria-hidden", String(isPlaying));

  levelLabel.textContent = `LEVEL ${String(level.id).padStart(2, "0")} / ${String(LEVELS.length).padStart(2, "0")} · ${level.roomLabel}`;
  levelTitle.textContent = level.name;
  levelObjective.textContent = level.objective;
  levelNumber.textContent = String(level.id).padStart(2, "0");
  targetCount.textContent = String(level.targets.length).padStart(2, "0");
  activeUnitIndex = Math.min(activeUnitIndex, level.targets.length - 1);
  renderActiveUnitStatus();
  activePlayerLabel.textContent = getPlayerName(currentPlayerIndex).toUpperCase();
  comboLabel.textContent = `×${comboCount}`;
  playerOneScore.textContent = String(playerScores[0]);
  playerTwoScore.textContent = String(playerScores[1]);
  controlHint.textContent = level.id === 1
    ? "HOLD ↓/S OR CYAN − VALVE · R RESTART"
    : "SELECT ←/→ OR A/D · HOLD ↑/↓ OR W/S · CLICK VALVES · R RESTART";

  if (isPlaying) {
    return;
  }

  const presentation = STATE_PRESENTATION[currentState];
  stateEyebrow.textContent = presentation.eyebrow;
  stateTitle.textContent = presentation.title;
  stateMessage.textContent = presentation.message;
  stateAction.textContent = presentation.action;

  if (currentState === GAME_STATES.start) {
    stateMessage.textContent = `${presentation.message} ${getPlayerName(currentPlayerIndex)} starts.`;
  } else if (currentState === GAME_STATES.levelComplete) {
    const nextLevel = LEVELS[currentLevelIndex + 1];
    stateEyebrow.textContent = `${getPlayerName(currentPlayerIndex).toUpperCase()} · CLEAN PASS ×${comboCount}`;
    stateMessage.textContent = nextLevel
      ? `${getPlayerName(currentPlayerIndex)} secured the pass. ${hasActiveCountdown() ? `Combo ×${comboCount}, +${CLEAN_PASS_TIME_BONUS_SECONDS}s. ` : ""}Pass controls to ${getPlayerName((currentPlayerIndex + 1) % 2)} for ${nextLevel.name}${nextLevel.timeLimitSeconds ? ` (${nextLevel.timeLimitSeconds} seconds).` : "."}`
      : `${getPlayerName(currentPlayerIndex)} secured the final pass. ${hasActiveCountdown() ? `Combo ×${comboCount}, +${CLEAN_PASS_TIME_BONUS_SECONDS}s. ` : ""}All targets are complete.`;
    stateAction.textContent = nextLevel
      ? `Begin Level ${nextLevel.id}`
      : "View final results";
  } else if (currentState === GAME_STATES.win) {
    stateMessage.textContent = hasActiveCountdown()
      ? `Final combo ×${comboCount}. Score — Player 1: ${playerScores[0]}, Player 2: ${playerScores[1]}. Time remaining: ${formatTime(timeRemaining)}.`
      : `Final combo ×${comboCount}. Score — Player 1: ${playerScores[0]}, Player 2: ${playerScores[1]}.`;
  } else if (currentState === GAME_STATES.gameOver && blownTankIndex !== null) {
    stateEyebrow.textContent = "Pressure safety interlock";
    stateTitle.textContent = "Tank blowout";
    stateMessage.textContent = `Tank ${blownTankIndex + 1} exceeded the ${TANK_BLOWOUT_THRESHOLD_MPA.toFixed(1)} MPa safety limit. The run has ended.`;
  } else if (currentState === GAME_STATES.gameOver && hasActiveCountdown() && timeRemaining === 0) {
    stateEyebrow.textContent = "Countdown expired";
    stateTitle.textContent = "Time expired";
    stateMessage.textContent = "Both lane targets were not stabilized before the arena countdown ended.";
  }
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

function resetRun() {
  currentLevelIndex = 0;
  activeUnitIndex = 0;
  currentPlayerIndex = 0;
  comboCount = 0;
  playerScores = [0, 0];
  elapsedTime = 0;
  timeRemaining = getCurrentLevel().timeLimitSeconds ?? 0;
  resetUnitPressures();
  resetHazard();
  clearHeldInput();
  input.pointer.x = 0;
  input.pointer.y = 0;
  input.pointer.lastClick = null;
  resetTankPressures();
  clearTimerExtensionFeedback();
  renderTimer();

  if (currentState === GAME_STATES.playing) {
    renderGameState();
  } else {
    transitionTo(GAME_STATES.playing);
  }
}

const gameManager = Object.freeze({
  get state() {
    return currentState;
  },
  start() {
    resetRun();
  },
  levelComplete() {
    gameManager.cleanPass();
  },
  cleanPass() {
    if (currentState !== GAME_STATES.playing) {
      throw new Error(`Cannot trigger a clean pass from game state: ${currentState}`);
    }

    if (!isCurrentLevelEqualized()) {
      throw new Error("Cannot trigger a clean pass before all target pressures are equalized");
    }

    comboCount += 1;
    playerScores[currentPlayerIndex] += 1;
    showTimerExtension();
    transitionTo(GAME_STATES.levelComplete);
  },
  continueLevel() {
    if (currentState !== GAME_STATES.levelComplete) {
      throw new Error(`Cannot continue from game state: ${currentState}`);
    }

    if (currentLevelIndex === LEVELS.length - 1) {
      transitionTo(GAME_STATES.win);
      return;
    }

    currentLevelIndex += 1;
    activeUnitIndex = 0;
    currentPlayerIndex = (currentPlayerIndex + 1) % playerScores.length;
    resetHazard();
    const levelTimeLimit = getCurrentLevel().timeLimitSeconds;
    if (levelTimeLimit !== undefined) {
      timeRemaining = levelTimeLimit;
      renderTimer();
    }
    transitionTo(GAME_STATES.playing);
  },
  win() {
    transitionTo(GAME_STATES.win);
  },
  gameOver() {
    comboCount = 0;
    transitionTo(GAME_STATES.gameOver);
  },
  blowout(tankIndex) {
    if (currentState !== GAME_STATES.playing) {
      return;
    }

    if (
      !Number.isInteger(tankIndex)
      || tankIndex < 0
      || tankIndex >= tankPressuresMpa.length
      || tankPressuresMpa[tankIndex] < TANK_BLOWOUT_THRESHOLD_MPA
    ) {
      throw new Error("Tank blowout requires a valid tank at or above the safety limit");
    }

    blownTankIndex = tankIndex;
    comboCount = 0;
    transitionTo(GAME_STATES.gameOver);
  },
  restart() {
    resetRun();
  },
  get activeUnit() {
    return getCurrentLevel().targets[activeUnitIndex];
  },
  get pressures() {
    return [...unitPressures];
  },
  get currentPlayer() {
    return currentPlayerIndex + 1;
  },
  get combo() {
    return comboCount;
  },
  get scores() {
    return [...playerScores];
  },
  get timeRemaining() {
    return timeRemaining;
  },
  get tankPressures() {
    return [...tankPressuresMpa];
  },
  get blockedUnits() {
    return getCurrentLevel().targets
      .filter((_, index) => isUnitBlocked(index))
      .map((target) => target.label);
  },
  get level() {
    return getCurrentLevel();
  },
  get levels() {
    return LEVELS;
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
  const isPlaying = currentState === GAME_STATES.playing;
  const targetIndex = isPlaying ? getTargetIndexAtPointer() : -1;
  const valve = isPlaying ? getPressureValveAtPointer() : null;
  canvas.style.cursor = isPlaying
    && (
      targetIndex !== -1
      || (valve !== null && !isUnitBlocked(valve.unitIndex))
    )
    ? "pointer"
    : "";
}

function getTargetIndexAtPointer() {
  const targets = getCurrentLevel().targets;
  let closestIndex = -1;
  let closestDistance = 32 * 32;

  targets.forEach((target, index) => {
    const deltaX = input.pointer.x - target.position.x;
    const deltaY = input.pointer.y - target.position.y;
    const distance = deltaX * deltaX + deltaY * deltaY;
    if (distance <= closestDistance) {
      closestDistance = distance;
      closestIndex = index;
    }
  });

  return closestIndex;
}

function getPressureValveAtPointer() {
  const valveY = 151 + 152;
  const valves = [
    { unitIndex: 0, x: 214 + 25, direction: -1 },
    { unitIndex: 0, x: 214 + 63, direction: 1 },
    { unitIndex: 1, x: 658 + 25, direction: -1 },
    { unitIndex: 1, x: 658 + 63, direction: 1 },
  ];

  return valves.find((valve) => {
    if (valve.unitIndex >= getCurrentLevel().targets.length) {
      return false;
    }

    const deltaX = input.pointer.x - valve.x;
    const deltaY = input.pointer.y - valveY;
    return deltaX * deltaX + deltaY * deltaY <= 13 * 13;
  }) || null;
}

function changeActiveUnit(direction) {
  const targetCount = getCurrentLevel().targets.length;
  activeUnitIndex = (activeUnitIndex + direction + targetCount) % targetCount;
  renderGameState();
}

function selectUnitAtPointer() {
  const targetIndex = getTargetIndexAtPointer();
  if (targetIndex === -1) {
    return false;
  }

  activeUnitIndex = targetIndex;
  renderGameState();
  return true;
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
  updateParticleHazard(deltaTime);
  processHeldInput(deltaTime);
  if (currentState !== GAME_STATES.playing) {
    return;
  }

  renderActiveUnitStatus();
  renderStabilityMeter();
  if (hasActiveCountdown()) {
    timeRemaining = Math.max(0, timeRemaining - deltaTime);
    tankPressuresMpa = tankPressuresMpa.map((pressure) => (
      Math.min(
        TANK_BLOWOUT_THRESHOLD_MPA,
        pressure + TANK_PRESSURE_RISE_MPA_PER_SECOND * deltaTime
      )
    ));
    renderTankStatus();
    const blownTank = tankPressuresMpa.findIndex(
      (pressure) => pressure >= TANK_BLOWOUT_THRESHOLD_MPA
    );
    if (blownTank !== -1) {
      gameManager.blowout(blownTank);
      return;
    }

    renderTimer();
    if (timeRemaining === 0) {
      gameManager.gameOver();
      return;
    }
  }
  triggerCleanPassIfReady();
}

function updateParticleHazard(deltaTime) {
  hazardAngle = (hazardAngle + HAZARD_ANGULAR_SPEED * deltaTime) % (Math.PI * 2);

  for (const particle of hazardParticles) {
    particle.age += deltaTime;
  }
  for (let index = hazardParticles.length - 1; index >= 0; index -= 1) {
    if (hazardParticles[index].age >= HAZARD_PARTICLE_LIFETIME) {
      hazardParticles.splice(index, 1);
    }
  }

  let timeUntilSpawn = HAZARD_PARTICLE_INTERVAL - hazardSpawnAccumulator;
  hazardSpawnAccumulator += deltaTime;
  while (hazardSpawnAccumulator >= HAZARD_PARTICLE_INTERVAL) {
    const particleAngle = hazardAngle - HAZARD_ANGULAR_SPEED * (deltaTime - timeUntilSpawn);
    hazardParticles.push({
      x: GAME_WIDTH / 2 + Math.cos(particleAngle) * HAZARD_RING_RADIUS,
      y: GAME_HEIGHT / 2 + Math.sin(particleAngle) * HAZARD_RING_RADIUS,
      age: Math.max(0, deltaTime - timeUntilSpawn),
      size: 1.5 + Math.random() * 1.8,
    });
    hazardSpawnAccumulator -= HAZARD_PARTICLE_INTERVAL;
    timeUntilSpawn += HAZARD_PARTICLE_INTERVAL;
  }
}

function handleKeyDown(event) {
  if (event.code === "KeyR") {
    event.preventDefault();
    if (!event.repeat) {
      gameManager.restart();
    }
    return;
  }

  const action = event.code === "Space"
    ? "space"
    : KEY_BINDINGS.get(event.key.toLowerCase());
  if (!action) {
    return;
  }

  if (action === "space") {
    if (event.target instanceof HTMLButtonElement) {
      return;
    }
    event.preventDefault();
    if (!event.repeat) {
      activateCurrentState();
    }
    return;
  }

  event.preventDefault();
  if (currentState !== GAME_STATES.playing || event.repeat) {
    return;
  }

  const keyId = event.code || event.key.toLowerCase();
  input.keysDown.set(keyId, action);
  input.keyRepeatTimers.set(keyId, KEY_REPEAT_DELAY_SECONDS);
  applyKeyboardAction(action);
}

function handleKeyUp(event) {
  const keyId = event.code || event.key.toLowerCase();
  input.keysDown.delete(keyId);
  input.keyRepeatTimers.delete(keyId);
}

function drawTank(x, y, label, pressureMpa, accentColor, tankIndex) {
  const width = 94;
  const height = 190;
  const centerX = x + width / 2;
  const pressureRatio = Math.min(pressureMpa / TANK_BLOWOUT_THRESHOLD_MPA, 1);
  const isNearBlowout = pressureMpa >= TANK_BLOWOUT_THRESHOLD_MPA * 0.85;
  const isBlownOut = blownTankIndex === tankIndex;
  const pressureColor = isNearBlowout ? "#ff667a" : accentColor;
  const alarmPulse = 0.55 + Math.sin(elapsedTime * 8) * 0.45;
  const needleAngle = Math.PI * 0.78 + pressureRatio * Math.PI * 1.44;

  if (isNearBlowout) {
    context.save();
    context.globalAlpha = 0.12 + alarmPulse * 0.12;
    context.shadowColor = pressureColor;
    context.shadowBlur = 24 + alarmPulse * 12;
    context.fillStyle = pressureColor;
    context.beginPath();
    context.roundRect(x - 3, y - 3, width + 6, height + 6, 20);
    context.fill();
    context.restore();
  }

  context.save();
  context.shadowColor = pressureColor;
  context.shadowBlur = isNearBlowout ? 10 + alarmPulse * 12 : 14;
  context.strokeStyle = isNearBlowout
    ? `rgba(255, 102, 122, ${0.55 + alarmPulse * 0.35})`
    : `${accentColor}88`;
  context.lineWidth = 2;
  context.beginPath();
  context.roundRect(x, y, width, height, 18);
  context.stroke();
  context.restore();

  context.fillStyle = "rgba(16, 36, 48, 0.72)";
  context.beginPath();
  context.roundRect(x + 4, y + 4, width - 8, height - 8, 14);
  context.fill();

  context.fillStyle = "#142c39";
  context.fillRect(centerX - 15, y - 12, 30, 13);
  context.fillRect(centerX - 20, y + height - 1, 40, 8);
  context.strokeStyle = "rgba(122, 170, 190, 0.35)";
  context.lineWidth = 1;
  context.strokeRect(centerX - 15, y - 12, 30, 13);
  context.strokeRect(centerX - 20, y + height - 1, 40, 8);

  context.strokeStyle = "rgba(117, 159, 178, 0.22)";
  context.beginPath();
  context.moveTo(x + 13, y + 20);
  context.lineTo(x + 13, y + height - 20);
  context.moveTo(x + width - 13, y + 20);
  context.lineTo(x + width - 13, y + height - 20);
  context.stroke();

  const gaugeY = y + 56;
  const gaugeStart = Math.PI * 0.78;
  const gaugeEnd = Math.PI * 2.22;
  const gaugeSweep = gaugeEnd - gaugeStart;
  context.fillStyle = "#08131c";
  context.strokeStyle = "rgba(129, 175, 191, 0.38)";
  context.beginPath();
  context.arc(centerX, gaugeY, 25, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.strokeStyle = "rgba(137, 176, 190, 0.55)";
  context.lineWidth = 2;
  context.beginPath();
  context.arc(centerX, gaugeY, 18, gaugeStart, gaugeEnd);
  context.stroke();
  context.strokeStyle = "rgba(255, 102, 122, 0.8)";
  context.lineWidth = 2.5;
  context.beginPath();
  context.arc(centerX, gaugeY, 18, gaugeStart + gaugeSweep * 0.85, gaugeEnd);
  context.stroke();

  for (let tick = 0; tick <= 10; tick += 1) {
    const tickProgress = tick / 10;
    const tickAngle = gaugeStart + gaugeSweep * tickProgress;
    const innerRadius = tick % 5 === 0 ? 14 : 16;
    const outerRadius = 21;
    context.strokeStyle = tickProgress >= 0.85
      ? "rgba(255, 130, 146, 0.9)"
      : "rgba(181, 207, 216, 0.72)";
    context.lineWidth = tick % 5 === 0 ? 1.2 : 0.8;
    context.beginPath();
    context.moveTo(
      centerX + Math.cos(tickAngle) * innerRadius,
      gaugeY + Math.sin(tickAngle) * innerRadius
    );
    context.lineTo(
      centerX + Math.cos(tickAngle) * outerRadius,
      gaugeY + Math.sin(tickAngle) * outerRadius
    );
    context.stroke();
  }

  context.strokeStyle = pressureColor;
  context.lineWidth = 2.2;
  context.shadowColor = pressureColor;
  context.shadowBlur = isNearBlowout ? 5 + alarmPulse * 8 : 4;
  context.beginPath();
  context.moveTo(centerX, gaugeY);
  context.lineTo(centerX + Math.cos(needleAngle) * 13, gaugeY + Math.sin(needleAngle) * 13);
  context.stroke();
  context.shadowBlur = 0;
  context.fillStyle = pressureColor;
  context.beginPath();
  context.arc(centerX, gaugeY, 3, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "#7792a2";
  context.font = "600 9px Segoe UI, sans-serif";
  context.textAlign = "center";
  context.fillText(label, centerX, y + 104);
  context.fillStyle = isNearBlowout ? pressureColor : "#d7e5ed";
  context.font = "600 12px Segoe UI, sans-serif";
  context.fillText(`${pressureMpa.toFixed(2)} MPa`, centerX, y + 124);
  context.fillStyle = "rgba(85, 217, 232, 0.14)";
  context.fillRect(centerX - 18, y + 143, 36, 7);
  context.fillStyle = pressureColor;
  context.fillRect(centerX - 18, y + 143, 36 * pressureRatio, 7);
  context.fillStyle = "rgba(145, 170, 185, 0.7)";
  context.font = "600 6px Segoe UI, sans-serif";
  context.fillText(
    isBlownOut
      ? "OVERPRESSURE"
      : isNearBlowout
        ? "HIGH PRESSURE"
        : `MAX ${TANK_BLOWOUT_THRESHOLD_MPA.toFixed(1)} MPa`,
    centerX,
    y + 163
  );

  if (isNearBlowout) {
    context.save();
    context.globalAlpha = isBlownOut
      ? 0.45 + alarmPulse * 0.55
      : 0.3 + alarmPulse * 0.7;
    context.fillStyle = pressureColor;
    context.shadowColor = pressureColor;
    context.shadowBlur = 7 + alarmPulse * 9;
    context.beginPath();
    context.arc(x + width - 12, y + 13, 3.5, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }
  context.restore();
}

function drawPipe(startX, endX, y, accentColor) {
  context.save();
  context.lineCap = "round";
  context.strokeStyle = "rgba(71, 113, 133, 0.45)";
  context.lineWidth = 12;
  context.beginPath();
  context.moveTo(startX, y);
  context.lineTo(endX, y);
  context.stroke();

  context.strokeStyle = "rgba(8, 19, 28, 0.95)";
  context.lineWidth = 6;
  context.beginPath();
  context.moveTo(startX, y);
  context.lineTo(endX, y);
  context.stroke();

  context.strokeStyle = accentColor;
  context.globalAlpha = 0.62 + Math.sin(elapsedTime * 2) * 0.18;
  context.lineWidth = 2;
  context.setLineDash([10, 12]);
  context.lineDashOffset = -elapsedTime * 24;
  context.beginPath();
  context.moveTo(startX, y);
  context.lineTo(endX, y);
  context.stroke();
  context.setLineDash([]);

  for (const x of [startX, endX]) {
    context.fillStyle = "#142d3a";
    context.fillRect(x - 6, y - 11, 12, 22);
    context.strokeStyle = "rgba(117, 177, 194, 0.45)";
    context.lineWidth = 1;
    context.strokeRect(x - 6, y - 11, 12, 22);
  }
  context.restore();
}

function drawManometer(x, y, label, color, phase, pressure, equalizeThreshold) {
  const leftX = x + 21;
  const rightX = x + 66;
  const topY = y + 43;
  const bottomY = y + 116;
  const bendY = y + 132;
  const oscillation = Math.sin(elapsedTime * 2.4 + phase) * 1.5;
  const pressureOffset = (pressure / MAX_PRESSURE) * 25;
  const centerLevel = y + 79;
  const leftLevel = centerLevel - pressureOffset + oscillation;
  const rightLevel = centerLevel + pressureOffset - oscillation;
  const minusX = x + 25;
  const plusX = x + 63;
  const valveY = y + 152;

  context.save();
  context.fillStyle = "rgba(9, 21, 31, 0.9)";
  context.strokeStyle = "rgba(104, 151, 170, 0.24)";
  context.lineWidth = 1;
  context.beginPath();
  context.roundRect(x, y, 88, 168, 8);
  context.fill();
  context.stroke();

  context.fillStyle = "#90a8b7";
  context.font = "600 8px Segoe UI, sans-serif";
  context.textAlign = "center";
  context.fillText(label, x + 44, y + 14);

  context.fillStyle = pressure <= equalizeThreshold ? "#71e0b4" : color;
  context.font = "600 8px Segoe UI, sans-serif";
  context.fillText(`${pressure.toFixed(2)} kPa`, x + 44, y + 29);

  context.beginPath();
  context.moveTo(leftX, topY);
  context.lineTo(leftX, bottomY);
  context.quadraticCurveTo((leftX + rightX) / 2, bendY + 8, rightX, bottomY);
  context.lineTo(rightX, topY);
  context.lineCap = "round";

  context.strokeStyle = "rgba(119, 177, 194, 0.2)";
  context.lineWidth = 19;
  context.stroke();
  context.strokeStyle = "rgba(93, 143, 160, 0.7)";
  context.lineWidth = 15;
  context.stroke();
  context.strokeStyle = "#07131c";
  context.lineWidth = 11;
  context.stroke();

  context.beginPath();
  context.moveTo(leftX, leftLevel);
  context.lineTo(leftX, bottomY);
  context.quadraticCurveTo((leftX + rightX) / 2, bendY + 8, rightX, bottomY);
  context.lineTo(rightX, rightLevel);
  context.strokeStyle = color;
  context.globalAlpha = 0.86;
  context.lineWidth = 8;
  context.stroke();
  context.globalAlpha = 1;

  context.strokeStyle = "rgba(221, 245, 246, 0.54)";
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(leftX - 4, leftLevel);
  context.lineTo(leftX + 4, leftLevel);
  context.moveTo(rightX - 4, rightLevel);
  context.lineTo(rightX + 4, rightLevel);
  context.stroke();

  context.strokeStyle = "rgba(172, 202, 211, 0.38)";
  context.lineWidth = 1;
  for (let tick = 0; tick < 5; tick += 1) {
    const tickY = topY + tick * 15;
    context.beginPath();
    context.moveTo(x + 8, tickY);
    context.lineTo(x + (tick % 2 === 0 ? 14 : 11), tickY);
    context.moveTo(x + 74, tickY);
    context.lineTo(x + (tick % 2 === 0 ? 80 : 77), tickY);
    context.stroke();
  }

  context.fillStyle = "rgba(114, 153, 170, 0.62)";
  context.font = "600 6px Segoe UI, sans-serif";
  context.fillText("PRESSURE VALVE", x + 44, y + 139);

  for (const [valveX, symbol] of [[minusX, "−"], [plusX, "+"]]) {
    context.fillStyle = "rgba(19, 46, 59, 0.95)";
    context.strokeStyle = `${color}aa`;
    context.lineWidth = 1;
    context.beginPath();
    context.arc(valveX, valveY, 9, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.fillStyle = "#e5f3f5";
    context.font = "700 12px Segoe UI, sans-serif";
    context.fillText(symbol, valveX, valveY + 4);
  }
  context.restore();
}

function drawIsotopeCore() {
  const glow = 0.5 + Math.sin(elapsedTime * 3.2) * 0.5;

  context.save();
  context.shadowColor = "#55d9e8";
  context.shadowBlur = 18 + glow * 20;
  context.fillStyle = "rgba(9, 28, 39, 0.94)";
  context.beginPath();
  context.arc(0, 0, 44, 0, Math.PI * 2);
  context.fill();
  context.shadowBlur = 0;

  context.strokeStyle = `rgba(85, 217, 232, ${0.38 + glow * 0.35})`;
  context.lineWidth = 1.5;
  context.beginPath();
  context.arc(0, 0, 42, 0, Math.PI * 2);
  context.stroke();

  const orbits = [
    { rotation: elapsedTime * 0.72, radiusX: 30, radiusY: 11, color: "#55d9e8" },
    { rotation: -elapsedTime * 0.48 + 1, radiusX: 27, radiusY: 13, color: "#f0c578" },
    { rotation: elapsedTime * 0.34 + 2.1, radiusX: 23, radiusY: 9, color: "#9cecf0" },
  ];

  for (const orbit of orbits) {
    context.save();
    context.rotate(orbit.rotation);
    context.strokeStyle = `${orbit.color}80`;
    context.lineWidth = 1;
    context.beginPath();
    context.ellipse(0, 0, orbit.radiusX, orbit.radiusY, 0, 0, Math.PI * 2);
    context.stroke();
    context.shadowColor = orbit.color;
    context.shadowBlur = 8 + glow * 7;
    context.fillStyle = orbit.color;
    context.beginPath();
    context.arc(orbit.radiusX, 0, 2.2, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  for (const nucleon of [
    { x: -4, y: -2, color: "#76e9f0" },
    { x: 4, y: -2, color: "#f0c578" },
    { x: 0, y: 4, color: "#d8f8f5" },
  ]) {
    context.shadowColor = nucleon.color;
    context.shadowBlur = 7 + glow * 6;
    context.fillStyle = nucleon.color;
    context.beginPath();
    context.arc(nucleon.x, nucleon.y, 3.4, 0, Math.PI * 2);
    context.fill();
  }

  context.shadowBlur = 0;
  context.fillStyle = "rgba(203, 239, 241, 0.88)";
  context.font = "700 6px Segoe UI, sans-serif";
  context.textAlign = "center";
  context.fillText("ISOTOPE CORE", 0, 34);
  context.restore();
}

function drawCyclotron() {
  const centerX = GAME_WIDTH / 2;
  const centerY = GAME_HEIGHT / 2;
  const pulse = 0.5 + Math.sin(elapsedTime * 1.8) * 0.5;

  context.save();
  context.strokeStyle = "rgba(72, 125, 148, 0.09)";
  context.lineWidth = 1;
  for (let x = 40; x < GAME_WIDTH; x += 40) {
    context.beginPath();
    context.moveTo(x, 24);
    context.lineTo(x, GAME_HEIGHT - 24);
    context.stroke();
  }
  for (let y = 30; y < GAME_HEIGHT; y += 40) {
    context.beginPath();
    context.moveTo(30, y);
    context.lineTo(GAME_WIDTH - 30, y);
    context.stroke();
  }
  context.restore();

  drawPipe(190, 340, centerY + 55, "#55d9e8");
  drawPipe(620, 770, centerY + 55, "#e6b86b");
  drawTank(96, 175, "TANK 01", tankPressuresMpa[0], "#55d9e8", 0);
  drawTank(770, 175, "TANK 02", tankPressuresMpa[1], "#e6b86b", 1);
  drawManometer(
    214,
    151,
    "U-TUBE A",
    "#62dbe5",
    0,
    unitPressures[0],
    getCurrentLevel().equalizeThreshold
  );
  drawManometer(
    658,
    151,
    "U-TUBE B",
    "#edc274",
    1.4,
    unitPressures[1],
    getCurrentLevel().equalizeThreshold
  );

  context.save();
  context.translate(centerX, centerY);

  context.shadowColor = "rgba(57, 187, 209, 0.26)";
  context.shadowBlur = 26;
  context.fillStyle = "rgba(8, 20, 29, 0.88)";
  context.beginPath();
  context.arc(0, 0, 158, 0, Math.PI * 2);
  context.fill();
  context.shadowBlur = 0;

  const ringRadii = [70, 94, 122, 150];
  ringRadii.forEach((radius, index) => {
    context.beginPath();
    context.strokeStyle = index % 2 === 0
      ? `rgba(80, 198, 213, ${0.38 + pulse * 0.16})`
      : "rgba(102, 145, 164, 0.27)";
    context.lineWidth = index === 3 ? 3 : 1.5;
    context.arc(0, 0, radius, 0, Math.PI * 2);
    context.stroke();
  });

  context.save();
  context.rotate(elapsedTime * 0.12);
  context.strokeStyle = "rgba(93, 215, 225, 0.62)";
  context.lineWidth = 2;
  context.setLineDash([5, 12]);
  context.beginPath();
  context.arc(0, 0, 134, 0, Math.PI * 2);
  context.stroke();
  context.restore();

  for (let tick = 0; tick < 48; tick += 1) {
    const angle = (tick / 48) * Math.PI * 2;
    const innerRadius = tick % 4 === 0 ? 143 : 147;
    const outerRadius = 153;
    context.strokeStyle = tick % 4 === 0
      ? "rgba(110, 209, 219, 0.68)"
      : "rgba(110, 170, 186, 0.36)";
    context.lineWidth = tick % 4 === 0 ? 1.5 : 1;
    context.beginPath();
    context.moveTo(Math.cos(angle) * innerRadius, Math.sin(angle) * innerRadius);
    context.lineTo(Math.cos(angle) * outerRadius, Math.sin(angle) * outerRadius);
    context.stroke();
  }

  if (getCurrentLevel().id === 2) {
    drawSplitLanes();
  }

  drawIsotopeCore();
  context.restore();

  drawParticleHazard();

  for (const [index, target] of getCurrentLevel().targets.entries()) {
    const { x, y } = target.position;
    const isBlocked = isUnitBlocked(index);
    const color = isBlocked ? "#ff667a" : target.color || (index === 0 ? "#65e0e8" : "#f0c578");
    context.save();
    context.shadowColor = color;
    context.shadowBlur = 15 + pulse * 5;
    context.fillStyle = color;
    context.beginPath();
    context.arc(x, y, 4 + pulse, 0, Math.PI * 2);
    context.fill();
    context.shadowBlur = 0;
    context.strokeStyle = `${color}aa`;
    context.lineWidth = 1;
    context.beginPath();
    context.arc(x, y, isBlocked ? 16 + pulse * 2 : 12 + pulse * 2, 0, Math.PI * 2);
    context.stroke();
    if (isBlocked) {
      context.fillStyle = "#ffb3bd";
      context.font = "700 8px Segoe UI, sans-serif";
      context.textAlign = "center";
      context.fillText("ROUTE BLOCKED", x, y + 34);
    }
    if (index === activeUnitIndex) {
      context.setLineDash([3, 4]);
      context.strokeStyle = "#e4f5f6";
      context.globalAlpha = 0.9;
      context.beginPath();
      context.arc(x, y, 23 + pulse * 2, 0, Math.PI * 2);
      context.stroke();
      context.setLineDash([]);
      context.globalAlpha = 1;
      context.fillStyle = "#e4f5f6";
      context.font = "600 8px Segoe UI, sans-serif";
      context.textAlign = "center";
      context.fillText(`ACTIVE · ${target.label.toUpperCase()}`, x, y - 29);
    }
    context.restore();
  }

  context.fillStyle = "rgba(131, 169, 185, 0.7)";
  context.font = "600 9px Segoe UI, sans-serif";
  context.textAlign = "center";
  context.fillText(
    getCurrentLevel().id === 2
      ? "DUAL-TARGET ARENA · SPLIT LANES"
      : "CYCLOTRON CONTAINMENT ARRAY",
    centerX,
    72
  );
  context.fillStyle = "rgba(107, 142, 158, 0.65)";
  context.font = "8px Segoe UI, sans-serif";
  context.fillText("MAGNETIC FIELD: ACTIVE", centerX, GAME_HEIGHT - 35);
  context.fillStyle = "rgba(107, 142, 158, 0.65)";
  context.fillText(
    `CLEAN-PASS BAND: ±${getCurrentLevel().equalizeThreshold.toFixed(2)} kPa`,
    centerX,
    GAME_HEIGHT - 49
  );
  context.fillStyle = "rgba(239, 129, 151, 0.78)";
  context.textAlign = "right";
  context.fillText("ORBITAL PARTICLE HAZARD", GAME_WIDTH - 36, 35);
}

function drawSplitLanes() {
  const lanes = [
    {
      label: "LANE A",
      color: "#65e0e8",
      start: { x: -45, y: 0 },
      control: { x: -110, y: -44 },
      end: { x: -140, y: 0 },
      labelPosition: { x: -95, y: -44 },
    },
    {
      label: "LANE B",
      color: "#f0c578",
      start: { x: 45, y: 0 },
      control: { x: 110, y: 44 },
      end: { x: 140, y: 0 },
      labelPosition: { x: 95, y: 46 },
    },
  ];

  context.save();
  context.lineWidth = 3;
  context.setLineDash([7, 7]);
  for (const lane of lanes) {
    context.strokeStyle = lane.color;
    context.shadowColor = lane.color;
    context.shadowBlur = 8;
    context.beginPath();
    context.moveTo(lane.start.x, lane.start.y);
    context.quadraticCurveTo(
      lane.control.x,
      lane.control.y,
      lane.end.x,
      lane.end.y
    );
    context.stroke();
    context.shadowBlur = 0;
    context.fillStyle = lane.color;
    context.font = "700 8px Segoe UI, sans-serif";
    context.textAlign = "center";
    context.fillText(lane.label, lane.labelPosition.x, lane.labelPosition.y);
  }
  context.restore();
}

function drawParticleHazard() {
  context.save();
  for (const particle of hazardParticles) {
    const progress = particle.age / HAZARD_PARTICLE_LIFETIME;
    context.globalAlpha = (1 - progress) ** 1.6;
    context.fillStyle = "#ff8a9b";
    context.shadowColor = "#ff536f";
    context.shadowBlur = 8 * (1 - progress);
    context.beginPath();
    context.arc(
      particle.x,
      particle.y,
      particle.size * (1 - progress * 0.55),
      0,
      Math.PI * 2
    );
    context.fill();
  }

  const hazardX = GAME_WIDTH / 2 + Math.cos(hazardAngle) * HAZARD_RING_RADIUS;
  const hazardY = GAME_HEIGHT / 2 + Math.sin(hazardAngle) * HAZARD_RING_RADIUS;
  context.globalAlpha = 1;
  context.shadowColor = "#ff405f";
  context.shadowBlur = 17;
  context.fillStyle = "#fff0f2";
  context.beginPath();
  context.arc(hazardX, hazardY, 4, 0, Math.PI * 2);
  context.fill();
  context.shadowBlur = 0;
  context.strokeStyle = "rgba(255, 110, 133, 0.82)";
  context.lineWidth = 1;
  context.beginPath();
  context.arc(hazardX, hazardY, 8, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

function render() {
  context.clearRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
  context.fillStyle = "#09131e";
  context.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
  drawCyclotron();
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
  clearHeldInput();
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
  if (currentState === GAME_STATES.playing) {
    const valve = getPressureValveAtPointer();
    if (valve) {
      activeUnitIndex = valve.unitIndex;
      if (!isUnitBlocked(valve.unitIndex)) {
        adjustUnitPressure(valve.unitIndex, valve.direction);
      }
      renderGameState();
    } else {
      selectUnitAtPointer();
    }
  } else if (
    currentState === GAME_STATES.levelComplete
    || currentState === GAME_STATES.win
    || currentState === GAME_STATES.gameOver
  ) {
    activateCurrentState();
  }
});
stateAction.addEventListener("click", activateCurrentState);
document.getElementById("restartButton").addEventListener("click", () => {
  gameManager.restart();
});

renderGameState();
resizeCanvas();
window.addEventListener("resize", resizeCanvas);

if ("ResizeObserver" in window) {
  const resizeObserver = new ResizeObserver(resizeCanvas);
  resizeObserver.observe(canvas.parentElement);
}

requestAnimationFrame(gameLoop);
