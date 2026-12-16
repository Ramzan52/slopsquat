const CONFUSABLES = new Map([
  ["0", "o"],
  ["1", "l"],
  ["3", "e"],
  ["4", "a"],
  ["5", "s"],
  ["6", "g"],
  ["7", "t"],
  ["8", "b"],
  ["$", "s"],
  ["а", "a"],
  ["е", "e"],
  ["о", "o"],
  ["р", "p"],
  ["с", "c"],
  ["у", "y"],
  ["х", "x"],
  ["і", "i"],
  ["ѕ", "s"],
  ["ј", "j"],
  ["һ", "h"],
  ["ԁ", "d"],
  ["ɡ", "g"],
  ["ℓ", "l"],
]);

export function canonicalize(name) {
  return name.normalize("NFKC").toLowerCase().replace(/[\u200b-\u200d\ufeff]/g, "");
}

export function mapConfusables(name) {
  let out = "";
  for (const char of name) out += CONFUSABLES.get(char) ?? char;
  return out;
}

export function compact(name) {
  return name.replace(/[-_.]/g, "");
}
