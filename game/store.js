// store.js - what the shop sells.
// Prices are set against the ladder rewards (50 / 75 / 120 coins a win) so
// that three wins in a row always affords at least one item.

const CARD_PACKS = [
   { id: "pack_small", name: "Apprentice Pack", price: 100, cards: 3,
     description: "Three random cards added to your ladder collection." },
   { id: "pack_large", name: "Master Pack", price: 250, cards: 8,
     description: "Eight random cards, weighted toward higher numbers." }
];

// Cosmetics work in every mode, including Live Battle, because they change
// nothing about the rules.
const COSMETICS = [
   { id: "back_gold",   slot: "cardback", name: "Gilded Card Back", price: 150,
     description: "Gold filigree on the back of your cards." },
   { id: "back_frost",  slot: "cardback", name: "Frostbitten Card Back", price: 150,
     description: "Rimed blue edges." },
   { id: "table_ember", slot: "table", name: "Ember Arena", price: 200,
     description: "Duel on scorched stone." },
   { id: "table_tide",  slot: "table", name: "Tidal Arena", price: 200,
     description: "Duel over moving water." }
];

function allItems() {
   return CARD_PACKS.concat(COSMETICS);
}

function findItem(id) {
   return allItems().find(item => item.id === id) || null;
}

function isCosmetic(item) {
   return item.slot !== undefined;
}

module.exports = { CARD_PACKS, COSMETICS, allItems, findItem, isCosmetic };
