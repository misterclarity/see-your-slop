// Extra code to draw in tests: classes, methods, try and switch, and TypeScript, which the page's samples do not cover.
export const FIXTURES = {
  "class-typescript": { lang: "typescript", code: `import { readFile } from "node:fs/promises";
import type { Item, Stock } from "./types";

export interface Report { total: number; low: string[] }
type Maybe<T> = T | undefined;
enum Level { Low = 1, High }

export abstract class Store<T extends Item> implements Iterable<T> {
  private items: T[] = [];
  readonly limit = 5;
  constructor(private readonly path: string, public name?: string) {}
  async load(): Promise<void> {
    const text = await readFile(this.path, "utf8");
    const data = JSON.parse(text) as { items: T[] };
    this.items = data.items ?? [];
  }
  total(): number {
    let total = 0;
    for (const item of this.items) total += item.price * item.count;
    return total;
  }
  low<K extends keyof T>(key: K): Maybe<T[K]>[] {
    const names: Maybe<T[K]>[] = [];
    for (const item of this.items) {
      if ((item.count as number) < this.limit) names.push(item[key]);
    }
    return names;
  }
  [Symbol.iterator]() { return this.items[Symbol.iterator](); }
}

export function report<T extends Item>(store: Store<T>, level: Level = Level.Low): Report {
  const low = store.low("name") as string[];
  if (!low.length && level === Level.High) { console.log("fine"); }
  return { total: store.total(), low } satisfies Report;
}
const App = <T,>(props: { items: T[] }) => props.items.length;
declare const VERSION: string;
` },
  "tags-typescript": { lang: "typescript", code: `import React, { useState } from "react";
type Props = { title: string; items: string[] };
export function List({ title, items }: Props): JSX.Element {
  const [open, setOpen] = useState<boolean>(false);
  if (!items.length) return <p>Nothing</p>;
  return (
    <section>
      <h2 onClick={() => setOpen(!open)}>{title}</h2>
      {open && items.map((x) => <li key={x}>{x}</li>)}
    </section>
  );
}
` },
  "class-javascript": { lang: "javascript", code: `import express from "express";
// A small server
class Store {
  items = [];
  constructor(db) { this.db = db; this.ready = false; }
  async load() {
    const rows = await this.db.query("select *");
    rows.forEach((row) => { this.items.push(row); });
    this.ready = true;
  }
  find(id) { return this.items.find((x) => x.id === id); }
}
const app = express();
app.get("/items/:id", async (req, res) => {
  const item = store.find(req.params.id);
  if (!item) { res.status(404).end(); return; }
  switch (item.kind) { case "a": res.json(item); break; default: res.send("x"); }
});
export default function start(port) { app.listen(port, () => { console.log("up"); }); }
` },
  "class-python": { lang: "python", code: `import os
class Store:
    """Holds items."""
    limit = 10
    def __init__(self, db):
        self.db = db
        self.items = []
    @property
    def ready(self):
        return bool(self.items)
    def load(self):
        with self.db.cursor() as cur:
            for row in cur:
                self.items.append(row)
        def helper(x):
            return x * 2
        return [helper(i) for i in self.items]
while True:
    try:
        Store(None).load()
    except Exception as e:
        raise RuntimeError("bad") from e
    finally:
        break
` },
};
