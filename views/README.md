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

A template can read an integration beside its notes, as `people` reads Gmail and Apollo by
each note's `email`: a `joins` entry names the integration's view and the property to match
on, and its columns are written `NAME.column`. Those columns stay empty until the integration
is connected, so its sample cannot draw them and it has no preview.

A note can hold a view of its own, in a fence tagged `base`, and `this` is then that note. Each
sample of `people` holds one: under `sources`, the mail to and from the note's `email`, the
meetings that address is in and the notes that link to the person, in one list by date. A view
file is one for all its notes, so what goes in a person's note is the fence, as it stands.

`bash scripts/catalog.sh` publishes the folders into `catalog.json`. A preview
is a screenshot of Ryra drawing `view.base` over `sample/`, cropped to the view.
Take it on a morning early in a month, with `{{today}}` as that day: a month
calendar shows the first weeks of its month, and a time today is still ahead.
