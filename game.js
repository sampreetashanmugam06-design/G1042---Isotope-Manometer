"use strict";

const canvas = document.getElementById("gameCanvas");
const context = canvas.getContext("2d");

function render() {
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#09131e";
  context.fillRect(0, 0, canvas.width, canvas.height);
}

render();
