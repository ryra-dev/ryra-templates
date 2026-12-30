# Views

Property views a new `.base` file can start from. Ryra lists them under
**New view** and in `ryra catalog --only views`, and
`ryra files --create NAME --view ryra/task-list` makes one from the command line.

Each folder is one template:

- `view.base`: the view itself, an Obsidian Bases file.
- `view.json`: its `title` and one-line `summary`.
- `preview.png`: the picture on its card, about 720 pixels wide.
- `sample/`: the notes the preview is drawn from. A sample writes a date as
  `{{today}}` for the day the preview is taken, or `{{today+3}}` and
  `{{today-2}}` for days after and before it.

`view.json` may also give an `order`: Ryra lists those with one first, lowest
first, and the rest by name.

A template may bring more than its view, as `crm` and `projects` do. Two more
folders say what:

- `with/`: what always comes with the view, each where it goes from the folder
  the template is added to: the view files its notes show inside themselves, and
  a guide, named for the template so that two templates in one folder each keep
  theirs. A folder here is a folder made.
- `start/`: `NAME.md` is what a new note in the folder `NAME` starts as, such
  as the lines that embed its views. Ryra keeps it as the note template named
  for that folder, so a person changes it as they change any template.

Such a template's `sample/` is then also its example notes, in the folders they
go in, which a person takes or leaves when they add it, each `{{today}}` written
as the day they do. Its folders are made either way: every folder of `with/` and
`sample/`, and every folder `start/` names. Ryra lists every thing before it adds
any, makes what is missing and replaces nothing, so adding again is how a
template that has gained a file reaches a folder that has the rest.
`ryra files FOLDER --add ryra/crm` does the same from the command line, with
`--dry-run` to only list and `--examples` for the example notes. A template with
neither folder is its view alone, made as it always was.

Each template that is its view alone lists the notes in the folder its view is
in, `file.inFolder(this.file.folder)`, so a note made by quick add, by an agent
or in another app is on it without anything written in it. Inside an Obsidian
vault a view would otherwise read the whole vault.

Templates use Ryra's own properties for what Ryra reads, as `ryra files
--property-help` lists them: `scheduled` for the date a note is worked on,
whatever its column is called, `deadline` for when it must be done by, `done`,
`priority`, `assignee` and `tags`. An open note can send reminders when it
appears on the first supported view at its date.
Marking the note done stops its reminders.

`crm` is a folder of tables, each a folder of notes: `Companies`, `People`, `Deals` and `Log`.
Its `view.base` is the view file at the top of that folder, `with/` holds its guide and the two
view files its notes show inside themselves, and `start/` what a new company, person and deal
start as. A note places a view file in itself with one line, as Obsidian embeds a
base: `![[Timeline.base]]`, or `![[Related.base#Deals]]` for one view of a file. `this` is then
that note, so the same line in every person's note lists what has passed with that person.
Such a view cannot say where its own file is, so the views of `crm` name a folder by how its
path ends, `file.folder.endsWith("Deals")`, and the folder reads the same wherever it is kept.
Its `Routines` are notes that do work by themselves once a person turns them on
(`ryra guide routines`), each from a view: `CRM mail.base` lists the mail people sent to the
account, and `CRM routines.base` the people that mail brought and the deals in a stage. A
routine never comes with `runs-on` or an `assignee`, which are the person's to give, and what
fills its `{{ }}` was written by others, so it goes in text and dates only.
`projects` is the same shape with nothing of an integration in it: `Projects` and `Tasks`,
a board of the tasks, and a project's note listing its own.

A template can read an integration beside its notes, as `crm` reads Gmail by a person's
`email` and by the `email` of a deal's contact: a `joins` entry names the integration's view
and what to match on, and its columns are written `NAME.column`. Those columns stay empty
until the integration is connected, so the preview is drawn without them. A join also says how
many rows it holds for a note, as `NAME.count`, and its `from` may be `notes` in place of an
integration's view: the notes a filter leaves, matched by the property that links them to the
note. That is how Companies counts its people and its open deals, and Projects its open tasks.
A view's `summaries` are Obsidian's own: Pipeline sums `value` for each stage, and Companies sums its two counts. Under `sources` a
list has the rows of several places in one run by date, as the timeline of `crm` has the mail
to and from an address, the meetings it is in and the notes that link to the note the list is
shown in. `joins` and `sources` are Ryra's own: Obsidian reads everything else in the file.

A view says under its rows what it could not use: how many of its notes have nothing under the
property it groups by or matches a join on, with a way to see them. So name those properties
as the guide of the template does, and nothing guesses that another name was meant.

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

`daily-notes` is a note for each day, in the folder `Daily`. Its views say what
their new notes are called, `newNote: "{{date}}"`, and that line is all that
makes a view daily notes: Today in Ryra then opens the note of the day and
makes it where there is none, and a day pressed on its calendar does the same
for that day. A pattern may follow, as `{{date:YYYY-[W]WW}}` for a note a week.
The calendar places a note by its name, so the daily notes an Obsidian vault
already has are on it as they are. A day's note ends in `On this day.base`,
which lists the notes with that day in `scheduled`, `deadline` or `date`, and
then the ones `created` on it: `this` is the day's note, and its name is the
day. Opened by itself it lists today. Taking that line out of the note template
leaves the list out. It has no sample, since a note named for a day is out of
date the day after.

`bash scripts/catalog.sh` publishes the folders into `catalog.json`. A preview
is a screenshot of Ryra drawing `view.base` over `sample/`, cropped to the view.
Take it on a morning early in a month, with `{{today}}` as that day: a month
calendar shows the first weeks of its month, and a time today is still ahead.
