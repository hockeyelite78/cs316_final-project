// game.js - the match screen: drawing cards, the three animations, and the
// polling loop that keeps a live battle in step with the other player.

// Each element gets its own drawn symbol: a flame, a water drop and a
// snowflake. Inline SVG so they look the same on every machine.
const ELEMENT_SHAPE = {
   fire:
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M12 1.8c2.6 3.4 7 5.6 7 10.6a7 7 0 1 1-14 0c0-2.3 1-4 2.3-5.4' +
      '.1 1.6.8 2.6 1.9 3C9 6.6 10.2 3.9 12 1.8z" fill="#ef4a22"/>' +
      '<path d="M12 12.4c1.3 1.6 3 2.7 3 4.9a3 3 0 1 1-6 0c0-1.7 1.5-2.6 3-4.9z" fill="#ffd34d"/>' +
      '</svg>',
   water:
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M12 2.4c-.4 0-.7.2-.9.5-1.3 1.9-6.1 8-6.1 11.8a7 7 0 1 0 14 0' +
      'c0-3.8-4.8-9.9-6.1-11.8a1.1 1.1 0 0 0-.9-.5z" fill="#1976d2"/>' +
      '<ellipse cx="9.3" cy="15.6" rx="1.7" ry="2.6" transform="rotate(-18 9.3 15.6)" fill="#9fd4fa"/>' +
      '</svg>',
   snow:
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<g stroke="#5ec8ee" stroke-width="2.2" stroke-linecap="round" fill="none">' +
      '<path d="M12 3v18M4.6 7.5l14.8 9M4.6 16.5l14.8-9"/></g>' +
      '<circle cx="12" cy="12" r="2.6" fill="#5ec8ee"/>' +
      '</svg>'
};

let currentMatch = null;   // last match view the server sent us
let pollTimer = null;      // the live-battle polling loop
let busy = false;          // true while an animation is playing

// ------------------------------------------------------------ drawing ----

function cardElement(card, extraClass) {
   const div = document.createElement("div");
   div.className = "card " + card.element + " " + card.color + (extraClass ? " " + extraClass : "");
   div.innerHTML =
      '<span class="element">' + card.element + '</span>' +
      '<span class="value">' + card.value + '</span>' +
      '<span class="symbol">' + ELEMENT_SHAPE[card.element] + '</span>';
   div.dataset.cardId = card.id;
   return div;
}

function renderWonRow(containerId, wonCards, highlight) {
   const row = document.getElementById(containerId);
   row.innerHTML = "";
   for (const card of wonCards) {
      const mini = cardElement(card, "mini");
      if (highlight && highlight.some(c => c.id === card.id)) {
         mini.style.outline = "3px solid #ffd166";
      }
      row.appendChild(mini);
   }
}

function renderHand(view) {
   const hand = document.getElementById("hand");
   hand.innerHTML = "";
   hand.classList.toggle("locked", view.you.hasPicked || view.status !== "active" || busy);

   for (const card of view.you.hand) {
      const element = cardElement(card, "own");
      element.addEventListener("click", () => playCard(card, element));
      hand.appendChild(element);
   }
}

function renderMatch(view) {
   currentMatch = view;

   document.getElementById("opp-name").textContent =
      view.opponent.name + (view.opponent.connected ? "" : "  (connection lost)");
   document.getElementById("you-name").textContent = view.you.name;

   renderWonRow("opp-won", view.opponent.won, view.winningSet);
   renderWonRow("you-won", view.you.won, view.winningSet);
   renderHand(view);

   const banner = document.getElementById("game-banner");
   if (view.status === "active") {
      banner.textContent = view.you.hasPicked
         ? "Waiting for " + view.opponent.name + "..."
         : "Round " + view.round + ": choose a card";
   }

   // Apply the equipped arena cosmetic.
   const board = document.querySelector(".board");
   board.className = "board";
   if (account && account.cosmetics.equipped.table) {
      board.classList.add("table-" + account.cosmetics.equipped.table);
   }
   const screen = document.getElementById("screen-game");
   screen.className = "screen";
   if (account && account.cosmetics.equipped.cardback) {
      screen.classList.add("cardback-" + account.cosmetics.equipped.cardback);
   }
}

// ---------------------------------------------------------- animations ----

// Animation 1: the chosen card travels from the hand into the play area.
function flyCard(card, fromElement, toSlotId) {
   return new Promise(resolve => {
      const from = fromElement.getBoundingClientRect();
      const slot = document.getElementById(toSlotId);
      const to = slot.getBoundingClientRect();

      const flier = cardElement(card, "flying-card own");
      flier.style.left = from.left + "px";
      flier.style.top = from.top + "px";
      document.body.appendChild(flier);
      fromElement.style.visibility = "hidden";

      // One frame later so the browser registers the starting position
      // before the transition begins; without this it jumps instantly.
      requestAnimationFrame(() => {
         const dx = (to.left + to.width / 2) - (from.left + from.width / 2);
         const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
         flier.style.transform = "translate(" + dx + "px, " + dy + "px)";
      });

      setTimeout(() => {
         flier.remove();
         slot.innerHTML = "";
         slot.appendChild(cardElement(card, "own"));
         resolve();
      }, 580);
   });
}

