/* --------------------------------------------------------------------------------------------------
Imports
---------------------------------------------------------------------------------------------------*/

import { initServiceWorker } from "./service-worker-manager.js";

/* --------------------------------------------------------------------------------------------------
Variables
---------------------------------------------------------------------------------------------------*/
const USE_SERVICE_WORKER = true; // enable or disable SW for this project
const AUTO_RELOAD_ON_SW_UPDATE = true;

const cardColors = ["Purple", "White", "Blue", "Yellow", "Green"];
const tRexChance = 5 / 106;
const questionMarkChance = 0.2;
const exclamationMarkChance = 0.15;
const markCorners = ["top-left", "top-right", "bottom-left", "bottom-right"];
const tRexDurationsMs = { 3: 1000, 6: 1500, 9: 2000 };

const cards = [];
let animalList;
let lastSlot = null;
let gameScore = 0;
let keyword = "";
let input = "";
let timerDuration;
let turnDurationMs;
let deadline;
let remaining;
let timerFrame;
let highScore;

// DOM references

const { body } = document;
const startButton = document.querySelector("#menu .start");
const startButtons = document.querySelectorAll(".start");
const backButtons = document.querySelectorAll(".back");
const helpButtons = document.querySelectorAll(".help");
const durations = document.querySelector(".durations");
const durationOptions = durations.querySelectorAll("input");
const pauseButton = document.querySelector("#pause");
const pauseDialog = document.querySelector("#pauseDialog");
const resumeButton = document.querySelector("#resume");
const helpDialog = document.querySelector("#helpDialog");
const closeHelp = document.querySelector("#closeHelp");
const gameSpace = document.querySelector("#cards");
const slots = gameSpace.querySelectorAll("button");
const buttons = document.querySelector("#buttons");
const timerFill = document.querySelector("#timer div");
const displayInput = document.querySelector("#input");
const displayGameScore = document.querySelector("#gameScore strong");
const displayHighScore = document.querySelector("#highScore strong");
const resultTitle = document.querySelector("#result h2");
const record = document.querySelector("#record");
const given = document.querySelector("#given");
const correct = document.querySelector("#correct");

/* --------------------------------------------------------------------------------------------------
functions
---------------------------------------------------------------------------------------------------*/

// Card draws and game rules

function drawCard(animals, previousCard) {
	// Roll once per replacement so duplicate redraws never increase the T-Rex odds.
	if (previousCard && Math.random() < tRexChance) {
		return { animal: "T-Rex", color: "Black", mark: null };
	}

	// The last entry in the animal list is the T-Rex.
	let animal;
	let color;
	do {
		animal = animals[Math.floor(Math.random() * (animals.length - 1))];
		color = cardColors[Math.floor(Math.random() * cardColors.length)];
	} while (previousCard && animal === previousCard.animal && color === previousCard.color);

	const roll = Math.random();
	let mark = null;
	if (roll < questionMarkChance) {
		mark = "?";
	} else if (roll < questionMarkChance + exclamationMarkChance) {
		mark = "!";
	}

	return {
		animal,
		color,
		mark,
		markCorner: mark ? markCorners[Math.floor(Math.random() * markCorners.length)] : null,
	};
}

function getKeyword(cards) {
	const animals = {};
	const colors = {};
	let umCount = 0;

	for (const { animal, color, mark } of cards) {
		if (animal === "T-Rex") {
			return "T-Rex";
		}
		if (mark === "?") {
			umCount++;
		} else if (mark === "!") {
			umCount--;
		}
		animals[animal] = (animals[animal] || 0) + 1;
		colors[color] = (colors[color] || 0) + 1;
	}

	const prefix = "Um ".repeat(Math.max(0, umCount));
	const animalCount = Math.max(...Object.values(animals));
	const colorCount = Math.max(...Object.values(colors));

	if (animalCount === colorCount) {
		return prefix + (animalCount > 1 ? "Dodelido" : "Nothing");
	}

	const counts = animalCount > colorCount ? animals : colors;
	const highestCount = Math.max(animalCount, colorCount);
	return prefix + Object.keys(counts).find((name) => counts[name] === highestCount);
}

// Timer, rounds and scoring

function selectDuration() {
	timerDuration = Number(durations.querySelector(":checked").value);
	try {
		highScore = Number(localStorage.getItem(`Dodelido_highscore_${timerDuration}`));
	} catch (error) {
		console.warn("Could not read the high score:", error);
		highScore = 0;
	}
	displayHighScore.textContent = highScore;
}

