// match.js - one match, from first deal to someone winning.
// Both game modes use this. The only difference is where the opponent's card
// choice comes from: a bot function, or a second person over the network.

const cards = require("./cards");
const rules = require("./rules");

const HAND_SIZE = 5;

function shuffle(list) {
   const copy = list.slice();
   for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = copy[i];
      copy[i] = copy[j];
      copy[j] = temp;
   }
   return copy;
}

function newPlayer(name, deckIds) {
   const deck = shuffle(deckIds);
   const player = {
      name: name,
      deck: deck,
      hand: deck.splice(0, HAND_SIZE).map(cards.cardFromId),
      won: [],
      pick: null,        // the card id chosen this round, before reveal
      connected: true,
      lastSeen: Date.now()
   };
   return player;
}

// Draw back up to a full hand. When the deck runs out it is rebuilt from the
// same cards so a long match can't stall.
function refill(player) {
   while (player.hand.length < HAND_SIZE) {
      if (player.deck.length === 0) {
         player.deck = shuffle(player.hand.concat(player.won).map(c => c.id));
      }
      player.hand.push(cards.cardFromId(player.deck.shift()));
   }
}

function createMatch(id, mode, playerOne, playerTwo, extra) {
   const match = {
      id: id,
      mode: mode,                 // "bot" or "pvp"
      players: { p1: playerOne, p2: playerTwo },
      round: 1,
      status: "active",           // active | finished | disrupted
      winner: null,               // "p1" | "p2" | null
      reason: null,               // "normal" | "forfeit" | "disconnect"
      lastResult: null,
      createdAt: Date.now()
   };
   if (extra) Object.assign(match, extra);
   return match;
}

function removeFromHand(player, cardId) {
   const index = player.hand.findIndex(card => card.id === cardId);
   if (index === -1) return null;
   return player.hand.splice(index, 1)[0];
}

// Both picks are in: work out the round and update the match.
function resolve(match) {
   const p1 = match.players.p1;
   const p2 = match.players.p2;

   const cardOne = removeFromHand(p1, p1.pick);
   const cardTwo = removeFromHand(p2, p2.pick);
   p1.pick = null;
   p2.pick = null;

   const outcome = rules.resolveRound(cardOne, cardTwo);

   // The winner of the round keeps their own card.
   if (outcome === "a") p1.won.push(cardOne);
   if (outcome === "b") p2.won.push(cardTwo);

   refill(p1);
   refill(p2);

   const result = {
      round: match.round,
      p1Card: cardOne,
      p2Card: cardTwo,
      outcome: outcome        // "a" = p1 took the round, "b" = p2, "tie" = nobody
   };
   match.lastResult = result;
   match.round++;

   // Did that finish the match?
   const p1Set = rules.findWinningSet(p1.won);
   const p2Set = rules.findWinningSet(p2.won);
   if (p1Set || p2Set) {
      match.status = "finished";
      match.winner = p1Set ? "p1" : "p2";
      match.reason = "normal";
      match.winningSet = p1Set || p2Set;
   }

   return result;
}

// What one side is allowed to see. Never send the opponent's hand or their
// pick before the reveal, or the player could read it out of the response.
function viewFor(match, seat) {
   const me = match.players[seat];
   const them = match.players[seat === "p1" ? "p2" : "p1"];

   return {
      id: match.id,
      mode: match.mode,
      round: match.round,
      status: match.status,
      reason: match.reason,
      youWon: match.winner === null ? null : match.winner === seat,
      seat: seat,
      you: {
         name: me.name,
         hand: me.hand,
         won: me.won,
         hasPicked: me.pick !== null
      },
      opponent: {
         name: them.name,
         handSize: them.hand.length,
         won: them.won,
         hasPicked: them.pick !== null,
         connected: them.connected
      },
      lastResult: match.lastResult,
      winningSet: match.winningSet || null
   };
}

module.exports = {
   HAND_SIZE,
   shuffle,
   newPlayer,
   refill,
   createMatch,
   resolve,
   viewFor,
   removeFromHand
};
