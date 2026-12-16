#!/usr/bin/env python3
from pathlib import Path
import re

for f in Path("src").rglob("*.ts"):
    t = f.read_text()
    nt = t.replace("prisma.comissaoCents", "prisma.comissao")
    nt = nt.replace("tx.comissaoCents", "tx.comissao")
    if nt != t:
        f.write_text(nt)
        print("fixed", f)
print("done")
