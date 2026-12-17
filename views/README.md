# Views

Property views a new `.base` file can start from. Ryra lists them under
**New view** and in `ryra catalog --only views`, and
`ryra files --create NAME --view ryra/tasks` makes one from the command line.

Each folder is one template:

- `view.base`: the view itself, an Obsidian Bases file.
- `view.json`: its `title` and one-line `summary`.
- `preview.png`: the picture on its card, about 720 pixels wide.
- `sample/`: the notes the preview is drawn from. A sample writes a date as
  `{{today}}` for the day the preview is taken, or `{{today+3}}` and
  `{{today-2}}` for days after and before it.

`view.json` may also give an `order`: Ryra lists those with one first, lowest
first, and the rest by name.

Each template lists the notes in the folder its view is in,
`file.inFolder(this.file.folder)`, so a note made by quick add, by an agent or
in another app is on it without anything written in it. Inside an Obsidian
vault a view would otherwise read the whole vault.

Templates use Ryra's own properties for what Ryra reads, as `ryra files
--property-help` lists them: `scheduled` for the date a note is worked on,
whatever its column is called, `deadline` for when it must be done by, `done`,
`priority`, `assignee` and `tags`. An open note can send reminders when it
appears on the first supported view at its date.
Marking the note done stops its reminders.

`budget` is a folder of two tables, each a folder of notes: `Lines`, a note for each line of the
budget with what it may cost a month, and `Expenses`. Its `view.base` is the view file at the top
of that folder and its `sample` is the rest of the folder as a person has it, with a guide in
`README.md` and its dates written out. An expense names its line in `category` as the line's note
is named, and a view reads that note through it, `file(category).properties.monthly`, so a
heading says the line's amount beside the total of what was spent. The other way, a join over
notes gives each line the month's expenses that name it, and its `sum: amount` what they come to,
so `Lines` says what is spent of each line and, as `monthly - spent.sum`, what is left.
`Bank.base` in the sample lists a bank's transactions among the expenses under `sources`:
Folio's, which are not asked for until Folio is connected.

`bash scripts/catalog.sh` publishes the folders into `catalog.json`. A preview
is a screenshot of Ryra drawing `view.base` over `sample/`, cropped to the view.
Take it on a morning early in a month, with `{{today}}` as that day: a month
calendar shows the first weeks of its month, and a time today is still ahead.
