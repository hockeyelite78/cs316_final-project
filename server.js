// server.js - serves the site and the API.

const express = require("express");
const path = require("path");
const crypto = require("crypto");

const storage = require("./storage");
const cards = require("./game/cards");
const match = require("./game/match");
const ai = require("./game/ai");
const store = require("./game/store");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// --- sessions --------------------------------------------------------------
// A token maps to a username. Kept in memory on purpose: account data is what
// has to survive a restart, not who happens to be logged in right now.
const sessions = new Map();

function newToken(username) {
   const token = crypto.randomBytes(24).toString("hex");
   sessions.set(token, username.toLowerCase());
   return token;
}

// Express middleware: looks up the account for the token sent by the browser
// and attaches it to the request. Any route placed after this can use req.account.
function requireLogin(req, res, next) {
   const token = req.headers["x-session-token"];
   const username = sessions.get(token);
   if (!username) {
      return res.status(401).json({ error: "Not logged in" });
   }
   const account = storage.getAccount(username);
   if (!account) {
      return res.status(401).json({ error: "Account no longer exists" });
   }
   req.account = account;
   req.token = token;
   next();
}

// --- account routes --------------------------------------------------------

app.post("/api/signup", (req, res) => {
   const username = (req.body.username || "").trim();
   const password = req.body.password || "";
   const affinity = req.body.affinity || "";

   if (!username || !password) {
      return res.status(400).json({ error: "Username and password are both required." });
   }
   if (!cards.ELEMENTS.includes(affinity)) {
      return res.status(400).json({ error: "Pick a starting element." });
   }
   if (storage.getAccount(username)) {
      return res.status(409).json({ error: "That username is already taken." });
   }

   try {
      const account = storage.createAccount(
         username,
         password,
         affinity,
         cards.starterDeck(affinity)
      );
      res.json({ token: newToken(username), account: storage.publicAccount(account) });
   } catch (err) {
      console.error("signup failed:", err);
      res.status(500).json({ error: "Could not save the new account. Try again." });
   }
});

app.post("/api/login", (req, res) => {
   const username = (req.body.username || "").trim();
   const password = req.body.password || "";

   const account = storage.getAccount(username);
   // Same message either way, so the page can't be used to discover usernames.
   if (!account || !storage.passwordMatches(account, password)) {
      return res.status(401).json({ error: "Username or password is incorrect." });
   }

   res.json({ token: newToken(username), account: storage.publicAccount(account) });
});

// Logging out has to confirm the account is saved. If the write fails the
// client keeps the user logged in and warns them.
app.post("/api/logout", requireLogin, (req, res) => {
   try {
      storage.saveAccount(req.account);
      sessions.delete(req.token);
      res.json({ ok: true });
   } catch (err) {
      console.error("logout save failed:", err);
      res.status(500).json({ error: "Could not save your progress, so you were not logged out." });
   }
});

app.get("/api/account", requireLogin, (req, res) => {
   res.json({ account: storage.publicAccount(req.account) });
});

// --- leaderboard -----------------------------------------------------------
// Read fresh from storage on every request so it is current the moment it opens.
app.get("/api/leaderboard", requireLogin, (req, res) => {
   const rows = storage.allAccounts()
      .map(a => ({
         username: a.username,
         pvpWins: a.wins.pvp,
         botWins: a.wins.bot,
         totalWins: a.wins.pvp + a.wins.bot
      }))
      .sort((x, y) => y.totalWins - x.totalWins);

   rows.forEach((row, i) => { row.rank = i + 1; });
   res.json({ leaderboard: rows });
});


// ===========================================================================
//  MATCHES
// ===========================================================================
// One match per account, ever. Keyed by lowercase username, which is what
// stops a player having a ladder game and a live game open at the same time.
const activeMatches = new Map();

function matchFor(username) {
   return activeMatches.get(username.toLowerCase()) || null;
}

function clearMatch(username) {
   activeMatches.delete(username.toLowerCase());
}

// Apply the result of a finished match to the account and save it.
function recordResult(account, mode, won, reward) {
   if (won) {
      account.wins[mode] = account.wins[mode] + 1;
      account.coins = account.coins + reward;
   } else {
      account.losses[mode] = account.losses[mode] + 1;
   }
   storage.saveAccount(account);
}

// --- ladder ----------------------------------------------------------------

