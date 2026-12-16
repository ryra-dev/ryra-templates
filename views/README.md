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

Each template but `crm` lists the notes in the folder its view is in,
`file.inFolder(this.file.folder)`, so a note made by quick add, by an agent or
in another app is on it without anything written in it. Inside an Obsidian
vault a view would otherwise read the whole vault.

Templates use Ryra's own properties for what Ryra reads, as `ryra files
--property-help` lists them: `scheduled` for the date a note is worked on,
whatever its column is called, `deadline` for when it must be done by, `done`,
`priority`, `assignee` and `tags`. An open note can send reminders when it
appears on the first supported view at its date.
Marking the note done stops its reminders.

`crm` is a folder of tables, each a folder of notes: `Companies`, `People`, `Deals` and `Log`.
Its `view.base` is the view file at the top of that folder, and its `sample` is the rest of the
folder as a person has it: the notes, a guide in `README.md`, and two view files the notes
show inside themselves. Its dates are written out, so the folder reads when it is copied as it
stands. A note places a view file in itself with one line, as Obsidian embeds a
base: `![[Timeline.base]]`, or `![[Related.base#Deals]]` for one view of a file. `this` is then
that note, so the same line in every person's note lists what has passed with that person.
Such a view cannot say where its own file is, so the views of `crm` name a folder by how its
path ends, `file.folder.endsWith("Deals")`, and the folder reads the same wherever it is kept.

A template can read an integration beside its notes, as `crm` reads Gmail by a person's
`email` and by the `email` of a deal's contact: a `joins` entry names the integration's view
and what to match on, and its columns are written `NAME.column`. Those columns stay empty
until the integration is connected, so the preview is drawn without them. Under `sources` a
list has the rows of several places in one run by date, as the timeline of `crm` has the mail
to and from an address, the meetings it is in and the notes that link to the note the list is
shown in. `joins` and `sources` are Ryra's own: Obsidian reads everything else in the file.

`bash scripts/catalog.sh` publishes the folders into `catalog.json`. A preview
is a screenshot of Ryra drawing `view.base` over `sample/`, cropped to the view.
Take it on a morning early in a month, with `{{today}}` as that day: a month
calendar shows the first weeks of its month, and a time today is still ahead.