// Animation 2 + 3: reveal the opponent's card, flash the clash, then send the
// winning card to its owner's row.
async function playRevealAnimation(result, mySeat) {
   const oppSlot = document.getElementById("slot-opp");
   const myCard = mySeat === "p1" ? result.p1Card : result.p2Card;
   const theirCard = mySeat === "p1" ? result.p2Card : result.p1Card;

   oppSlot.innerHTML = "";
   const revealed = cardElement(theirCard, "flip-in");
   oppSlot.appendChild(revealed);
   await wait(450);

   const clash = document.getElementById("clash");
   clash.classList.add("clash-pulse");
   await wait(500);
   clash.classList.remove("clash-pulse");

   const iWon = (mySeat === "p1" && result.outcome === "a") ||
                (mySeat === "p2" && result.outcome === "b");

   if (result.outcome === "tie") {
      document.getElementById("game-banner").textContent = "Tie. Nobody takes the round.";
      document.querySelector("#slot-you .card").classList.add("card-lose");
      revealed.classList.add("card-lose");
   } else if (iWon) {
      document.getElementById("game-banner").textContent = "You take the round!";
      revealed.classList.add("card-lose");
      await flyWonCard(myCard, "slot-you", "you-won");
   } else {
      document.getElementById("game-banner").textContent =
         currentMatch.opponent.name + " takes the round.";
      document.querySelector("#slot-you .card").classList.add("card-lose");
      await flyWonCard(theirCard, "slot-opp", "opp-won");
   }

   await wait(500);
   document.getElementById("slot-you").innerHTML = '<span class="slot-hint">you</span>';
   document.getElementById("slot-opp").innerHTML = '<span class="slot-hint">opponent</span>';
}

function flyWonCard(card, fromSlotId, toRowId) {
   return new Promise(resolve => {
      const from = document.getElementById(fromSlotId).getBoundingClientRect();
      const to = document.getElementById(toRowId).getBoundingClientRect();

      const flier = cardElement(card, "flying-card mini");
      flier.style.left = from.left + "px";
      flier.style.top = from.top + "px";
      document.body.appendChild(flier);

      requestAnimationFrame(() => {
         const dx = to.right - from.left;
         const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
         flier.style.transform = "translate(" + dx + "px, " + dy + "px) scale(0.45)";
      });

      setTimeout(() => { flier.remove(); resolve(); }, 580);
   });
}

function wait(ms) {
   return new Promise(resolve => setTimeout(resolve, ms));
}

// ------------------------------------------------------------ playing ----

async function playCard(card, element) {
   if (busy || !currentMatch || currentMatch.status !== "active" || currentMatch.you.hasPicked) {
      return;
   }
   busy = true;
   const seat = currentMatch.seat;

   try {
      await flyCard(card, element, "slot-you");
      const result = await api("/api/match/play", "POST", { cardId: card.id });

      if (result.account) {
         account = result.account;
         updateTopbar();
      }

      if (result.match.lastResult && result.match.lastResult.round === currentMatch.round) {
         await playRevealAnimation(result.match.lastResult, seat);
      }

      renderMatch(result.match);
      if (result.match.status !== "active") {
         endMatch(result.match);
      } else if (result.match.you.hasPicked) {
         document.getElementById("game-banner").textContent =
            "Waiting for " + result.match.opponent.name + "...";
      }
   } catch (err) {
      document.getElementById("game-banner").textContent = err.message;
   } finally {
      busy = false;
      if (currentMatch) renderHand(currentMatch);
   }
}

// ------------------------------------------------------------- polling ----
// Live battles poll once a second. Each poll is also the heartbeat that tells
// the server this player is still connected.

function startPolling() {
   stopPolling();
   pollTimer = setInterval(pollMatch, 1000);
}

function stopPolling() {
   if (pollTimer) clearInterval(pollTimer);
   pollTimer = null;
}

async function pollMatch() {
   if (busy || !currentMatch) return;

   try {
      const data = await api("/api/match/state");
      if (!data.match) return;

      if (data.account) { account = data.account; updateTopbar(); }

      const previousRound = currentMatch.round;
      const view = data.match;

      // A round resolved while we were waiting for the other player.
      if (view.lastResult && view.lastResult.round === previousRound) {
         busy = true;
         await playRevealAnimation(view.lastResult, view.seat);
         busy = false;
      }

      renderMatch(view);
      if (view.status !== "active") endMatch(view);
   } catch (err) {
      // A failed poll usually means OUR connection dropped. Say so rather
      // than silently freezing.
      document.getElementById("game-banner").textContent =
         "Connection problem. Trying to reconnect...";
   }
}

// --------------------------------------------------------- start / end ----

function openMatch(view) {
   currentMatch = view;
   busy = false;
   document.getElementById("slot-you").innerHTML = '<span class="slot-hint">you</span>';
   document.getElementById("slot-opp").innerHTML = '<span class="slot-hint">opponent</span>';
   renderMatch(view);
   showScreen("screen-game");
   if (view.mode === "pvp") startPolling();
}

function endMatch(view) {
   stopPolling();
   const banner = document.getElementById("game-banner");

   if (view.status === "disrupted") {
      banner.textContent = "Match disrupted: a player lost connection. " +
                           "This match counts for neither player.";
   } else if (view.reason === "forfeit" && view.youWon) {
      banner.textContent = "Your opponent forfeited. You win!";
   } else if (view.youWon === true) {
      banner.textContent = "You win!";
   } else if (view.youWon === false) {
      banner.textContent = "You lose.";
   }

   document.getElementById("hand").classList.add("locked");
   currentMatch = null;
}

// Leaving on purpose. This is the message that tells the server a forfeit
// happened rather than a dropped connection.
async function leaveMatch() {
   stopPolling();
   if (currentMatch) {
      try { await api("/api/match/leave", "POST"); } catch (err) { /* already over */ }
   }
   currentMatch = null;
}
