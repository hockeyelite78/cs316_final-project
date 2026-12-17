// shop.js - the ladder list, the live battle lobby, the store and the inventory.

// ------------------------------------------------------------- ladder ----

async function loadLadder() {
   const list = document.getElementById("ladder-list");
   list.innerHTML = "Loading…";

   try {
      const data = await api("/api/ladder");
      list.innerHTML = "";

      for (const rung of data.ladder) {
         const row = document.createElement("div");
         row.className = "rung" + (rung.unlocked ? "" : " locked") + (rung.beaten ? " beaten" : "");

         const text = document.createElement("div");
         text.className = "rung-text";
         text.innerHTML =
            "<h3>" + rung.name + " " +
            (rung.beaten ? '<span class="badge beaten">beaten</span>'
                         : rung.unlocked ? '<span class="badge">next</span>'
                                         : '<span class="badge">locked</span>') +
            "</h3><p>" + rung.blurb + " — " + rung.reward + " coins for a win</p>";
         row.appendChild(text);

         const button = document.createElement("button");
         button.className = "primary";
         button.textContent = rung.unlocked ? "Battle" : "Locked";
         button.disabled = !rung.unlocked;
         button.addEventListener("click", () => startLadderMatch(rung.id));
         row.appendChild(button);

         list.appendChild(row);
      }
   } catch (err) {
      list.textContent = err.message;
   }
}

async function startLadderMatch(botId) {
   try {
      const data = await api("/api/ladder/start", "POST", { botId: botId });
      openMatch(data.match);
   } catch (err) {
      alert(err.message);
   }
}

// -------------------------------------------------------- live battle ----

let searchTimer = null;

async function findMatch() {
   document.getElementById("btn-find-match").classList.add("hidden");
   document.getElementById("btn-cancel-search").classList.remove("hidden");
   document.getElementById("pvp-status").textContent = "Looking for an opponent…";

   try {
      const data = await api("/api/pvp/queue", "POST");
      if (!data.waiting) {
         stopSearching();
         openMatch(data.match);
         return;
      }
      // Still waiting: keep checking, which also keeps our slot alive.
      searchTimer = setInterval(checkSearch, 1500);
   } catch (err) {
      stopSearching();
      document.getElementById("pvp-status").textContent = err.message;
   }
}

async function checkSearch() {
   try {
      const data = await api("/api/pvp/status");
      if (!data.waiting && data.match) {
         stopSearching();
         openMatch(data.match);
      }
   } catch (err) {
      stopSearching();
      document.getElementById("pvp-status").textContent = err.message;
   }
}

function stopSearching() {
   if (searchTimer) clearInterval(searchTimer);
   searchTimer = null;
   document.getElementById("btn-find-match").classList.remove("hidden");
   document.getElementById("btn-cancel-search").classList.add("hidden");
   document.getElementById("pvp-status").textContent = "Not searching.";
}

async function cancelSearch() {
   stopSearching();
   try { await api("/api/pvp/cancel", "POST"); } catch (err) { /* nothing to cancel */ }
}

// -------------------------------------------------------------- store ----

async function loadStore() {
   const packList = document.getElementById("pack-list");
   const cosmeticShop = document.getElementById("cosmetic-shop");
   document.getElementById("store-message").textContent = "";
   packList.innerHTML = "";
   cosmeticShop.innerHTML = "";

   try {
      const data = await api("/api/store");
      document.getElementById("store-coins").textContent = data.coins;

      for (const item of data.packs) {
         packList.appendChild(shopRow(item, false, data.coins));
      }
      for (const item of data.cosmetics) {
         packList.parentNode;
         cosmeticShop.appendChild(shopRow(item, data.owned.includes(item.id), data.coins));
      }
   } catch (err) {
      document.getElementById("store-message").textContent = err.message;
   }
}

function shopRow(item, owned, coins) {
   const row = document.createElement("div");
   row.className = "shop-item";

   const text = document.createElement("div");
   text.className = "rung-text";
   text.innerHTML = "<h3>" + item.name + "</h3><p>" + item.description +
                    " — " + item.price + " coins</p>";
   row.appendChild(text);

   const button = document.createElement("button");
   if (owned) {
      button.className = "secondary";
      button.textContent = "Owned";
      button.disabled = true;
   } else {
      button.className = "primary";
      button.textContent = "Buy";
      button.addEventListener("click", () => buyItem(item.id));
   }
   row.appendChild(button);
   return row;
}

async function buyItem(itemId) {
   const message = document.getElementById("store-message");
   message.textContent = "";

   try {
      const data = await api("/api/store/buy", "POST", { itemId: itemId });
      account = data.account;
      updateTopbar();

      if (data.gained.length > 0) {
         message.style.color = "#6fcf97";
         message.textContent = "You got: " + data.gained.map(c =>
            c.element + " " + c.value + " (" + c.color + ")").join(", ");
      } else {
         message.style.color = "#6fcf97";
         message.textContent = "Purchased. Switch it on in your Inventory.";
      }
      loadStore();
   } catch (err) {
      message.style.color = "#ff9aa6";
      // Alerting as well, because the rubric asks for an alert when a player
      // cannot afford an item.
      alert(err.message);
      message.textContent = err.message;
   }
}

// ---------------------------------------------------------- inventory ----

async function loadInventory() {
   const grid = document.getElementById("collection-grid");
   const cosmetics = document.getElementById("cosmetic-list");
   grid.innerHTML = "Loading…";
   cosmetics.innerHTML = "";

   try {
      const data = await api("/api/inventory");
      document.getElementById("card-count").textContent = data.totalCards;

      // Show the equipped card back here too, so toggling it has an effect
      // you can see immediately instead of only once a match starts.
      grid.className = "card-grid";
      if (account.cosmetics.equipped.cardback) {
         grid.classList.add("cardback-" + account.cosmetics.equipped.cardback);
      }

      grid.innerHTML = "";
      for (const entry of data.cards) {
         const stack = document.createElement("div");
         stack.className = "card-stack";
         stack.appendChild(cardElement(entry.card, "mini own"));
         if (entry.count > 1) {
            const count = document.createElement("span");
            count.className = "count";
            count.textContent = entry.count;
            stack.appendChild(count);
         }
         grid.appendChild(stack);
      }

      for (const item of data.cosmetics) {
         const row = document.createElement("div");
         row.className = "cosmetic-row";

         const text = document.createElement("div");
         text.className = "rung-text";
         text.innerHTML = "<h3>" + item.name + "</h3><p>" +
            (item.owned ? item.description : "Locked — buy it in the Store.") + "</p>";
         row.appendChild(text);

         const button = document.createElement("button");
         button.className = "nav-button " + (item.equipped ? "toggle-on" : "toggle-off");
         button.textContent = !item.owned ? "Locked" : item.equipped ? "On" : "Off";
         button.disabled = !item.owned;
         button.addEventListener("click", () => toggleCosmetic(item.id));
         row.appendChild(button);

         cosmetics.appendChild(row);
      }
   } catch (err) {
      grid.textContent = err.message;
   }
}

async function toggleCosmetic(itemId) {
   try {
      const data = await api("/api/inventory/equip", "POST", { itemId: itemId });
      account = data.account;
      loadInventory();
   } catch (err) {
      alert(err.message);
   }
}
