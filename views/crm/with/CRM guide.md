A folder is a table, a note is a row and its properties are the columns. Open CRM for the Pipeline, the People by company, the Companies and the deals Gone quiet.

- A company is a note in Companies: its `domain`, and a `status` of Prospect, Customer or Past. Companies counts its people and its open deals, and sums both under the table.
- A person is a note in People: `company`, a link to the company's note, then `email` and `role`.
- A deal is a note in Deals: `company` and `contact` as links, a `stage`, a `value`, what is `next`, and `scheduled`, the day that is due.
- A call or a meeting is a note in Log: `contact` and `company` as links, the `deal` it was about where it was about one, its `date`, and what was said as its text. Mail and calendar are read for you, so write down only what they cannot know.
- A deal moves when its card is dragged to another column of the Pipeline or its `stage` is changed: Lead, Talking, Proposal, Won or Lost. Each column is headed by how many deals it has and what their `value` comes to.

A link is written `company: "[[Loomstack]]"`. A new person, company or deal starts with the lines that show what belongs to it: a person's timeline and deals, a company's people, deals and timeline, and what the log says of a deal. A note made before the CRM was added gets them by hand:

```
![[Timeline.base]]

![[Related.base#Deals]]
```

A view says under its rows what it could not use: "3 notes have no company" where a person names none, with a button that shows those notes. Nothing guesses that another property was meant, so rename it in those notes.

Plain text is what a note holds. A tag with a mark on it, such as when the last mail was and how many there have been, is read from Gmail or Google Calendar as you look. Mails counts as far as 500. Gone quiet lists the open deals whose contact has had no mail for 14 days.

A team that shares the CRM can share when the last mail with each person was and how many there have been, with a link to that mail which opens for whoever it is from, and nothing else of anybody's mail: no subject and no text. Each person is asked under a view, and one who says yes keeps that for the people here in the CRM, where a tag then says whose it is: "Yesterday, from Kari". A person added later is shared only once you say so, and Stop sharing takes yours out again. A person's timeline is their own mail and calendar and is never shared.

Apollo is not read. To see each person's job title there beside their `role`, connect Apollo, add a join named `apollo` of `apollo.contacts` on `email` to CRM, and `apollo.job` to the columns of People.
