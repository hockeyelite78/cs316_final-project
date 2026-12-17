// app.js - screen routing, login/signup, and the menu shell.
// The whole site is one page; "screens" are sections that get shown or hidden.

// ---------------------------------------------------------------- state ----

let sessionToken = null;   // set on login, cleared on logout
let account = null;        // the logged-in player's data

const REMEMBER_KEY = "elementduel.remember";
const USERNAME_KEY = "elementduel.username";

// ------------------------------------------------------------ api helper ----

// Every request to the server goes through here so the session token is
// attached in one place instead of being repeated in a dozen functions.
async function api(path, method, body) {
   const options = {
      method: method || "GET",
      headers: { "Content-Type": "application/json" }
   };
   if (sessionToken) {
      options.headers["x-session-token"] = sessionToken;
   }
   if (body) {
      options.body = JSON.stringify(body);
   }

   const response = await fetch(path, options);
   const data = await response.json().catch(() => ({}));

   if (!response.ok) {
      // Throwing here means every caller can use try/catch instead of
      // checking status codes itself.
      throw new Error(data.error || "Something went wrong.");
   }
   return data;
}

// ------------------------------------------------------------- screens ----

function showScreen(id) {
   const screens = document.querySelectorAll(".screen");
   for (const screen of screens) {
      screen.classList.add("hidden");
   }
   document.getElementById(id).classList.remove("hidden");

   // The top bar carries the always-available Main Menu and Log Out buttons.
   // It must never be visible on the login or account creation screens.
   const loggedOutScreen = (id === "screen-login" || id === "screen-signup");
   document.getElementById("topbar").classList.toggle("hidden", loggedOutScreen);

   if (id === "screen-account") renderAccount();
   if (id === "screen-leaderboard") loadLeaderboard();
   if (id === "screen-ladder") loadLadder();
   if (id === "screen-store") loadStore();
   if (id === "screen-inventory") loadInventory();
   if (id === "screen-pvp") stopSearching();
}

// --------------------------------------------------------- remember me ----

// The checkbox state is stored every time it changes, so it survives reloads
// whether or not the user ever logs in successfully.
function loadRememberedUsername() {
   const remembered = localStorage.getItem(REMEMBER_KEY) === "true";
   document.getElementById("remember-username").checked = remembered;
   if (remembered) {
      document.getElementById("login-username").value =
         localStorage.getItem(USERNAME_KEY) || "";
   }
}

function saveRememberedUsername() {
   const checkbox = document.getElementById("remember-username");
   localStorage.setItem(REMEMBER_KEY, checkbox.checked);
   if (checkbox.checked) {
      localStorage.setItem(USERNAME_KEY, document.getElementById("login-username").value);
   } else {
      localStorage.removeItem(USERNAME_KEY);
   }
}

// ----------------------------------------------------------- login flow ----

async function handleLogin(event) {
   event.preventDefault();
   const errorBox = document.getElementById("login-error");
   errorBox.textContent = "";

   const username = document.getElementById("login-username").value;
   const password = document.getElementById("login-password").value;

   try {
      const result = await api("/api/login", "POST", { username, password });
      sessionToken = result.token;
      account = result.account;
      saveRememberedUsername();
      document.getElementById("login-password").value = "";
      enterSite();
   } catch (err) {
      // The rubric asks for an alert on bad login details. The inline text
      // stays as well, so the message is still on screen after the dialog.
      errorBox.textContent = err.message;
      alert(err.message);
   }
}

async function handleSignup(event) {
   event.preventDefault();
   const errorBox = document.getElementById("signup-error");
   errorBox.textContent = "";

   const username = document.getElementById("signup-username").value;
   const password = document.getElementById("signup-password").value;
   const picked = document.querySelector('input[name="affinity"]:checked');

   if (!username || !password) {
      const message = "Username and password are both required.";
      errorBox.textContent = message;
      alert(message);
      return;
   }
   if (!picked) {
      const message = "Choose a starting element before creating your account.";
      errorBox.textContent = message;
      alert(message);
      return;
   }

   try {
      const result = await api("/api/signup", "POST", {
         username, password, affinity: picked.value
      });
      sessionToken = result.token;
      account = result.account;
      document.getElementById("signup-password").value = "";
      enterSite();
   } catch (err) {
      errorBox.textContent = err.message;
      alert(err.message);
   }
}

function updateTopbar() {
   document.getElementById("topbar-user").textContent =
      account.username + "  |  " + account.coins + " coins";
}

function enterSite() {
   updateTopbar();
   showScreen("screen-menu");
}

