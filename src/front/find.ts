// The username boxes. A name is handed over in session storage, so it never ends up in an address or a history entry.
import { LOOKUP } from "../ui/arrival.ts";

for (const form of document.querySelectorAll<HTMLFormElement>(".find")) {
  const input = form.querySelector("input")!;
  const error = form.querySelector<HTMLElement>(".find__error")!;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) {
      error.textContent = "Type your chess.com username first.";
      input.setAttribute("aria-invalid", "true");
      return input.focus();
    }
    try {
      sessionStorage.setItem(LOOKUP, name);
    } catch {
      // The next page asks for it again.
    }
    location.href = form.action;
  });
  input.addEventListener("input", () => {
    error.textContent = "";
    input.removeAttribute("aria-invalid");
  });
}

// The bar steps aside on the way down and comes back on the way up.
const bar = document.querySelector(".nav")!;
let last = scrollY;
addEventListener("scroll", () => {
  if (Math.abs(scrollY - last) < 8) return;
  bar.classList.toggle("is-away", scrollY > last && scrollY > 160);
  last = scrollY;
}, { passive: true });
