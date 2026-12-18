// Sample programs for the converter. The first two are the same program
// written in Python and in JavaScript; the third does the same job badly.

export const SAMPLES = {
  "tidy-python": {
    label: "Tidy Python",
    lang: "python",
    code: `import json
import sys
from pathlib import Path

LOW_STOCK = 5


def load_items(path):
    # Read the inventory file.
    text = Path(path).read_text()
    data = json.loads(text)
    items = data["items"]
    return items


def total_value(items):
    total = 0
    for item in items:
        price = item["price"]
        count = item["count"]
        total += price * count
    return total


def low_stock(items):
    names = []
    for item in items:
        if item["count"] < LOW_STOCK:
            names.append(item["name"])
    return names


def report(path):
    try:
        items = load_items(path)
    except FileNotFoundError:
        print("No inventory file")
        return
    value = total_value(items)
    low = low_stock(items)
    print("Total value:", value)
    if low:
        for name in low:
            print("Low stock:", name)
    else:
        print("Stock levels are fine")


report(sys.argv[1])
`,
  },
  "tidy-javascript": {
    label: "Same program, JavaScript",
    lang: "javascript",
    code: `const fs = require("fs");
const process = require("process");
const path = require("path");

const LOW_STOCK = 5;

function loadItems(file) {
  // Read the inventory file.
  const text = fs.readFileSync(path.resolve(file), "utf8");
  const data = JSON.parse(text);
  const items = data.items;
  return items;
}

function totalValue(items) {
  let total = 0;
  for (const item of items) {
    const price = item.price;
    const count = item.count;
    total += price * count;
  }
  return total;
}

function lowStock(items) {
  const names = [];
  for (const item of items) {
    if (item.count < LOW_STOCK) {
      names.push(item.name);
    }
  }
  return names;
}

function report(file) {
  let items;
  try {
    items = loadItems(file);
  } catch (err) {
    console.log("No inventory file");
    return;
  }
  const value = totalValue(items);
  const low = lowStock(items);
  console.log("Total value:", value);
  if (low.length) {
    for (const name of low) {
      console.log("Low stock:", name);
    }
  } else {
    console.log("Stock levels are fine");
  }
}

report(process.argv[2]);
`,
  },
  "sloppy-python": {
    label: "Sloppy Python",
    lang: "python",
    code: `import json, sys

def do_everything(path, a, b, c, d):
    f = open(path)
    text = f.read()
    data = json.loads(text)
    items = data["items"]
    total = 0
    for item in items:
        if item:
            if "price" in item:
                if "count" in item:
                    if item["count"] > 0:
                        price = item["price"]
                        count = item["count"]
                        total = total + price * count
    print("Total value:", total)
    names = []
    for item in items:
        if item:
            if "count" in item:
                if item["count"] < 5:
                    if "name" in item:
                        names.append(item["name"])
    x = items[0]
    print(x["name"])
    print(x["price"])
    print(x["count"])
    x = items[1]
    print(x["name"])
    print(x["price"])
    print(x["count"])
    x = items[2]
    print(x["name"])
    print(x["price"])
    print(x["count"])
    x = items[3]
    print(x["name"])
    print(x["price"])
    print(x["count"])
    if names:
        for name in names:
            print("Low stock:", name)
    else:
        print("Stock levels are fine")
    summary = str(total) + " / " + str(len(items)) + " / " + str(len(names)) + " / " + str(items[0]["price"] * items[0]["count"] + items[1]["price"] * items[1]["count"])
    print(summary)
    tmp = total
    tmp2 = tmp
    result = tmp2
    return result

do_everything(sys.argv[1], 0, 0, 0, 0)
`,
  },
};