app.get("/api/ladder", requireLogin, (req, res) => {
   const rungs = ai.LADDER.map(bot => ({
      id: bot.id,
      name: bot.name,
      blurb: bot.blurb,
      reward: bot.reward,
      unlocked: bot.id <= req.account.ladderProgress,
      beaten: bot.id < req.account.ladderProgress
   }));
   res.json({ ladder: rungs, progress: req.account.ladderProgress });
});

app.post("/api/ladder/start", requireLogin, (req, res) => {
   const account = req.account;
   const botId = Number(req.body.botId);
   const bot = ai.LADDER[botId];

   if (!bot) return res.status(400).json({ error: "No such opponent." });
   if (botId > account.ladderProgress) {
      return res.status(403).json({ error: "Beat the opponent before this one first." });
   }

   const existing = matchFor(account.username);
   if (existing && existing.status === "active") {
      return res.status(409).json({ error: "You already have a match in progress." });
   }

   // Ladder decks come from the player's own collection, so store purchases
   // matter here. Live Battle uses the standard deck instead.
   const deckIds = cards.collectionToDeck(account.collection);
   const me = match.newPlayer(account.username, deckIds);
   const them = match.newPlayer(bot.name, cards.standardDeck());

   const game = match.createMatch("ladder-" + account.username, "bot", me, them, { botId: botId });
   activeMatches.set(account.username.toLowerCase(), game);

   res.json({ match: match.viewFor(game, "p1"), opponent: bot });
});

// --- playing a card --------------------------------------------------------

app.post("/api/match/play", requireLogin, (req, res) => {
   const account = req.account;
   const game = matchFor(account.username);

   if (!game || game.status !== "active") {
      return res.status(409).json({ error: "You are not in a match." });
   }

   const seat = game.seats ? game.seats[account.username.toLowerCase()] : "p1";
   const me = game.players[seat];
   const cardId = req.body.cardId;

   if (!me.hand.some(card => card.id === cardId)) {
      return res.status(400).json({ error: "That card is not in your hand." });
   }
   if (me.pick !== null) {
      return res.status(409).json({ error: "You have already played this round." });
   }

   me.pick = cardId;
   me.lastSeen = Date.now();

   if (game.mode === "bot") {
      // The bot answers immediately, using only what a player could see.
      const botSeat = seat === "p1" ? "p2" : "p1";
      const botPlayer = game.players[botSeat];
      const bot = ai.LADDER[game.botId];
      botPlayer.pick = bot.pick(botPlayer.hand, me.won, botPlayer.won).id;
      match.resolve(game);

      if (game.status === "finished") {
         const won = game.winner === seat;
         recordResult(account, "bot", won, bot.reward);
         if (won && game.botId === account.ladderProgress) {
            account.ladderProgress = account.ladderProgress + 1;
            storage.saveAccount(account);
         }
         clearMatch(account.username);
      }
   }
   if (game.mode === "pvp") {
      // Resolve straight away if the opponent was already waiting on us,
      // instead of making both sides wait for their next poll.
      touchMatch(game, seat);
   }

   const view = match.viewFor(game, seat);
   if (game.status !== "active" && game.mode === "bot") {
      clearMatch(account.username);
   }
   res.json({
      match: view,
      account: storage.publicAccount(storage.getAccount(account.username))
   });
});

// --- leaving ---------------------------------------------------------------
// This is the message that separates a forfeit from a dropped connection.
// Quitting deliberately sends it. A dead wifi connection never does.

app.post("/api/match/leave", requireLogin, (req, res) => {
   const account = req.account;
   const game = matchFor(account.username);
   if (!game) return res.json({ ok: true });

   const seat = game.seats ? game.seats[account.username.toLowerCase()] : "p1";

   if (game.status === "active") {
      if (game.mode === "pvp") {
         // Leaving a live battle is always a loss, and always a win for the
         // other player. settlePvp writes BOTH records, so don't also write
         // one here or the leaver gets charged twice.
         game.status = "finished";
         game.reason = "forfeit";
         game.winner = seat === "p1" ? "p2" : "p1";
         settlePvp(game);
      } else {
         // Ladder games can be abandoned without a loss on the record.
         game.status = "finished";
         game.reason = "abandoned";
      }
   }

   clearMatch(account.username);
   res.json({ ok: true, reason: game.reason });
});

