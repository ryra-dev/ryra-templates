A folder is a table, a note is a row and its properties are the columns. Open CRM for the Pipeline, the People by company, the Companies, the deals Gone quiet and the Tasks that routines make.

- A company is a note in Companies: its `domain`, that domain again under `aliases`, and a `status` of Prospect, Customer or Past. Companies counts its people and its open deals, and sums both under the table.
- A person is a note in People: `company`, a link to the company's note, then `email` and `role`.
- A deal is a note in Deals: `company` and `contact` as links, a `stage`, a `value`, what is `next`, and `scheduled`, the day that is due.
- A call or a meeting is a note in Log: `contact` and `company` as links, the `deal` it was about where it was about one, its `date`, and what was said as its text. Mail and calendar are read for you, so write down only what they cannot know.
- A deal moves when its card is dragged to another column of the Pipeline or its `stage` is changed: Lead, Talking, Proposal, Won or Lost. Each column is headed by how many deals it has and what their `value` comes to. An open deal says Your turn when the last mail with its contact came from them.

A link is written `company: "[[Loomstack]]"`. A new person, company or deal starts with the lines that show what belongs to it: a person's timeline and deals, a company's people, deals and timeline, and what the log says of a deal. A note made before the CRM was added gets them by hand:

```
![[Timeline.base]]

![[Related.base#Deals]]
```

A view says under its rows what it could not use: "3 notes have no company" where a person names none, with a button that shows those notes. Nothing guesses that another property was meant, so rename it in those notes.

Plain text is what a note holds. A tag with a mark on it, such as when the last mail was and how many there have been, is read from Gmail or Google Calendar as you look. Mails counts as far as 500. Gone quiet lists the open deals whose contact has had no mail for 14 days.

## Routines

The notes in Routines do work by themselves when something new comes in. They come turned off. Turn one on in Ryra under Routines, or with `ryra routines on "Routines/New person.md"`. What is there already is left alone.

- New person: somebody who is not in People writes to you. They get a note, with who they are, what they want and their mail.
- New company: such a person writes from a domain no company here has. The company gets a note, named by the domain until you rename it.
- Answer: a new person becomes a task, with what they want and a draft of the reply.
- Next step: a deal is moved to Proposal and becomes a task to write it. For another stage, copy the routine and its view in CRM routines, and change the stage in both.

The first three belong together: turn on all of them. New person looks for mail every five minutes, and the others follow a minute or two after it.

A task is yours unless its routine has an `assignee`. Choose Claude there before you turn on Answer or Next step, and Claude does the task. On a deal you moved it starts by itself. Where the words of somebody else are in the task it waits until you press Start. No mail is sent before you have said yes to it.

- A CRM in a folder of a notebook: write the folder in `makes` too, as `CRM/People/{{formula.person}}`. A routine counts from the top of the notebook.
- A company named by you and not by its domain: its domain under `aliases` is how a new person from there finds it. Keep it there when you rename one.
- Mail that should start nothing, such as from your colleagues: add `-from:` and their domain to `search` in CRM mail.
- A CRM that others can change runs no routines.
- Gmail is not answering when you turn on New person: there is too much mail to go through at once. Write `newer_than:2d` in that `search`.

One of your own is a view that lists what should start it, and a routine. For invoices, save this as Invoices.base:

```yaml
from:
  gmail.messages:
    search: in:inbox newer_than:7d has:attachment (invoice OR faktura)
filters: direction == "received"
views:
  - type: table
    name: Invoices
    order: [from, received]
```

Then `ryra routines add "Handle invoice" --when Invoices.base --task "Check the amount, then pay it"` makes a task of each new one.

## Sharing

A team that shares the CRM can share when the last mail with each person was, whether it came from them and how many there have been, with a link to that mail which opens for whoever it is from, and nothing else of anybody's mail: no subject and no text. Each person is asked under a view, and one who says yes keeps that for the people here in the CRM, where a tag then says whose it is: "Yesterday, from Kari". A person added later is shared only once you say so, and Stop sharing takes yours out again. A person's timeline is their own mail and calendar and is never shared.

Apollo is not read. To see each person's job title there beside their `role`, connect Apollo, add a join named `apollo` of `apollo.contacts` on `email` to CRM, and `apollo.job` to the columns of People.
