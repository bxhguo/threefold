// The first screen: moving along the graph's edge plays the Opera Game on the board. It plays to its first mistake by itself, once.
interface Data { win: number[]; men: ([number, number] | 0)[][]; said: string[]; stop: number }

const hero = document.querySelector<HTMLElement>(".hero")!;
const { win, men, said, stop } = JSON.parse(hero.querySelector("#game")!.textContent!) as Data;
const graph = hero.querySelector<HTMLElement>(".horizon")!;
const slider = hero.querySelector<HTMLInputElement>("#ply")!;
const cursor = hero.querySelector<HTMLElement>(".cursor")!;
const knob = hero.querySelector<HTMLElement>(".cursor__y")!;
const pieces = [...hero.querySelectorAll<SVGGElement>(".man")];
const [back, next] = hero.querySelectorAll<HTMLButtonElement>("[data-step]");
const last = win.length - 1;
let ply = 0;

function show(to: number) {
  ply = Math.max(0, Math.min(last, to));
  slider.value = String(ply);
  slider.setAttribute("aria-valuetext", said[ply]!);
  cursor.style.transform = `translateX(${(ply / last) * 100}%)`;
  knob.style.transform = `translateY(${100 - win[ply]!}%)`;
  pieces.forEach((piece, i) => {
    const at = men[i]![ply]!;
    piece.classList.toggle("gone", !at);
    if (at) piece.style.transform = `translate(${at[0] * 100}px, ${at[1] * 100}px)`;
  });
  for (const el of hero.querySelectorAll(".on")) el.classList.remove("on");
  for (const el of hero.querySelectorAll(`[data-ply="${ply}"]`)) el.classList.add("on");
  back!.disabled = ply === 0;
  next!.disabled = ply === last;
}

let playing = 0;
/** Any touch of the controls ends the demonstration. Keys move without animation. */
function take(to: number, still = false) {
  clearInterval(playing);
  hero.classList.remove("playing");
  hero.classList.toggle("still-keys", still);
  show(to);
}

const at = (event: PointerEvent) => Math.round(((event.clientX - graph.getBoundingClientRect().left) / graph.clientWidth) * last);
graph.addEventListener("pointerdown", (event) => {
  graph.setPointerCapture(event.pointerId);
  hero.classList.add("dragging");
  take(at(event));
});
graph.addEventListener("pointermove", (event) => {
  if (graph.hasPointerCapture(event.pointerId) && at(event) !== ply) take(at(event));
});
graph.addEventListener("lostpointercapture", () => hero.classList.remove("dragging"));
slider.addEventListener("input", () => take(Number(slider.value), true));
for (const button of [back!, next!]) button.addEventListener("click", () => take(ply + Number(button.dataset.step)));

if (matchMedia("(prefers-reduced-motion: reduce)").matches) show(stop);
else {
  hero.classList.add("playing");
  show(0);
  playing = window.setInterval(() => (ply < stop && !document.hidden ? show(ply + 1) : ply >= stop && clearInterval(playing)), 280);
}

export {};
