// Extra code to draw in tests: classes, methods, try and switch, which the page's samples do not cover.
export const FIXTURES = {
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
