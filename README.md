# MC Designs

Obsidian-Plugin: zeigt **Minecraft-Baupläne** (Planungen, keine gebaute Welt) als drehbares 3D-Modell, Ebenenplan, Schrittliste und Materialliste. Eingabe ist ein Plan im Format [TOON](https://github.com/toon-format/toon), so wie ihn auch ChatGPT oder Claude schreiben können.

![3D-Ansicht](docs/3d.png)

## Benutzen

**Plan als Datei, Verweis in der Notiz** (Standard):

````markdown
```mc-design
datei: [[plan.toon]]
```
````

Optional darunter, welche Ansicht beim Öffnen gilt:

````markdown
```mc-design
datei: [[plan.toon]]
ansicht:
  modul: mis-slice
  kacheln: 4
  tab: 3d
```
````

Ändert sich die Datei, aktualisiert sich der Block. `.toon`-Dateien lassen sich außerdem direkt öffnen; dort gibt es zusätzlich den Reiter „Text“ zum Bearbeiten.

**Plan direkt im Block**: Statt `datei:` den ganzen TOON-Text in den Block schreiben.

Befehl „Codeblock mc-design einfügen“ legt einen leeren Verweis an.

### Ansicht

| Reiter | Inhalt |
| --- | --- |
| 3D | Ziehen dreht, Rad/Pinch zoomt, rechte Taste/zwei Finger verschiebt, Doppelklick setzt zurück. Mauszeiger auf einem Block zeigt Blockstate, Koordinate, Schritt und Notiz. Kompass oben rechts zeigt Norden. |
| Ebenen | Draufsicht je Ebene y mit Kurzzeichen, Pfeil = Ausgaberichtung (Komparator/Verstärker/Beobachter: Ausgang, sonst `facing`). Große Designs: eine Ebene je Ansicht. |
| Schritte | Alle Zeilen nach Phase. Klick markiert die Blöcke des Schritts im 3D-Modell, auch hinter anderen Blöcken; bei `set-slot` den Behälter. |
| Material | Blöcke und Objekte mit Anzahl und Stacks für die gewählte Kachelzahl (Türen und Betten zählen einmal, doppelte Stufen zweimal, sich überlappende Kacheln teilen sich ihre Blöcke), Inhalte aus `set-slot`, Materialrollen. |

Bedienleiste: Modul, Kacheln (bei `pitch_x` > 0), Bauphase (bis Phase n, die aktuelle ist blau umrandet), Schnitt (bis Ebene y), Luft-Markierungen.

Fehler und Hinweise stehen über den Reitern: unbekannte Blöcke, Eigenschaften oder Werte (geprüft gegen Minecraft 26.2), falsche Koordinaten, falsche Zeilenzahl in `[n]`. Ein leicht fehlerhafter Plan wird trotzdem gezeigt; eine unlesbare Tabellenzeile fehlt dann und wird mit ihrer Zeilennummer genannt.

![Ebenenplan](docs/ebenen.png)

## Format

```text
# Kommentare mit # sind erlaubt (sind in TOON selbst nicht vorgesehen)
plan:
  project: Bahnhof
  minecraft: "26.2"
modules[2]{id,pitch_x,footprint_xyz,purpose,base}:
  entlader,1,1x3x3,Trichter unter dem Gleis zieht aus der Lore,""
  entlader-ende,1,1x3x3,Abschluss mit Prellbock,entlader
materials[1]{role,block}:
  boden,stone_bricks
entlader_steps[4]{phase,seq,op,a,b,block,note}:
  1,1,fill,0 -1 -1,0 -1 1,stone_bricks,Fundament
  1,2,set,0 0 0,,hopper[facing=south;enabled=true],zieht aus der Lore
  1,3,set,0 0 1,,chest[facing=north;type=single],Sammelkiste
  2,1,set,0 1 0,,rail[shape=east_west],Gleis
entlader_ende_delta[1]{phase,seq,op,a,b,block,note}:
  2,1,set,0 1 0,,stone_brick_wall,Prellbock statt Gleis
```

**Koordinaten** sind lokal: x nach Osten (Kachelrichtung), +z nach Süden, y nach oben. Ganze Zahlen, „x y z“ mit Leerzeichen.

**Module** (`modules`): `id`, `pitch_x` (Rastermaß in x für Kacheln, 0 = nicht kachelbar), `footprint_xyz`, `purpose`. Freiwillig: `base` (Basismodul), `kacheln` (Kachelzahl beim Öffnen).

**Schritte**: je Modul eine Tabelle `<id>_steps`, Bindestriche im Namen als `_`. Felder `phase,seq,op,a,b,block,note`, freiwillig `name` (Beschriftung im 3D-Modell).

| op | a | b | block |
| --- | --- | --- | --- |
| `set` | Position | – | Blockstate |
| `fill` | Ecke | Gegenecke | Blockstate (höchstens 200 000 Blöcke) |
| `set-slot` | Position eines Behälters | – | Inhalt als Text (z. B. Filter-Items); mehrere Zeilen für einen Behälter ergänzen sich |
| `run` | – | – | Befehl, nur in der Schrittliste |
| `entity` | Position (Kommazahlen erlaubt; ganz = Blockmitte) | – | Objekt, z. B. `hopper_minecart`, `item_frame`, `armor_stand` |

**Blockstates** wie in Minecraft, Eigenschaften mit `;` oder `,` getrennt, `minecraft:` darf fehlen: `hopper[facing=north;enabled=true]` wird als `hopper[facing=north,enabled=true]` angezeigt. `air` markiert Stellen, die frei bleiben müssen.

**Delta**: Ein Modul mit `base` übernimmt die Schritte des Basismoduls und ersetzt dessen Zeilen mit gleicher `phase.seq`; neue Paare kommen dazu. Die Tabelle heißt `<id>_delta` oder `<id>_steps`; die Basis darf selbst ein Delta sein. Fehlt `base` bei einer Tabelle `<id>_delta`, sucht das Plugin den Namen eines Moduls in `purpose` und meldet einen Hinweis.

**Reihenfolge**: Spätere Schritte überschreiben frühere an derselben Stelle (sortiert nach `phase`, dann `seq`).

### Vorlage für ChatGPT oder Claude

```text
Schreibe den Bauplan als TOON-Datei für das Obsidian-Plugin „MC Designs“:
- Kopf `plan:` mit project und minecraft (Version).
- `modules[n]{id,pitch_x,footprint_xyz,purpose,base}` (base leer "" außer bei Delta-Modulen).
- Je Modul `<id mit _>_steps[n]{phase,seq,op,a,b,block,note,name}` mit op set, fill, set-slot, run oder entity.
- Koordinaten lokal "x y z": x Osten, +z Süden, y oben, 0 0 0 = <Bezugsblock>.
- Blockstates vollständig wie in Minecraft, Eigenschaften mit ; getrennt, z. B. comparator[facing=north;mode=compare].
- `air` für Stellen, die frei bleiben müssen. [n] muss der Zeilenzahl entsprechen.
- Leere Felder als "" schreiben, Texte mit Komma in Anführungszeichen.
```

## Texturen

Das Plugin enthält **keine** Minecraft-Texturen. Beim ersten Öffnen lädt es den Block-Atlas der eingestellten Version einmal von [misode/mcmeta](https://github.com/misode/mcmeta) (Tag `<version>-atlas`, rund 0,8 MB) und speichert ihn im Plugin-Ordner. Ohne Netz oder mit abgeschalteten Texturen zeichnet es eigene Farben. Einstellungen: Texturen an/aus, Version, Höhe der 3D-Ansicht, Texturen neu laden.

Minecraft und seine Texturen gehören Mojang/Microsoft; dieses Plugin ist kein offizielles Minecraft-Produkt.

## Prüfen ohne Obsidian

```bash
npm ci
npm run check -- pfad/plan.toon   # Fehler und Hinweise wie im Plugin, Exit 1 bei Fehlern
```

## Entwicklung

| Befehl | Zweck |
| --- | --- |
| `npm run build` | Typprüfung und `main.js` |
| `npm test` | Tests für Lesen, Delta, Kacheln, Prüfungen |
| `npm run data` | Block- und Objektliste aus dem Minecraft-Datengenerator (misode/mcmeta `<version>-summary`) neu erzeugen |
| `npm run shots` | Prüfstand bauen und Bilder nach `harness/out/shots` (Playwright) |

Release: Version in `manifest.json`, `package.json` und `versions.json` erhöhen; ein Merge nach `main` erzeugt Tag und Release.

## Lizenz

MIT
