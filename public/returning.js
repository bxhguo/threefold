// Runs before the front page shows, and sends anyone with saved games straight to them. A link to a part of the page, such as #top, is left alone.
(() => {
  if (location.hash) return;
  const go = () => location.replace("app.html");
  try {
    const known = localStorage.getItem("threefold.has-games");
    if (known) return known === "1" && go();
    // Games saved before there was a flag. Looking must not create the database, so a new one is thrown away.
    const request = indexedDB.open("threefold");
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = (event) => event.preventDefault();
    request.onsuccess = () => {
      const database = request.result;
      const done = (games) => {
        database.close();
        if (!games) return;
        localStorage.setItem("threefold.has-games", "1");
        go();
      };
      if (!database.objectStoreNames.contains("games")) return done(0);
      const count = database.transaction("games").objectStore("games").count();
      count.onsuccess = () => done(count.result);
      count.onerror = () => done(0);
    };
  } catch {
    // A browser that won't save anything has no games to go to.
  }
})();