app.get("/api/match/state", requireLogin, (req, res) => {
   const game = matchFor(req.account.username);
   if (!game) return res.json({ match: null });

   const seat = game.seats ? game.seats[req.account.username.toLowerCase()] : "p1";
   touchMatch(game, seat);

   const view = match.viewFor(game, seat);
   // Once a match is over, release both players so they can start another.
   if (game.status !== "active") {
      clearMatch(req.account.username);
   }
   res.json({
      match: view,
      account: storage.publicAccount(storage.getAccount(req.account.username))
   });
});


// ===========================================================================
//  LIVE BATTLE (PvP)
// ===========================================================================
// Matchmaking is a single waiting slot: the first player waits, the second
// one to arrive starts the match.

const PVP_REWARD = 100;
const DISCONNECT_MS = 12000;   // no poll for this long = dropped connection

let waitingPlayer = null;      // { username, since }

// Apply a finished PvP match to both accounts, exactly once.
function settlePvp(game) {
   if (game.recorded) return;
   game.recorded = true;

   for (const seat of ["p1", "p2"]) {
      const username = game.players[seat].name;
      const account = storage.getAccount(username);
      if (!account) continue;

      if (game.status === "disrupted") {
         // Counts for neither player. Nothing is written except leaving the
         // record untouched, which is the whole point of the requirement.
         continue;
      }
      const won = game.winner === seat;
      recordResult(account, "pvp", won, won ? PVP_REWARD : 0);
   }
}

// Called whenever a player checks in. Marks them alive, resolves the round if
// both have picked, and decides whether the other side has dropped.
function touchMatch(game, seat) {
   const now = Date.now();
   const me = game.players[seat];
   const them = game.players[seat === "p1" ? "p2" : "p1"];

   me.lastSeen = now;
   me.connected = true;

   if (game.status !== "active" || game.mode !== "pvp") return;

   // Both cards are down: reveal and score.
   if (me.pick !== null && them.pick !== null) {
      match.resolve(game);
      if (game.status === "finished") settlePvp(game);
      return;
   }

   // The other side has gone quiet. They never sent a leave message, so this
   // is a dropped connection rather than a forfeit.
   if (now - them.lastSeen > DISCONNECT_MS) {
      them.connected = false;
      game.status = "disrupted";
      game.reason = "disconnect";
      game.winner = null;
      settlePvp(game);
   }
}

app.post("/api/pvp/queue", requireLogin, (req, res) => {
   const account = req.account;
   const username = account.username;
   const key = username.toLowerCase();

   const existing = matchFor(username);
   if (existing && existing.status === "active") {
      return res.status(409).json({ error: "You already have a match in progress." });
   }

   // Already waiting? Just say so.
   if (waitingPlayer && waitingPlayer.username.toLowerCase() === key) {
      return res.json({ waiting: true });
   }

   // Nobody waiting, or the waiter has gone stale: take the slot.
   if (!waitingPlayer || Date.now() - waitingPlayer.since > DISCONNECT_MS) {
      waitingPlayer = { username: username, since: Date.now() };
      return res.json({ waiting: true });
   }

   // Someone is waiting: build the match. Both sides get the same standard
   // deck so nothing bought on the ladder affects a live battle.
   const opponentName = waitingPlayer.username;
   waitingPlayer = null;

   const p1 = match.newPlayer(opponentName, cards.standardDeck());
   const p2 = match.newPlayer(username, cards.standardDeck());
   const game = match.createMatch("pvp-" + Date.now(), "pvp", p1, p2, {
      seats: {
         [opponentName.toLowerCase()]: "p1",
         [key]: "p2"
      }
   });

   activeMatches.set(opponentName.toLowerCase(), game);
   activeMatches.set(key, game);

   res.json({ waiting: false, match: match.viewFor(game, "p2") });
});

app.post("/api/pvp/cancel", requireLogin, (req, res) => {
   if (waitingPlayer && waitingPlayer.username.toLowerCase() === req.account.username.toLowerCase()) {
      waitingPlayer = null;
   }
   res.json({ ok: true });
});

// Keep the waiting slot warm while the player sits on the "finding opponent"
// screen, and report when a match has been made for them.
app.get("/api/pvp/status", requireLogin, (req, res) => {
   const key = req.account.username.toLowerCase();
   const game = matchFor(req.account.username);

   if (game) {
      return res.json({ waiting: false, match: match.viewFor(game, game.seats[key]) });
   }
   if (waitingPlayer && waitingPlayer.username.toLowerCase() === key) {
      waitingPlayer.since = Date.now();
      return res.json({ waiting: true });
   }
   res.json({ waiting: false, match: null });
});

