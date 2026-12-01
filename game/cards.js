// cards.js - card definitions and deck building.
// A card is { id, element, value, color }. The id is unique per combination,
// e.g. "fire-7-red", which lets us store a collection as { cardId: count }.

const ELEMENTS = ["fire", "water", "snow"];
const COLORS = ["red", "blue", "green", "yellow", "orange", "purple"];
const MIN_VALUE = 2;
const MAX_VALUE = 12;

function makeId(element, value, color) {
   return element + "-" + value + "-" + color;
}

// Turn an id back into a full card object.
function cardFromId(id) {
   const parts = id.split("-");
   return {
      id: id,
      element: parts[0],
      value: Number(parts[1]),
      color: parts[2]
   };
}

function randomFrom(list) {
   return list[Math.floor(Math.random() * list.length)];
}

function randomValue(min, max) {
   return Math.floor(Math.random() * (max - min + 1)) + min;
}

// A new player's deck. Weighted toward the element they chose at signup,
// but every element and color appears so the win condition is reachable.
function starterDeck(affinity) {
   const deck = [];

   // 8 cards of the chosen element, one per color plus two extra.
   for (let i = 0; i < 8; i++) {
      const color = COLORS[i % COLORS.length];
      deck.push(makeId(affinity, randomValue(2, 9), color));
   }

   // 4 cards of each other element.
   for (const element of ELEMENTS) {
      if (element === affinity) continue;
      for (let i = 0; i < 4; i++) {
         deck.push(makeId(element, randomValue(2, 8), COLORS[i % COLORS.length]));
      }
   }

   return deck;
}

// Cards sold in packs. Values skew higher than starter cards, but the real
// value of a pack is filling in colors the player is missing.
function randomPackCards(count) {
   const cards = [];
   for (let i = 0; i < count; i++) {
      cards.push(makeId(randomFrom(ELEMENTS), randomValue(4, 12), randomFrom(COLORS)));
   }
   return cards;
}

// The fixed deck both sides use in PvP, so ladder purchases never make
// a PvP match unfair. Same list every time.
function standardDeck() {
   const deck = [];
   for (const element of ELEMENTS) {
      for (let i = 0; i < COLORS.length; i++) {
         deck.push(makeId(element, 3 + i, COLORS[i]));
         deck.push(makeId(element, 10 - i, COLORS[(i + 3) % COLORS.length]));
      }
   }
   return deck;
}

// Flatten a collection object { cardId: count } into a list of ids.
function collectionToDeck(collection) {
   const deck = [];
   for (const id in collection) {
      for (let i = 0; i < collection[id]; i++) {
         deck.push(id);
      }
   }
   return deck;
}

module.exports = {
   ELEMENTS,
   COLORS,
   MIN_VALUE,
   MAX_VALUE,
   makeId,
   cardFromId,
   starterDeck,
   randomPackCards,
   standardDeck,
   collectionToDeck
};