function saveScore() {
	record.hidden = gameScore <= highScore;
	if (record.hidden) {
		return;
	}

	highScore = gameScore;
	displayHighScore.textContent = highScore;
	try {
		localStorage.setItem(`Dodelido_highscore_${timerDuration}`, highScore);
	} catch (error) {
		console.warn("Could not save the high score:", error);
	}
}

function finishGame(timedOut) {
	cancelAnimationFrame(timerFrame);
	if (timedOut) {
		timerFill.style.transform = "translateX(-100%)";
	}
	body.dataset.state = "over";
	for (const slot of slots) {
		slot.disabled = true;
	}
	saveScore();
	resultTitle.textContent = timedOut ? "Time’s up!" : "Not quite!";
	given.textContent = input ? input.replaceAll(" ", " → ") : "–";
	correct.textContent = keyword === "T-Rex" ? "Tap the T-Rex" : keyword.replaceAll(" ", " → ");
}

function updateTimer() {
	const fraction = (deadline - performance.now()) / turnDurationMs;
	if (fraction <= 0) {
		finishGame(true);
		return;
	}
	timerFill.style.transform = `translateX(${(fraction - 1) * 100}%)`;
	timerFrame = requestAnimationFrame(updateTimer);
}

function showCard(slot, animal, color) {
	slot.dataset.animal = animal;
	slot.dataset.color = color;
}

function dealCard(index, card = drawCard(animalList, cards[index])) {
	const slot = slots[index];
	cards[index] = card;
	showCard(slot, card.animal, card.color);
	if (card.mark) {
		slot.dataset.mark = card.mark;
		slot.dataset.markCorner = card.markCorner;
	} else {
		delete slot.dataset.mark;
		delete slot.dataset.markCorner;
	}
	slot.classList.add("deal");
}

function chooseSlot(card, firstSlot, available) {
	if (card.animal === "T-Rex") {
		return firstSlot;
	}

	const hasCancellation = (layout) => layout.some((c) => c.mark === "?") && layout.some((c) => c.mark === "!");
	const hadCancellation = hasCancellation(cards);
	const previousWord = keyword.split(" ").at(-1);
	const scoreAt = (index) => {
		const layout = cards.map((current, position) => position === index ? card : current);
		const answer = getKeyword(layout);
		const wordChanged = answer.split(" ").at(-1) !== previousWord;
		const cancellation = card.mark !== null && hasCancellation(layout);

		// Each priority outweighs all lower ones combined.
		return (wordChanged ? 8 : 0) +
			(cancellation && !hadCancellation ? 4 : 0) +
			(answer !== keyword ? 2 : 0) +
			(cancellation && hadCancellation ? 1 : 0);
	};

	let bestScore = scoreAt(firstSlot);
	const alternatives = [];
	for (const index of available) {
		const current = cards[index];
		if (index === firstSlot || (card.animal === current.animal && card.color === current.color)) {
			continue;
		}

		const score = scoreAt(index);
		if (score > bestScore) {
			bestScore = score;
			alternatives.length = 0;
			alternatives.push(index);
		} else if (score === bestScore && alternatives.length > 0) {
			alternatives.push(index);
		}
	}

	// Keep the initial pile on a tie. Only randomize equally good improvements.
	if (alternatives.length > 1) {
		return alternatives[Math.floor(Math.random() * alternatives.length)];
	}
	return alternatives[0] ?? firstSlot;
}

function dealNextCard() {
	const available = [...slots.keys()].filter((index) => index !== lastSlot);
	const firstSlot = available[Math.floor(Math.random() * available.length)];
	const card = drawCard(animalList, cards[firstSlot]);
	lastSlot = chooseSlot(card, firstSlot, available);
	dealCard(lastSlot, card);
}

function play() {
	if (cards.length === 0) {
		for (const index of slots.keys()) {
			dealCard(index);
		}
	} else {
		dealNextCard();
	}

	keyword = getKeyword(cards);
	const isTRex = keyword === "T-Rex";
	for (const slot of slots) {
		slot.disabled = !isTRex;
	}
	input = "";
	displayInput.textContent = "";

	cancelAnimationFrame(timerFrame);
	timerFill.classList.toggle("danger", isTRex);
	turnDurationMs = isTRex ? tRexDurationsMs[timerDuration] : timerDuration * 1000;
	deadline = performance.now() + turnDurationMs;
	updateTimer();
}

function clearCards() {
	cards.length = 0;
	lastSlot = null;
	for (const slot of slots) {
		delete slot.dataset.color;
		delete slot.dataset.animal;
		delete slot.dataset.mark;
		delete slot.dataset.markCorner;
		slot.disabled = true;
		slot.classList.remove("deal");
	}
}

