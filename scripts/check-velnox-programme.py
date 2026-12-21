#!/usr/bin/env python3
import csv, pathlib, re
p=pathlib.Path(__file__).resolve().parents[1]/"Docs-Main/PROGRAMME/WORK-ITEMS.psv"
r=list(csv.DictReader(p.open(encoding="utf8"),delimiter="|"))
items={x["id"]:x for x in r}
assert len(items)==len(r)
valid={"verified_staging","local_verified","in_progress","blocked_owner","todo","verified_production"}
done=set(); visiting=set()
def visit(key):
    if key in done: return
    assert key in items and key not in visiting, key
    visiting.add(key)
    current=items[key]
    assert re.fullmatch(r"E\d{2}\.\d{2}\.\d{2}",key)
    assert current["state"] in valid and current["acceptance"]
    for prev in filter(None,current["depends"].split(",")):visit(prev)
    visiting.remove(key); done.add(key)
for key in items:visit(key)
print(len(items),"work items;",len({x.split(".")[0] for x in items}),"main workstreams; references valid; no dependency cycle")
