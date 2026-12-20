"""Builds config/fares/njt-tariff.json from the tariff PDF text (numbers) + hand-read zones."""
import json, re, subprocess, sys
PDF, OUT = sys.argv[1], sys.argv[2]
def page(p): return subprocess.run(["pdftotext","-layout","-f",str(p),"-l",str(p),PDF,"-"],capture_output=True,text=True,check=True).stdout
S = lambda codes: ["njt-rail@"+c for c in codes.split()]

# Zones as printed on page 1 (NY Penn table, all lines) and page 3 (Hoboken table). Read by hand.
ZONES = {
 "1": "TS SE", "2": "NP ND LN", "3": "RF DL WR",
 "4": "OG BU EO GG BM WT GD WM PS TE",
 "5": "EZ NZ US SO MT HI UM WG WA MC PL IF AS EX",
 "6": "RL MW UV HS MS FZ BF RN RG NH",
 "7": "LI XC RT MB HW OD",
 "8": "RH WF GW FA GK RS EN",
 "9": "AV FW NV ST MV 23 RW HD WW",
 "10": "WB MP NE MH CM LP WK UF ZM PV WL",
 "11": "MU PF BY MA TO AZ",
 "12": "PE DN GI CN RY 17",
 "13": "CH ED",
 "14": "JA NB BK LY GO SG MR ML BN SF MZ",
 "15": "AM BW",
 "16": "HZ BV BI DV TB MX",
 "17": "MI RA SM FH DO",
 "18": "RB OR GL PC",
 "19": "LS PJ WH HQ OL NT HP HV",
 "20": "EL LB HL AN ON",
 "21": "BB AP AH HG",
 "22": "LA BS TR",
 "23": "BH PP SQ",
 "P": "PR",
}
NEWARK_DIVISION = "BH PP SQ LA BS BB AP AH EL LB LS RB MI HZ AM CH PE WB AV TR HL PJ JA NB ED MU MP RH LI EZ NZ HG AN ON WH OR RA SM BW BK DN PF NE FW WF GW XC RL US"
HOBOKEN_DIVISION = ("GL PC FH BV BI LY GO SG GI BY MH NV HQ OL NT HP HV DO DV TB MX MR CN MA CM ST RT MB MW SO MT HI OG BU EO ND "
  "ML BN TO LP MV 23 FA UV HS MS UM WG WA MC GG BM WT GK FZ BF PL GD WM RF RW RS HW RN IF PS DL LN SF MZ RY 17 AZ WK UF "
  "ZM PV WL HD WW EN OD RG NH AS EX TE WR TS")

def hub_table(p):
    t = page(p).split("EXCEPTIONS TO ABOVE")[0]
    rows = {}
    for line in t.splitlines():
        m = re.match(r"^\s*(\d{1,2})\s+(\d+\.\d\d)\s", line)
        if m: rows[m.group(1)] = float(m.group(2))
    return dict(sorted(rows.items(), key=lambda kv: int(kv[0])))

def table4():
    import html
    out = subprocess.run(["pdftotext","-bbox","-f","4","-l","4",PDF,"-"],capture_output=True,text=True,check=True).stdout
    words = [(float(a),float(b),float(c),float(d),html.unescape(w)) for a,b,c,d,w in re.findall(r'xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<', out)]
    hy = [w for w in words if w[4]=="ZONE"][0][1]
    cols = [((w[0]+w[2])/2, w[4]) for w in sorted([w for w in words if abs(w[1]-hy)<2 and w[4]!="ZONE"], key=lambda w:w[0])]
    labels = [w for w in words if w[0]<100 and w[1]>hy+5 and re.match(r"^(\d+|PRINCETON)$", w[4])]
    rows = {("P" if l[4]=="PRINCETON" else l[4]): {} for l in labels}
    for w in words:
        if w[1] <= hy+5 or w in labels or not re.match(r"^\d+\.\d\d$", w[4]): continue
        yc = (w[1]+w[3])/2
        l = min(labels, key=lambda l: abs((l[1]+l[3])/2-yc))
        c = min(cols, key=lambda c: abs(c[0]-(w[0]+w[2])/2))
        assert abs(c[0]-(w[0]+w[2])/2) < 14
        r = "P" if l[4]=="PRINCETON" else l[4]; k = "P" if c[1]=="PRINCETON" else c[1]
        assert k not in rows[r]
        rows[r][k] = float(w[4])
    order = [str(i) for i in range(1,20)] + ["P"] + [str(i) for i in range(20,24)]
    return {r: {k: rows[r][k] for k in order if k in rows[r]} for r in order}