function startGame() {
	clearCards();
	gameScore = 0;
	displayGameScore.textContent = gameScore;
	body.dataset.state = "playing";
	play();
}

function showMenu() {
	if (body.dataset.state === "paused") {
		saveScore();
		pauseDialog.close();
	}
	body.dataset.state = "menu";
	clearCards();
	showCard(slots[0], "Penguin", "Yellow");
	showCard(slots[1], "Sloth", "Purple");
	showCard(slots[2], "Whale", "Green");
}

function pauseGame() {
	if (body.dataset.state !== "playing") {
		return;
	}
	cancelAnimationFrame(timerFrame);
	remaining = deadline - performance.now();
	if (remaining <= 0) {
		finishGame(true);
		return;
	}
	body.dataset.state = "paused";
	pauseDialog.showModal();
}

function resumeGame() {
	if (body.dataset.state !== "paused") {
		return;
	}
	body.dataset.state = "playing";
	deadline = performance.now() + remaining;
	updateTimer();
}

// Event handlers

function answer(event) {
	const button = event.target.closest("button");
	if (!button || button.disabled || body.dataset.state !== "playing") {
		return;
	}
	// A tap can arrive after the deadline but before the next animation frame.
	if (performance.now() >= deadline) {
		finishGame(true);
		return;
	}

	const value = button.dataset.animal || button.dataset.color || button.textContent;
	if (value === "T-Rex") {
		clearCards();
		play();
		return;
	}

	input = `${input} ${value}`.trim();
	if (!keyword.startsWith(input)) {
		finishGame(false);
	} else if (keyword === input) {
		gameScore++;
		displayGameScore.textContent = gameScore;
		displayGameScore.classList.add("pop");
		play();
	} else {
		displayInput.textContent = input;
	}
}

async function init() {
	initServiceWorker({
		useServiceWorker: USE_SERVICE_WORKER,
		autoReloadOnSwUpdate: AUTO_RELOAD_ON_SW_UPDATE,
	});

	try {
		const saved = localStorage.getItem("Dodelido_timerDuration");
		for (const radio of durationOptions) {
			if (radio.value === saved) {
				radio.checked = true;
			}
		}
	} catch (error) {
		console.warn("Could not read the timer duration:", error);
	}
	selectDuration();
	showMenu();

	durations.addEventListener("change", () => {
		selectDuration();
		try {
			localStorage.setItem("Dodelido_timerDuration", timerDuration);
		} catch (error) {
			console.warn("Could not save the timer duration:", error);
		}
	});

	for (const button of helpButtons) {
		button.addEventListener("click", () => helpDialog.showModal());
	}
	closeHelp.addEventListener("click", () => helpDialog.close());
	helpDialog.addEventListener("click", (event) => {
		const rect = helpDialog.getBoundingClientRect();
		const { clientX: x, clientY: y } = event;
		if (event.target === helpDialog && (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom)) {
			helpDialog.close();
		}
	});

	pauseButton.addEventListener("click", pauseGame);
	resumeButton.addEventListener("click", () => pauseDialog.close());
	pauseDialog.addEventListener("close", resumeGame);
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) {
			pauseGame();
		}
	});
	document.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && !event.repeat && body.dataset.state === "playing") {
			event.preventDefault();
			pauseGame();
		}
	});

	try {
		const response = await fetch(new URL("../data/animals.json", import.meta.url), { cache: "no-cache" });
		if (!response.ok) {
			throw new Error(`Animal list returned status ${response.status}.`);
		}
		animalList = await response.json();
	} catch (error) {
		console.error("Could not load animals:", error);
		startButton.textContent = "Reload";
		startButton.disabled = false;
		startButton.addEventListener("click", () => location.reload());
		return;
	}

	startButton.disabled = false;
	for (const button of startButtons) {
		button.addEventListener("click", startGame);
	}
	for (const button of backButtons) {
		button.addEventListener("click", showMenu);
	}
	buttons.addEventListener("click", answer);
	gameSpace.addEventListener("click", answer);
	gameSpace.addEventListener("animationend", (event) => {
		event.target.classList.remove("deal");
	});
	displayGameScore.addEventListener("animationend", () => displayGameScore.classList.remove("pop"));
}

/* --------------------------------------------------------------------------------------------------
public members, exposed with return statement
---------------------------------------------------------------------------------------------------*/
globalThis.app = {
	init,
};

globalThis.app.init();