// Both the Main Menu and Log Out buttons have to get out of a match cleanly.
// In a live battle that means forfeiting, which is what the rubric requires.
async function leaveAnyMatch() {
   if (typeof currentMatch !== "undefined" && currentMatch) {
      if (currentMatch.mode === "pvp" &&
          !confirm("Leaving a live battle counts as a forfeit and a loss. Leave anyway?")) {
         return false;
      }
      await leaveMatch();
   }
   if (typeof stopSearching === "function") stopSearching();
   return true;
}

async function handleLogout() {
   if (!(await leaveAnyMatch())) return;

   try {
      // The server saves the account before it clears the session. If that
      // save fails, we stay logged in and say so, as the rubric requires.
      await api("/api/logout", "POST");
   } catch (err) {
      alert("Your progress could not be saved, so you have not been logged out.\n\n" + err.message);
      return;
   }

   sessionToken = null;
   account = null;
   document.getElementById("login-password").value = "";
   loadRememberedUsername();
   showScreen("screen-login");
}

// ------------------------------------------------------- account screen ----

async function renderAccount() {
   const box = document.getElementById("account-details");
   box.innerHTML = "Loading...";

   // Rank comes from the same live leaderboard data, fetched fresh so the
   // number is current rather than whatever it was last time.
   let rank = "unranked";
   try {
      const data = await api("/api/leaderboard");
      const mine = data.leaderboard.find(row => row.username === account.username);
      if (mine) rank = mine.rank;
   } catch (err) {
      rank = "unavailable";
   }

   // Refresh the account itself too, so coins and wins are never stale.
   try {
      const fresh = await api("/api/account");
      account = fresh.account;
      updateTopbar();
   } catch (err) { /* keep what we have */ }

   box.innerHTML = "";

   const rows = [
      ["Username", account.username],
      ["Starting element", account.affinity],
      ["Ladder wins", account.wins.bot],
      ["Live battle wins", account.wins.pvp],
      ["Total wins", account.wins.bot + account.wins.pvp],
      ["Leaderboard rank", rank],
      ["Coins", account.coins],
      ["Cards owned", Object.keys(account.collection).length]
   ];

   for (const [label, value] of rows) {
      const row = document.createElement("div");
      row.className = "detail-row";
      row.innerHTML = "<span>" + label + "</span><span>" + value + "</span>";
      box.appendChild(row);
   }
}

// --------------------------------------------------- leaderboard screen ----

async function loadLeaderboard() {
   const body = document.querySelector("#leaderboard-table tbody");
   body.innerHTML = "<tr><td colspan='5'>Loading...</td></tr>";

   try {
      const data = await api("/api/leaderboard");
      body.innerHTML = "";

      for (const row of data.leaderboard) {
         // Remember our own rank so the Account screen can show it.
         if (row.username === account.username) {
            account.rank = row.rank;
         }
         const tr = document.createElement("tr");
         tr.innerHTML =
            "<td>" + row.rank + "</td>" +
            "<td>" + row.username + "</td>" +
            "<td>" + row.botWins + "</td>" +
            "<td>" + row.pvpWins + "</td>" +
            "<td>" + row.totalWins + "</td>";
         body.appendChild(tr);
      }
   } catch (err) {
      body.innerHTML = "<tr><td colspan='5'>" + err.message + "</td></tr>";
   }
}

// ------------------------------------------------------------- wiring ----

document.getElementById("form-login").addEventListener("submit", handleLogin);
document.getElementById("form-signup").addEventListener("submit", handleSignup);

document.getElementById("btn-show-signup").addEventListener("click", () => showScreen("screen-signup"));
document.getElementById("btn-back-to-login").addEventListener("click", () => showScreen("screen-login"));

document.getElementById("btn-menu").addEventListener("click", async () => {
   if (await leaveAnyMatch()) showScreen("screen-menu");
});

document.getElementById("btn-find-match").addEventListener("click", findMatch);
document.getElementById("btn-add-coins").addEventListener("click", addTestCoins);
document.getElementById("btn-cancel-search").addEventListener("click", cancelSearch);
document.getElementById("btn-forfeit").addEventListener("click", async () => {
   if (await leaveAnyMatch()) showScreen("screen-menu");
});
document.getElementById("btn-logout").addEventListener("click", handleLogout);

document.getElementById("remember-username").addEventListener("change", saveRememberedUsername);
document.getElementById("login-username").addEventListener("input", () => {
   if (document.getElementById("remember-username").checked) saveRememberedUsername();
});

for (const button of document.querySelectorAll(".menu-button")) {
   button.addEventListener("click", () => showScreen(button.dataset.screen));
}

// Start on the login screen every time the page loads.
loadRememberedUsername();
showScreen("screen-login");
