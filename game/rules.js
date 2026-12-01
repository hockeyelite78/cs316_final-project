// rules.js - the actual game rules. Nothing here touches the network or the
// page; it takes cards in and gives answers out, which makes it easy to test.

// Fire beats Snow, Snow beats Water, Water beats Fire.
const BEATS = {
   fire: "snow",
   snow: "water",
   water: "fire"
};

// Who wins a single round? Returns "a", "b", or "tie".
function resolveRound(cardA, cardB) {
   if (cardA.element !== cardB.element) {
      return BEATS[cardA.element] === cardB.element ? "a" : "b";
   }
   // Same element: higher number wins.
   if (cardA.value > cardB.value) return "a";
   if (cardB.value > cardA.value) return "b";
   return "tie";
}

// Does this set of won cards contain a winning combination?
// A win is three cards in three DIFFERENT colors that are either
// one of each element, or all the same element.
// Returns the winning three cards, or null if there isn't one yet.
function findWinningSet(wonCards) {
   for (let i = 0; i < wonCards.length; i++) {
      for (let j = i + 1; j < wonCards.length; j++) {
         for (let k = j + 1; k < wonCards.length; k++) {
            const trio = [wonCards[i], wonCards[j], wonCards[k]];
            if (isWinningTrio(trio)) {
               return trio;
            }
         }
      }
   }
   return null;
}

function isWinningTrio(trio) {
   const colors = new Set(trio.map(c => c.color));
   if (colors.size !== 3) return false;          // colors must all differ

   const elements = new Set(trio.map(c => c.element));
   return elements.size === 3 || elements.size === 1;
}

module.exports = { BEATS, resolveRound, findWinningSet, isWinningTrio };
