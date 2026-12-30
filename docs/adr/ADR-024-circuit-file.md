# ADR-024: How a schematic is kept

## Status

Accepted

## Context

The Schematic editor needs a file that people can read, that Git can compare, and that other tools can
use. Many people have their circuits in KiCad, and must get the same circuit after an import.

## Decision

- **One file, `*.circuit.yaml`,** has all sheets of a design and a copy of every part it uses (ADR-020).
  Each wire, label and pin has a line of its own. The same design always gives the same text, so Git shows
  only real changes. Comments that a person adds by hand are lost when the editor saves.
- **A sheet that repeats is kept once.** A block shows it on another sheet. Labels of parts that differ for
  each use, such as R11 and R21, are kept with the part.
- **Connections are worked out, not kept.** The drawing is the only truth, and `src/shared/circuit/nets.ts`
  reads it. A list of connections in the file could say something else than the drawing.
- **The rules are KiCad's.** Wires meet at their ends, or where a dot is. Labels and supply symbols of one
  name are connected. A drawing with KiCad's rules can go back and forth without a change in meaning.
  Positions are in millimetres on the same grid.
- **A supply symbol is a part with `supply`.** It is placed and drawn like others, but it isn't in lists of
  parts. Its value names the wire.
- **The wiring check has KiCad's rules too** (`src/shared/circuit/check.ts`). It runs in the editor while a
  person draws, and as the action `check-wiring`. A file can say that a rule counts more, less or not at all,
  under `check`. An import takes that over from the KiCad project.
- **An import lists what it leaves out,** also things that KiCad adds after this was written. KiCad 6 and
  newer can be read. Older files have to be saved in a newer KiCad first.

No code of KiCad is used. Its file format is documented, and its rules were tried out with its own
command line program.

## Consequences

- On the 35 example projects of KiCad 10, the check finds all 2,002 things that KiCad's own check finds, apart
  from libraries, footprints and net classes, which Shopfloor doesn't check. KiCad says 49 of them twice.
  Shopfloor also finds parts that have the same number or none, which KiCad checks elsewhere.
- The connections of a large design take a moment to work out: 0.2 seconds for 1,500 parts on 37 sheets.
- A file of that size has 2 MB and takes 2 seconds to open.
- Two people who change the same sheet can get a conflict in Git, but only where they changed the same things.

## Symbols of parts

A part without a drawing of its own gets a box with its pins, so a person can use a part as soon as its
pins are known. The first change in the symbol editor turns that box into a drawing that is kept with the
part. The list of pins and the drawing always have the same pins.

A symbol library of KiCad (`.kicad_sym`) can have hundreds of symbols, so a person chooses which ones to
take. A symbol that `extends` another one is written out in full. Neither a footprint nor a simulation
model is needed. A part that only an imported schematic has can be added to the project's library, and the
schematic then uses that one.

## Export

- **KiCad:** the format of KiCad 9, which newer versions open too. A design with a supply for one sheet needs
  KiCad 10. What was written is read back, and must have the same connections before a file is made.
- **Netlist:** KiCad's `.net`, which board programs read.
- **PDF:** a page for each sheet, in its real size where the paper allows it, with lines and real letters. It
  is made with pdfkit (MIT), without a browser, so a pipeline step can make it. Its fonts have Latin and
  Cyrillic letters. A letter that they don't have shows as "?", and the export says which.
- **Pictures:** SVG for each sheet, and PNG from the screen.
- An export never writes over a file with other content by itself.

All 35 example projects of KiCad 10 went through an import and an export. KiCad opened each one, and its own
netlist had the same parts and connections as that of the original.
