// The shelf: paintings kept in the browser (site/shelf.js).
import assert from "node:assert/strict";
import { openShelf } from "../site/shelf.js";

/** Storage as a browser has it, with room for so many letters. */
function storage(room = Infinity) {
  const has = new Map(), used = () => [...has].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    has, get length() { return has.size; }, key: (n) => [...has.keys()][n] ?? null, getItem: (k) => has.get(k) ?? null, removeItem: (k) => { has.delete(k); },
    setItem(k, v) { const before = has.get(k); has.set(k, String(v)); if (used() > room) { if (before === undefined) has.delete(k); else has.set(k, before); throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); } },
  };
}
const one = (at, letters = "AAA", more = {}) => ({ at, letters, seconds: 3, strokes: 1, picture: "data:image/jpeg;base64," + "x".repeat(400), ...more });

{ // what is put on it is there again when the page is opened the next time, the newest first
  const store = storage(), shelf = openShelf(store);
  assert.equal(shelf.lasting, true); assert.equal(shelf.on, null); assert.deepEqual(shelf.list(), []); assert.equal(store.length, 0, "trying whether there is storage leaves nothing behind");
  const a = shelf.fresh(); assert.equal(shelf.keep(a, one(1000, "first")), true);
  const b = shelf.fresh(); assert.notEqual(a, b, "two in the same millisecond have two places"); shelf.keep(b, one(2000, "second", { laid: true }));
  shelf.on = b;
  const again = openShelf(store);
  assert.deepEqual(again.list().map((e) => [e.id, e.letters, e.laid, e.seconds, e.strokes]), [[b, "second", true, 3, 1], [a, "first", false, 3, 1]]);
  assert.equal(again.on, b); assert.equal(again.get(a).picture.length, 423);
  again.keep(a, { at: 3000, letters: "first, longer" });
  assert.deepEqual(again.list().map((e) => e.letters), ["first, longer", "second"], "one that is painted on comes to the front");
  assert.equal(again.get(a).picture.length, 423, "what is not named stays as it was");
  shelf.read(); assert.equal(shelf.get(a).letters, "first, longer", "another window's strokes are read");
  const gone = again.drop(b); assert.equal(gone.letters, "second"); assert.equal(openShelf(store).get(b), null);
  again.keep(b, gone); assert.deepEqual(openShelf(store).get(b), gone, "it can be put back as it was");
  again.on = ""; assert.equal(openShelf(store).on, "", "a cleared stage stays cleared");
}
{ // no more room: pictures go, the oldest first, and never a painting
  const store = storage(2000), shelf = openShelf(store), ids = [];
  for (let n = 0; n < 5; n++) { const id = shelf.fresh(); ids.push(id); assert.equal(shelf.keep(id, one(1000 + n, "painting" + n)), true, `number ${n} finds room`); }
  const after = openShelf(store).list().reverse();
  assert.deepEqual(after.map((e) => e.letters), ["painting0", "painting1", "painting2", "painting3", "painting4"]);
  const pictures = after.map((e) => !!e.picture); assert.equal(pictures[4], true, "the newest has its picture"); assert.equal(pictures[0], false);
  assert.deepEqual(pictures, [...pictures].sort((x, y) => x - y), "the older ones lost theirs first");
  let full = 0; while (shelf.keep(shelf.fresh(), one(9000 + full, "y".repeat(300)))) full++;
  assert.ok(full > 0 && full < 8, "at some point there is no room left"); assert.equal(shelf.list().length, 5 + full + 1, "the one that found none is still there until the page is closed");
  assert.equal(openShelf(store).list().length, 5 + full, "and none of the others was given up for it");
}
{ // no storage at all, or one that refuses: it lasts as long as the page
  for (const store of [null, { get length() { throw new Error("denied"); } }]) {
    const shelf = openShelf(store); assert.equal(shelf.lasting, false);
    const id = shelf.fresh(); assert.equal(shelf.keep(id, one(1)), false); shelf.on = id; assert.equal(shelf.on, id); assert.equal(shelf.list().length, 1); shelf.read(); assert.equal(shelf.list().length, 1); assert.equal(shelf.drop(id).letters, "AAA");
  }
  assert.equal(openShelf().lasting, false, "nor does Node have one");
}
{ // what others have put in the same storage, and what is broken, is passed over and left alone
  const store = storage(); store.setItem("see-your-slop:draft:v1", "{}"); store.setItem("see-your-slop:painting:v1:x", "{broken"); store.setItem("see-your-slop:painting:v1:y", JSON.stringify({ at: 5 })); store.setItem("see-your-slop:painting:v1:z", JSON.stringify({ at: 5, letters: "A", picture: "javascript:alert(1)", more: 1 }));
  const shelf = openShelf(store); assert.deepEqual(shelf.list(), [{ id: "z", at: 5, letters: "A", seconds: 0, strokes: 0, laid: false, picture: "" }]); assert.equal(store.length, 4);
  assert.ok(shelf.mine("see-your-slop:painting:v1:z") && shelf.mine(null) && !shelf.mine("see-your-slop:draft:v1"));
}
console.log("shelf: all passed");
