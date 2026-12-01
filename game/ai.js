// ai.js - the ladder opponents. Each bot is just a function that picks one
// card out of its hand. They differ only in how they choose, which is what
// makes the ladder get harder.

const rules = require("./rules");

// What element would beat this one?
function counterTo(element) {
   for (const attacker in rules.BEATS) {
      if (rules.BEATS[attacker] === element) return attacker;
   }
   return null;
}

// --- bot 1: plays at random -------------------------------------------------
function novicePick(hand) {
   return hand[Math.floor(Math.random() * hand.length)];
}

// --- bot 2: always plays its biggest number ---------------------------------
// Beats a careless player, but ignores elements completely.
function brawlerPick(hand) {
   let best = hand[0];
   for (const card of hand) {
      if (card.value > best.value) best = card;
   }
   return best;
}

// --- bot 3: plays to finish its own set and blunt yours ---------------------
// Note that the winner of a round keeps THEIR OWN card, so you cannot deny an
// opponent by holding a card back. The only real denial is winning the round.
function tacticianPick(hand, opponentWon, ownWon) {
   ownWon = ownWon || [];

   // 1. If a card in hand would complete our own winning set, play it -
   //    and if several would, play the strongest so we actually take the round.
   const finishers = hand.filter(card => rules.findWinningSet(ownWon.concat([card])));
   if (finishers.length > 0) {
      return brawlerPick(finishers);
   }

   // 2. Otherwise guess what the opponent will lead with. Players lean on the
   //    element they have been winning with, so counter that element.
   const counts = {};
   for (const card of opponentWon) {
      counts[card.element] = (counts[card.element] || 0) + 1;
   }
   let favourite = null;
   let most = 0;
   for (const element in counts) {
      if (counts[element] > most) { most = counts[element]; favourite = element; }
   }

   if (favourite) {
      const counters = hand.filter(card => card.element === counterTo(favourite));
      if (counters.length > 0) {
         return brawlerPick(counters);
      }
   }

   // 3. Nothing to go on yet: prefer a card in a colour we do not already hold,
   //    since colour variety is what the win condition actually needs.
   const heldColours = new Set(ownWon.map(card => card.color));
   const fresh = hand.filter(card => !heldColours.has(card.color));
   return brawlerPick(fresh.length > 0 ? fresh : hand);
}

// The ladder, in order. ladderProgress on the account says how many have
// been beaten, which is also the index of the next one unlocked.
const LADDER = [
   {
      id: 0,
      name: "Ember the Novice",
      blurb: "Plays whatever comes to hand.",
      reward: 50,
      pick: (hand) => novicePick(hand)
   },
   {
      id: 1,
      name: "Frost the Brawler",
      blurb: "Always leads with its strongest card.",
      reward: 75,
      pick: (hand) => brawlerPick(hand)
   },
   {
      id: 2,
      name: "Tide the Tactician",
      blurb: "Watches what you collect and plays to deny it.",
      reward: 120,
      pick: (hand, opponentWon, ownWon) => tacticianPick(hand, opponentWon, ownWon)
   }
];

module.exports = { LADDER, novicePick, brawlerPick, tacticianPick, counterTo };
