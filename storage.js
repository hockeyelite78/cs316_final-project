// storage.js - long-term storage. Every account lives in data/accounts.json.
// Written synchronously via a temp file + rename so a crash mid-write can't
// leave a half-finished file behind.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = path.join(__dirname, "data");
const ACCOUNTS_FILE = path.join(DATA_DIR, "accounts.json");

function ensureFile() {
   if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
   }
   if (!fs.existsSync(ACCOUNTS_FILE)) {
      fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify({}, null, 2));
   }
}

function readAccounts() {
   ensureFile();
   try {
      return JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
   } catch (err) {
      console.error("accounts.json unreadable, starting empty:", err.message);
      return {};
   }
}

// Throws if the write fails. Callers must let that propagate so the site can
// tell the user their data did not save (required by the logout rule).
function writeAccounts(accounts) {
   ensureFile();
   const temp = ACCOUNTS_FILE + ".tmp";
   fs.writeFileSync(temp, JSON.stringify(accounts, null, 2));
   fs.renameSync(temp, ACCOUNTS_FILE);
}

// --- passwords -------------------------------------------------------------
// Node's built-in crypto, so no outside library. Never store the raw password.

function hashPassword(password, salt) {
   return crypto.scryptSync(password, salt, 32).toString("hex");
}

function newSalt() {
   return crypto.randomBytes(16).toString("hex");
}

function passwordMatches(account, password) {
   const attempt = hashPassword(password, account.salt);
   // Fixed-time compare so the server doesn't leak the password by how long
   // the check takes.
   const a = Buffer.from(attempt, "hex");
   const b = Buffer.from(account.passwordHash, "hex");
   return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// --- accounts --------------------------------------------------------------

function getAccount(username) {
   const accounts = readAccounts();
   return accounts[username.toLowerCase()] || null;
}

function saveAccount(account) {
   const accounts = readAccounts();
   accounts[account.username.toLowerCase()] = account;
   writeAccounts(accounts);
}

function allAccounts() {
   const accounts = readAccounts();
   return Object.keys(accounts).map(key => accounts[key]);
}

function createAccount(username, password, affinity, starterCards) {
   const salt = newSalt();
   const collection = {};
   for (const id of starterCards) {
      collection[id] = (collection[id] || 0) + 1;
   }

   const account = {
      username: username,
      salt: salt,
      passwordHash: hashPassword(password, salt),
      affinity: affinity,
      wins: { bot: 0, pvp: 0 },
      losses: { bot: 0, pvp: 0 },
      coins: 0,
      ladderProgress: 0,
      collection: collection,
      cosmetics: { owned: [], equipped: {} },
      createdAt: Date.now()
   };

   saveAccount(account);
   return account;
}

// What the browser is allowed to see. Never send the hash or salt.
function publicAccount(account) {
   return {
      username: account.username,
      affinity: account.affinity,
      wins: account.wins,
      losses: account.losses,
      coins: account.coins,
      ladderProgress: account.ladderProgress,
      collection: account.collection,
      cosmetics: account.cosmetics
   };
}

module.exports = {
   readAccounts,
   writeAccounts,
   getAccount,
   saveAccount,
   allAccounts,
   createAccount,
   passwordMatches,
   publicAccount
};