// A safety net for the case where BOTH players vanish: nobody is polling, so
// nothing would ever notice. Runs regardless of traffic.
const sweeper = setInterval(() => {
   const now = Date.now();
   for (const game of new Set(activeMatches.values())) {
      if (game.status !== "active" || game.mode !== "pvp") continue;
      for (const seat of ["p1", "p2"]) {
         if (now - game.players[seat].lastSeen > DISCONNECT_MS) {
            game.players[seat].connected = false;
            game.status = "disrupted";
            game.reason = "disconnect";
            game.winner = null;
            settlePvp(game);
            break;
         }
      }
   }
}, 4000);
sweeper.unref ? sweeper.unref() : null;

// ===========================================================================
//  STORE
// ===========================================================================

app.get("/api/store", requireLogin, (req, res) => {
   res.json({
      packs: store.CARD_PACKS,
      cosmetics: store.COSMETICS,
      coins: req.account.coins,
      owned: req.account.cosmetics.owned,
      equipped: req.account.cosmetics.equipped
   });
});

app.post("/api/store/buy", requireLogin, (req, res) => {
   const account = req.account;
   const item = store.findItem(req.body.itemId);

   if (!item) return res.status(400).json({ error: "No such item." });
   if (account.coins < item.price) {
      return res.status(400).json({ error: "You do not have enough coins for that." });
   }
   if (store.isCosmetic(item) && account.cosmetics.owned.includes(item.id)) {
      return res.status(400).json({ error: "You already own that." });
   }

   account.coins = account.coins - item.price;
   let gained = [];

   if (store.isCosmetic(item)) {
      account.cosmetics.owned.push(item.id);
   } else {
      // Card packs can be bought over and over; counts stack.
      gained = cards.randomPackCards(item.cards);
      for (const id of gained) {
         account.collection[id] = (account.collection[id] || 0) + 1;
      }
   }

   try {
      storage.saveAccount(account);
   } catch (err) {
      return res.status(500).json({ error: "Purchase could not be saved. Try again." });
   }

   res.json({
      account: storage.publicAccount(account),
      gained: gained.map(cards.cardFromId)
   });
});

// ---------------------------------------------------------------------------
// TEST ONLY. This endpoint hands out coins so the store and inventory can be
// marked without having to win matches first. Remove it for any real use.
app.post("/api/test/coins", requireLogin, (req, res) => {
   const amount = Math.floor(Number(req.body.amount));

   if (!Number.isFinite(amount) || amount < 1 || amount > 100000) {
      return res.status(400).json({ error: "Enter a whole number between 1 and 100000." });
   }

   req.account.coins = req.account.coins + amount;
   try {
      storage.saveAccount(req.account);
   } catch (err) {
      return res.status(500).json({ error: "Could not save the coins. Try again." });
   }
   res.json({ account: storage.publicAccount(req.account) });
});

// ===========================================================================
//  INVENTORY
// ===========================================================================

app.get("/api/inventory", requireLogin, (req, res) => {
   const account = req.account;
   const owned = [];
   for (const id in account.collection) {
      owned.push({ card: cards.cardFromId(id), count: account.collection[id] });
   }
   owned.sort((a, b) =>
      a.card.element.localeCompare(b.card.element) || b.card.value - a.card.value);

   res.json({
      cards: owned,
      totalCards: owned.reduce((sum, entry) => sum + entry.count, 0),
      cosmetics: store.COSMETICS.map(item => ({
         ...item,
         owned: account.cosmetics.owned.includes(item.id),
         equipped: account.cosmetics.equipped[item.slot] === item.id
      }))
   });
});

// Toggling an unlocked cosmetic on or off. Locked ones are refused.
app.post("/api/inventory/equip", requireLogin, (req, res) => {
   const account = req.account;
   const item = store.findItem(req.body.itemId);

   if (!item || !store.isCosmetic(item)) {
      return res.status(400).json({ error: "That is not a cosmetic." });
   }
   if (!account.cosmetics.owned.includes(item.id)) {
      return res.status(403).json({ error: "You do not own that yet." });
   }

   // Clicking the equipped one again turns it off.
   if (account.cosmetics.equipped[item.slot] === item.id) {
      delete account.cosmetics.equipped[item.slot];
   } else {
      account.cosmetics.equipped[item.slot] = item.id;
   }

   storage.saveAccount(account);
   res.json({ account: storage.publicAccount(account) });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("Element Duel running on port " + PORT));

module.exports = { app, sessions, requireLogin };