def pairs(rows, page_no, table, route=None):
    out = []
    for a, b, fare in rows:
        for x in S(a):
            for y in S(b):
                if x != y: out.append([x, y, fare] + ([route] if route else []))
    return {"page": page_no, "table": table, "fares": out}

def within(group, fare):
    codes = group.split(); return [(codes[i], codes[j], fare) for i in range(len(codes)) for j in range(i+1, len(codes))]

NYS = "PO OS MD CB CW RM TC XG".split()   # page 15 column order
def mta_rows(text_rows):
    out = []
    for nj, prices in text_rows:
        for code, fare in zip(NYS, prices.split()): out.append((nj, code, float(fare)))
    return out

PAIRS = [
 pairs([("PR","NY",21.60),("SF MZ","NY",14.80),("RY 17","NY",14.80),("AZ","NY",14.30),("WK UF","NY",13.05),
        ("ZM PV WL","NY",11.55),("HD WW","NY",11.55),("EN","NY",11.20),("OD","NY",10.30),("RG NH","NY",9.40),("AS EX","NY",8.75)],
       1, "Exceptions to above (to/from Penn Station New York); repeated in Tables 6 and 6A"),
 pairs([("HB","NP",4.20),("TS SE","NP",5.05),("PR","NP",16.40)], 2, "Exceptions to above (to/from Penn Station Newark)"),
 pairs([("SF MZ","HB",11.00),("RY 17","HB",11.00),("AZ","HB",11.00),("WK UF","HB",11.00),("RW","HB",10.95),("RS","HB",9.70),("HW","HB",9.10),
        ("ZM PV WL","HB",9.75),("HD WW","HB",9.75),("EN","HB",9.70),("OD","HB",9.10),("RG NH","HB",7.85)],
       3, "Exceptions to above (to/from Hoboken Terminal); repeated in Tables 6 and 6A"),
 pairs([("SF MZ","NP",11.00),("RY 17","NP",11.00),("AZ","NP",11.00),("WK UF","NP",11.00),("RW","NP",10.95),("RS","NP",9.70),("HW","NP",9.10),
        ("ZM PV WL","NP",9.75),("HD WW","NP",9.75),("EN","NP",9.70),("OD","NP",9.10),("RG NH","NP",7.85)],
       3, "Exceptions to above (page 3), continuing to Penn Station Newark via Waterfront Connection", "waterfront"),
 pairs([("PR","HB",16.40)], 2, "Exceptions to above (page 2), continuing to Hoboken Terminal via Waterfront Connection", "waterfront"),
 pairs(within("SF MZ",2.50)+[("SF MZ","RY 17",2.65),("SF MZ","RW",4.20),("SF MZ","RS GK",5.05),("SF MZ","HW",6.05),("SF MZ","RN",6.60),
        ("SF MZ","IF PL",7.75),("SF MZ","PS GD WM",8.50),("SF MZ","DL RF",9.00),("SF MZ","LN",9.75),("SF MZ","TS SE",11.00),
        ("RY 17","IF PL",6.05),("RY 17","PS GD WM",6.60),("RY 17","DL RF",7.85),("RY 17","LN",9.10),("RY 17","TS SE",9.70),
        ("AZ","LN",8.15),("AZ","TS SE",9.10)], 7, "Table 6: exceptions to Tables 4 and 5, Port Jervis/Main/Bergen lines (pages 7-8)"),
 pairs(within("ZM PV WL",2.25)+[("ZM PV WL","HD WW",2.25),("ZM PV WL","EN",2.50),("ZM PV WL","OD",2.65),("ZM PV WL","NH RG",3.65),
        ("ZM PV WL","EX AS",4.20),("ZM PV WL","TE",5.05),("ZM PV WL","WR",6.05),("ZM PV WL","TS SE",7.85),
        ("HD","WW",2.25),("HD WW","EN",2.50),("HD WW","OD",2.65)], 10, "Table 6A: exceptions to Tables 4 and 5, Pascack Valley line"),
 pairs([("AC","AB",1.80),("AC","EH",4.20),("AC","HN",6.05),("AC","AO",6.05),("AC","LW",6.30),("AC","CY",8.45),("AC","PN",8.45),("AC","PH",13.05),
        ("AB","EH",1.80),("AB","HN",4.80),("AB","AO",5.05),("AB","LW",5.05),("AB","CY",7.85),("AB","PN",7.85),("AB","PH",12.45),
        ("EH","HN",2.65),("EH","AO",4.50),("EH","LW",5.05),("EH","CY",7.85),("EH","PN",7.85),("EH","PH",12.45),
        ("HN","AO",1.80),("HN","LW",3.65),("HN","CY",5.75),("HN","PN",5.75),("HN","PH",9.70),
        ("AO","LW",1.80),("AO","CY",4.20),("AO","PN",4.20),("AO","PH",8.45),
        ("LW","CY",2.40),("LW","PN",2.40),("LW","PH",6.30),("CY","PN",1.80),("CY","PH",5.05),("PN","PH",5.05)], 11, "Atlantic City Rail Line"),
 pairs(mta_rows([("SF MZ","13.00 10.75 9.00 8.00 6.75 4.50 2.50 2.50"),("RY 17","14.25 11.50 10.25 9.00 7.25 5.50 3.00 3.00"),
        ("AZ","14.50 12.50 10.50 9.25 7.75 6.50 4.00 4.00"),("WK UF","15.50 13.00 11.25 10.25 8.00 6.75 5.25 5.25"),
        ("RW","16.00 13.75 12.25 10.75 9.00 7.25 5.50 5.50"),("RS GK","16.25 14.25 12.50 11.25 9.75 7.50 6.50 6.50"),
        ("HW","17.00 14.75 13.00 12.25 10.25 8.00 7.00 7.00"),("RN FZ BF","17.75 15.50 14.00 12.75 10.75 9.00 7.25 7.25"),
        ("IF PL","18.00 16.00 14.25 13.00 11.25 9.25 7.75 7.75"),("PS GD WM","19.25 16.75 14.75 14.00 12.25 10.25 8.50 8.50"),
        ("DL RF","19.50 17.00 15.75 14.50 12.75 10.75 9.00 9.00"),("LN","19.75 17.50 16.00 14.75 13.00 11.25 9.75 9.75"),
        ("TS SE HB","20.25 18.00 16.50 15.50 14.00 12.50 11.00 11.00")]), 15,
       "Inter-agency one-way fares between MTA and NJ TRANSIT points, Port Jervis/Main/Bergen lines (pages 12-15)"),
 pairs(mta_rows([("NY","24.05 21.80 20.30 19.30 17.80 16.30 14.80 14.80")]), 15, "Penn Station New York via Secaucus Junction (page 15)", "secaucus"),
 pairs([("TC","XG",2.25),("RM","XG TC",3.00),("CW","XG TC",5.50),("CW","RM",2.75),("CB","XG TC",7.25),("CB","RM",4.50),("CB","CW",2.25),
        ("MD","XG TC",8.00),("MD","RM",6.75),("MD","CW",4.50),("MD","CB",2.50),("OS","XG TC",9.75),("OS","RM",8.00),("OS","CW",6.75),("OS","CB",4.50),("OS","MD",3.00),
        ("PO","XG TC",12.50),("PO","RM",10.50),("PO","CW",8.50),("PO","CB",7.00),("PO","MD",6.00),("PO","OS",3.75)], 16,
       "Intra-state New York (MTA) fares, Port Jervis line"),
 pairs([("ZM PV WL","PQ NN SV",2.25),("HD WW","PQ NN SV",2.25),("EN","PQ NN SV",2.50),("OD","PQ NN SV",3.00),("NH RG","PQ NN SV",3.75),
        ("EX AS","PQ NN SV",4.50),("TE","PQ NN SV",5.50),("WR","PQ NN SV",6.50),("TS SE HB","PQ NN SV",9.75)], 18,
       "Inter-agency one-way fares between MTA and NJ TRANSIT, Pascack Valley line"),
 pairs([("NY","PQ NN SV",11.55)], 18, "Penn Station New York via Secaucus Junction (page 18)", "secaucus"),
 pairs(within("SV NN PQ",2.25), 19, "Intra-state New York (MTA) fares, Pascack Valley line"),
]

