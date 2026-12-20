/* --------------------------------------------------------------------------------------------------
Imports
---------------------------------------------------------------------------------------------------*/

import { initServiceWorker } from "./service-worker-manager.js";

/* --------------------------------------------------------------------------------------------------
Configuration and game state
---------------------------------------------------------------------------------------------------*/

const USE_SERVICE_WORKER = true;
const AUTO_RELOAD_ON_SW_UPDATE = false;

const cardColors = ["Lila", "Weiß", "Blau", "Gelb", "Grün"];
const upperBounds = [20, 40, 60, 80, 100, 105];

const cards = [];
let animalList;
let nextSlot = 0;
let gameScore = 0;
let keyword = "";
let input = "";
let roundTimer;
let timerDuration;

/* --------------------------------------------------------------------------------------------------
DOM references
---------------------------------------------------------------------------------------------------*/

const startButton = document.querySelector(".start");
const helpButton = document.querySelector(".help");
const instructions = document.querySelector("aside");
const gameSpace = document.querySelector("main");
const slots = gameSpace.querySelectorAll("div");
const buttons = document.querySelector("#buttons");
const slider = document.querySelector("#timer input");
const displayTimer = document.querySelector("#timer span");
const displayGameScore = document.querySelector("#gameScore span");
const displayHighScore = document.querySelector("#highScore span");

/* --------------------------------------------------------------------------------------------------
Card draws and game rules
---------------------------------------------------------------------------------------------------*/

function drawIndex(max) {
	// The first interval includes zero and the last five rolls are reserved for the T-Rex.
	const roll = Math.floor(Math.random() * (max + 1));
	return upperBounds.findIndex((limit) => roll <= limit);
}

function drawCard(animals) {
	const animal = animals[drawIndex(105)];
	const color = cardColors[drawIndex(100)];

	return { animal, color: animal === "T-Rex" ? "Schwarz" : color };
}

function getKeyword(cards) {
	const animals = {};
	const colors = {};

	for (const { animal, color } of cards) {
		if (animal === "T-Rex") {
			return "T-Rex";
		}
		animals[animal] = (animals[animal] || 0) + 1;
		colors[color] = (colors[color] || 0) + 1;
	}

	const animalCount = Math.max(...Object.values(animals));
	const colorCount = Math.max(...Object.values(colors));
	const prefix = "Om ".repeat(animals.Faultier || 0);

	if (animalCount === colorCount) {
		return prefix + (animalCount > 1 ? "Dodelido" : "Nichts");
	}

	const counts = animalCount > colorCount ? animals : colors;
	const highestCount = Math.max(animalCount, colorCount);
	return prefix + Object.keys(counts).find((name) => counts[name] === highestCount);
}

/* --------------------------------------------------------------------------------------------------
Timer, rounds and scoring
---------------------------------------------------------------------------------------------------*/

function showTimer(duration) {
	timerDuration = duration;
	displayTimer.textContent = duration;
	displayHighScore.textContent = localStorage.getItem(`Dodelido_highscore_${duration}`) || 0;
}

function play() {
	const card = drawCard(animalList);
	const slot = slots[nextSlot];
	cards[nextSlot] = card;
	nextSlot = (nextSlot + 1) % slots.length;
	keyword = getKeyword(cards);
	input = "";

	slot.dataset.color = card.color;
	slot.dataset.animal = card.animal;
	slot.classList.add("wiggle");

	clearTimeout(roundTimer);
	roundTimer = setTimeout(() => {
		alert(`${timerDuration} Sekunden sind um.`);
		reset();
	}, timerDuration * 1000);
}

function clearCards() {
	cards.length = 0;
	nextSlot = 0;
	keyword = "";
	input = "";

	for (const slot of slots) {
		delete slot.dataset.color;
		delete slot.dataset.animal;
		slot.classList.remove("wiggle");
	}
}

function reset() {
	clearTimeout(roundTimer);
	clearCards();

	if (gameScore > Number(displayHighScore.textContent)) {
		localStorage.setItem(`Dodelido_highscore_${timerDuration}`, gameScore);
		displayHighScore.textContent = gameScore;
	}
	gameScore = 0;
	displayGameScore.textContent = gameScore;
}

/* --------------------------------------------------------------------------------------------------
Event handlers
---------------------------------------------------------------------------------------------------*/

function answer(event) {
	const button = event.target.closest("li");
	if (!button || !keyword) {
		return;
	}

	if (keyword === "T-Rex") {
		alert("Du hättest den T-Rex anklicken müssen");
		reset();
		return;
	}

	input = `${input} ${button.textContent.trim()}`.trim();
	if (!keyword.startsWith(input)) {
		alert(`Das war leider falsch. Richtig wäre '${keyword}' gewesen.`);
		reset();
		return;
	}

	if (keyword === input) {
		gameScore++;
		displayGameScore.textContent = gameScore;
		play();
	}
}

function toggleHelp() {
	instructions.classList.toggle("hidden");
}

/* --------------------------------------------------------------------------------------------------
Initialization
---------------------------------------------------------------------------------------------------*/

async function init() {
	initServiceWorker({
		useServiceWorker: USE_SERVICE_WORKER,
		autoReloadOnSwUpdate: AUTO_RELOAD_ON_SW_UPDATE,
	});

	slider.value = localStorage.getItem("Dodelido_timerDuration") || 9;
	showTimer(slider.value);
	slider.addEventListener("input", (event) => {
		showTimer(event.target.value);
		localStorage.setItem("Dodelido_timerDuration", timerDuration);
	});
	helpButton.addEventListener("click", toggleHelp);
	instructions.addEventListener("click", toggleHelp);

	try {
		const response = await fetch(new URL("../data/animals.json", import.meta.url), { cache: "no-cache" });
		if (!response.ok) {
			throw new Error(`Animal list returned status ${response.status}.`);
		}
		animalList = await response.json();
	} catch (error) {
		console.error("Could not load animals:", error);
		return;
	}

	startButton.addEventListener("click", () => {
		reset();
		play();
	});
	buttons.addEventListener("click", answer);
	gameSpace.addEventListener("click", (event) => {
		if (event.target.dataset.animal === "T-Rex") {
			clearCards();
			play();
		}
	});
	gameSpace.addEventListener("animationend", (event) => {
		event.target.classList.remove("wiggle");
	});
}

globalThis.app = {
	init,
};

globalThis.app.init();