zones = {z: S(codes) for z, codes in ZONES.items()}
allz = [c for v in zones.values() for c in v]; assert len(allz) == len(set(allz)), "station in two zones"
config = {
 "$comment": "NJ TRANSIT rail adult one-way fares (bought before boarding) from NJT's own rail tariff, effective 2026-07-01, released through a public-records (OPRA) request on 2026-12-02. Numbers copied from the PDF text; zones read from pages 1 and 3. Every to/from fare applies both ways. Secaucus Junction is one station: rows for its lower level apply to both levels. Wesmont shares the zone-4 Passaic/Garfield rows. Precedence: pairFares, then hubTables, then the intermediate zone table (Table 4). See docs/decisions/ADR-013-njt-tariff-fares.md and tools/njt-fares/README.md.",
 "agency": "njt-rail", "currency": "USD", "effectiveFrom": "2026-07-01",
 "source": "https://www.njtransit.com/adjustedfares",
 "sources": {"NJ TRANSIT rail tariff eff. 2026-07-01": "https://github.com/InxlingGamer/railrouter/blob/main/tools/njt-fares/sources/njt-rail-tariff-2026-07-01.pdf"},
 "record": {"request": "public-records (OPRA) request", "released": "2026-12-02", "title": "Rail Fares effective 7-1-2026", "pages": 19,
            "file": "tools/njt-fares/sources/njt-rail-tariff-2026-07-01.pdf"},
 "zones": zones,
 "intermediate": {"page": 4, "table": "Table 4: local intermediate one-way fares (zone x zone; P = Princeton)", "fares": table4()},
 "hubTables": [
   {"page": 1, "hub": "njt-rail@NY", "table": "All station fares to/from Penn Station New York", "stations": "zoned", "fares": hub_table(1)},
   {"page": 1, "hub": "njt-rail@SE", "table": "Secaucus Junction from Newark Division stations: the Penn Station New York fares (page 1 places Secaucus on the Newark Division path into Penn Station New York, outside the zone rows)", "stations": S(NEWARK_DIVISION), "fares": hub_table(1)},
   {"page": 1, "hub": "njt-rail@TS", "table": "Secaucus Junction (lower level) from Newark Division stations: as the upper level", "stations": S(NEWARK_DIVISION), "fares": hub_table(1)},
   {"page": 2, "hub": "njt-rail@NP", "table": "Fares to/from Penn Station Newark & continuing to Hoboken Terminal via Waterfront Connection (Newark Division stations)",
    "stations": S(NEWARK_DIVISION), "waterfrontHub": "njt-rail@HB", "fares": hub_table(2)},
   {"page": 3, "hub": "njt-rail@HB", "table": "Fares to/from Hoboken Terminal & continuing to Penn Station Newark via Waterfront Connection (Hoboken Division stations)",
    "stations": S(HOBOKEN_DIVISION), "waterfrontHub": "njt-rail@NP", "fares": hub_table(3)},
 ],
 "pairFares": PAIRS,
}
txt = json.dumps(config, indent=1)
# one table row / pair per line keeps the file reviewable
txt = re.sub(r"\[\n\s+(\"njt-rail@[^\"]+\"),\n\s+(\"njt-rail@[^\"]+\"),\n\s+([\d.]+)(?:,\n\s+(\"\w+\"))?\n\s+\]", lambda m: "[" + ", ".join(x for x in m.groups() if x) + "]", txt)
txt = re.sub(r"\{\n\s+((?:\"[\w@]+\": [\d.]+,?\n\s+)+)\}", lambda m: "{" + " ".join(m.group(1).split()) + "}", txt)
txt = re.sub(r"\[\n\s+((?:\"njt-rail@\w+\",?\n\s+)+)\]", lambda m: "[" + " ".join(m.group(1).split()) + "]", txt)
open(OUT, "w").write(txt + "\n")
print("zoned stations", len(allz), "pair rows", sum(len(p["fares"]) for p in PAIRS))
